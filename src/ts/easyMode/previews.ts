// 방주: 에셋 미리보기(모듈·봇의 에셋 목록, 그림 뷰어의 격자)의 작은 그림을, 서버를 기다리게 하지 않고 받는다.
//
// 왜: 브라우저는 한 서버에 요청을 6개까지만 같이 보낸다. 작은 그림 요청 수백 개가 서버에서 "만들어질 때까지" 기다리면
// 앱의 다른 요청(저장, 화면 전환, 목록 읽기)이 전부 그 뒤에 줄을 서서 앱이 멈춘 것처럼 되고, 화면을 나가도 브라우저는
// 이미 줄 세운 그림 요청을 거두지 않는다. 그래서 여기서는:
//   - 화면에 보이는 그림만 서버에 짧게 묻는다(POST /api/bangju/cover/ask: 바로 답한다).
//   - "ready"인 그림만 주소를 넣어 받는다(이미 만들어져 있어 바로 온다).
//   - "making"인 그림은 빈 칸으로 두고 잠시 뒤에 다시 묻는다. 서버는 뒤에서 한 장씩 만든다.
//   - "failed"인 그림(서버가 줄일 수 없는 것)과 서버 저장 그림이 아닌 것은 원본을 그대로 보여 준다(RisuBard의 원래 모습).
//   - 로그인 쿠키가 다 되어(7일) 서버가 거절하면(401) 쿠키를 새로 받아 한 번 더 묻는다(g48). 그림은 그 쿠키로만 받을 수 있어서, 안 그러면 모두 깨져 보인다.
//   - 스크롤해서 지나가거나 화면을 나가면 그 그림은 더 묻지 않는다. 서버는 묻지 않는 그림을 만들지 않는다.
// 남은 장수와 한 장에 걸리는 시간을 화면 아래에 작게 보여 준다.
// 서버가 이 물음을 모르거나(옛 서버) 답하지 못하면 예전 방식으로 돌아간다(작은 그림 주소를 바로 넣는다).
//
// 쓰는 법(RisuBard 화면 쪽의 연결 줄): <img use:preview={그림의 주소} … />
import { PREVIEW_SIDE, previewUrl, smallCoverUrl } from './smallCover'

/** A picture that shows nothing (one transparent pixel): what an <img> holds while its small version is being made. */
export const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
export const ASK_PATH = '/api/bangju/cover/ask'
/** The most pictures in one question (the server takes this many: cover-routes.cjs). */
export const ASK_LIMIT = 600
export const BADGE_ID = 'bangju-preview-badge'

/** The name the server knows a stored picture by (hex), or null when there is no small version to ask for. */
export function previewKey(original: string | null | undefined): string | null {
    const small = smallCoverUrl(original)
    return small ? small.slice(small.lastIndexOf('/') + 1) : null
}

/** How long to wait before asking again: about as long as one picture takes, within sensible bounds. */
export function pollDelay(perPictureMs: number): number {
    return Math.min(2500, Math.max(700, Math.round(perPictureMs) || 1000))
}

/** The words of the small notice while pictures are being made. */
export function badgeText(left: number, perPictureMs: number, where: string): string {
    if (left <= 0) return ''
    const each = perPictureMs > 0 ? ` · 한 장에 약 ${perPictureMs >= 950 ? (perPictureMs / 1000).toFixed(1) + '초' : '1초 미만'}` : ''
    const slow = where === 'here' ? ' · 서버가 직접 만드는 중이라 다른 일이 조금 느려질 수 있습니다' : ''
    return `작은 그림을 만드는 중입니다 · 남은 것 ${left}장${each}${slow}`
}

type Final = 'ready' | 'failed'
interface Entry { original: string; key: string | null; seen: boolean }

const entries = new Map<HTMLImageElement, Entry>()
/** What is settled for a picture in this visit (a remount shows it at once). */
const finals = new Map<string, Final>()
let observer: IntersectionObserver | null | undefined
let ticket = ''
let timer: ReturnType<typeof setTimeout> | null = null
let asking = false
let again = false
/** The server cannot be asked: the old way (the small picture's address is put in directly). */
let plain = false
let hadWanted = false
/** The sign-in cookie was asked for anew at this time (it lives seven days; a tab can stay open longer). */
let renewedAt = 0
let info = { perPictureMs: 0, where: '' }

function newTicket(): string {
    try { return crypto.randomUUID().replace(/-/g, '') } catch { return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}` }
}

function setSrc(node: HTMLImageElement, src: string, state: string) {
    if (node.dataset.bangjuPreview !== state) node.dataset.bangjuPreview = state
    if (node.getAttribute('src') !== src) node.src = src
}

function show(node: HTMLImageElement, entry: Entry) {
    if (!entry.original) { setSrc(node, BLANK, 'none'); return }
    // not a stored picture, or a kind that has no small version: as it is
    if (!entry.key) { setSrc(node, entry.original, 'original'); return }
    if (plain) { setSrc(node, previewUrl(entry.original), 'plain'); return }
    const final = finals.get(entry.key)
    if (final === 'ready') setSrc(node, previewUrl(entry.original), 'ready')
    else if (final === 'failed') setSrc(node, entry.original, 'original')
    else setSrc(node, BLANK, 'making')
}

/** The small version could not be had after all: the original is shown instead (and the original failing is left alone). */
function onError(event: Event) {
    const node = event.currentTarget as HTMLImageElement
    const entry = entries.get(node)
    const state = node.dataset.bangjuPreview
    if (!entry || !entry.original || (state !== 'ready' && state !== 'plain')) return
    if (entry.key) finals.set(entry.key, 'failed')
    setSrc(node, entry.original, 'original')
}

function showBadge(left: number) {
    if (typeof document === 'undefined') return
    let badge = document.getElementById(BADGE_ID)
    const words = badgeText(left, info.perPictureMs, info.where)
    if (!words) { badge?.remove(); return }
    if (!badge) {
        badge = document.createElement('div')
        badge.id = BADGE_ID
        badge.setAttribute('role', 'status')
        badge.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483000;max-width:92vw;padding:6px 14px;border-radius:999px;'
            + 'background:rgba(20,20,24,.88);color:#fff;font-size:12px;line-height:1.4;pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.35);text-align:center;'
        document.body.append(badge)
    }
    if (badge.textContent !== words) badge.textContent = words
}

function schedule(delay: number) {
    if (timer) return
    timer = setTimeout(() => { timer = null; void sync() }, delay)
}

/** The pictures on screen that are not settled yet, in the order they stand on the page. */
function wantedKeys(): string[] {
    const keys: string[] = []
    const had = new Set<string>()
    for (const entry of entries.values()) {
        if (!entry.seen || !entry.key || finals.has(entry.key) || had.has(entry.key)) continue
        had.add(entry.key)
        keys.push(entry.key)
        if (keys.length >= ASK_LIMIT) break
    }
    return keys
}

/** The pictures come by the sign-in cookie alone. When it is gone (it lives seven days), the app's own sign-in gets a new one, as it does when it is opened. */
async function renewSession(): Promise<boolean> {
    if (Date.now() - renewedAt < 60_000) return false
    renewedAt = Date.now()
    try {
        const { forageStorage } = await import('../globalApi.svelte')
        return (await fetch('/api/session', { method: 'POST', credentials: 'same-origin', headers: { 'risu-auth': await forageStorage.createAuth() } })).ok
    } catch { return false }
}

async function sync() {
    if (plain) { for (const [node, entry] of entries) show(node, entry); showBadge(0); return }
    if (asking) { again = true; return }
    const wanted = wantedKeys()
    // nothing to ask, and the server holds nothing of ours: done
    if (!wanted.length && !hadWanted) { showBadge(0); return }
    asking = true
    ticket ||= newTicket()
    let left = 0
    try {
        const ask = () => fetch(ASK_PATH, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ side: PREVIEW_SIDE, ticket, keys: wanted }) })
        let response = await ask()
        if (response.status === 401 && await renewSession()) response = await ask()
        if (!response.ok) throw new Error(String(response.status))
        const answer = await response.json() as { states?: Record<string, string>; perPictureMs?: number; where?: string }
        for (const key of wanted) {
            const state = answer.states?.[key]
            if (state === 'ready' || state === 'failed') finals.set(key, state)
            else left += 1
        }
        info = { perPictureMs: Number(answer.perPictureMs) || 0, where: typeof answer.where === 'string' ? answer.where : '' }
        hadWanted = left > 0
    } catch {
        // the server does not know this question or cannot answer it: the old way from now on
        plain = true
        left = 0
    } finally {
        asking = false
    }
    for (const [node, entry] of entries) show(node, entry)
    // (what the notice counts is what this screen still waits for)
    showBadge(left)
    if (plain) return
    if (again) { again = false; schedule(60) }
    else if (left > 0) schedule(pollDelay(info.perPictureMs))      // asking again also tells the server that this screen is still here
}

function watch(node: HTMLImageElement, entry: Entry) {
    if (observer === undefined) {
        observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((changes) => {
            let changed = false
            for (const change of changes) {
                const found = entries.get(change.target as HTMLImageElement)
                if (found && found.seen !== change.isIntersecting) { found.seen = change.isIntersecting; changed = true }
            }
            if (changed) schedule(120)
        }, { rootMargin: '300px 0px' })
    }
    if (observer) observer.observe(node)
    else entry.seen = true      // no way to tell what is on screen: everything counts
}

/**
 * For the <img> of a preview. The node is given the small version of the stored picture as soon as the server has it,
 * and never makes a request that waits on the server.
 */
export function preview(node: HTMLImageElement, original: string | undefined) {
    const entry: Entry = { original: original ?? '', key: previewKey(original), seen: false }
    entries.set(node, entry)
    node.addEventListener('error', onError)
    show(node, entry)
    watch(node, entry)
    if (entry.key && !finals.has(entry.key)) schedule(120)
    return {
        update(next: string | undefined) {
            entry.original = next ?? ''
            entry.key = previewKey(next)
            show(node, entry)
            if (entry.key && !finals.has(entry.key)) schedule(120)
        },
        destroy() {
            entries.delete(node)
            node.removeEventListener('error', onError)
            observer?.unobserve(node)
            // the server is told (by the next question) that this picture is no longer wanted
            if (hadWanted) schedule(120)
        },
    }
}
