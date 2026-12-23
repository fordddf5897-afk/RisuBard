// 방주: 들어갈 때 얼마나 받았는지 보여 준다. "지켜보기만" 한다.
//
// - 앱이 저장 자료를 읽는 길은 건드리지 않는다. window.fetch를 한 겹 싸서, 저장 자료(database/database.bin)를 받는
//   응답의 사본(clone)을 옆에서 읽으며 받은 양만 센다. 앱은 원래의 응답을 원래대로 받는다.
// - 여기서 나는 오류는 전부 삼킨다. 잘못돼도 숫자가 안 나올 뿐, 앱이 켜지는 것은 막지 않는다.
// - 저장 자료는 압축돼서 오므로 서버가 전체 크기를 알려 주지 않는다. 지난번에 받은 양을 이 브라우저에 적어 두었다가
//   "전체"의 어림값으로 쓴다(처음 들어온 브라우저에서는 받은 양과 속도만 보인다).
// - RisuBard의 원래 파일은 하나도 고치지 않는다. 화면의 글은 로딩 화면의 "…하는 중" 줄 아래에 이 파일이 직접 붙인다.

// 크기와 시간을 글로 적는 두 함수는 startupFormat.ts에 있다(여는 시간 기록 startupLog.ts도 같이 쓴다). 여기서는 그대로 내보낸다.
import { formatBytes, formatSeconds } from './startupFormat'
import { STARTUP_LOG_KEY, STARTUP_OPEN_KEY, UNFINISHED_MIN_MS, addRun, leftOpen, parseRuns, type StartupRun } from './startupLog'
export { formatBytes, formatSeconds }

const DATABASE_KEY = 'database/database.bin'
const LAST_BYTES_KEY = 'bangju.startup.dbBytes'
const LAST_RUN_KEY = 'bangju.startup.last'

/** How much of the save data has come, and how the start is going. */
export interface StartupProgress {
    /** Bytes of the save data received so far (after decompression). */
    received: number
    /** Bytes it came to the last time in this browser; 0 when not known. */
    lastTotal: number
    /** The save data has all come. */
    done: boolean
    /** Receiving has begun. */
    started: boolean
    /** Bytes per second lately; 0 when not known yet. */
    speed: number
    /** Milliseconds the receiving took (once done) or has taken so far. */
    receiveMs: number
}


/** Bytes per second over the last few seconds of samples ({ at: ms, bytes: total so far }). */
export function recentSpeed(samples: readonly { at: number; bytes: number }[], windowMs = 3000): number {
    if (samples.length < 2) return 0
    const last = samples[samples.length - 1]
    let first = samples[0]
    for (const sample of samples) {
        if (last.at - sample.at <= windowMs) { first = sample; break }
    }
    const span = last.at - first.at
    if (span < 200) return 0
    return Math.max(0, (last.bytes - first.bytes) / (span / 1000))
}

/** The line about the save data. Empty before anything has come. */
export function progressLine(progress: StartupProgress): string {
    if (!progress.started) return ''
    const got = formatBytes(progress.received)
    if (progress.done) {
        const average = progress.receiveMs > 0 ? progress.received / (progress.receiveMs / 1000) : 0
        return `저장 자료 ${got}를 ${formatSeconds(progress.receiveMs)}에 받았습니다` + (average > 0 ? ` (평균 ${formatBytes(average)}/초)` : '')
    }
    const speed = progress.speed > 0 ? ` · ${formatBytes(progress.speed)}/초` : ''
    if (progress.lastTotal > 0 && progress.received <= progress.lastTotal) {
        const percent = Math.min(99, Math.floor((progress.received / progress.lastTotal) * 100))
        const left = progress.speed > 0 ? ` · 약 ${formatSeconds(((progress.lastTotal - progress.received) / progress.speed) * 1000)} 남음` : ''
        return `저장 자료 받는 중 · ${got} / 약 ${formatBytes(progress.lastTotal)} (${percent}%)${speed}${left}`
    }
    // 처음 들어온 브라우저이거나, 지난번보다 자료가 늘었다: 전체를 모르므로 받은 양과 속도만 말한다.
    return `저장 자료 받는 중 · ${got}${progress.lastTotal > 0 ? ' (지난번보다 늘었습니다)' : ''}${speed}`
}

/**
 * The line about the whole start: how long since the page was opened, and how long the program itself took to come.
 * (Which stage the app is at is told by the app's own line above; it is not counted here, because stages that pass
 * quickly would be missed and the number would be wrong.)
 *
 * `asleepMs`: time this tab could not work — it was behind another tab, or the device slept. A browser slows down or
 * stops a tab it does not show, so the start does not go on then; counting that time made the line say "165분".
 * It is left out of "들어온 지", and said apart so that the number can be trusted.
 */
export function elapsedLine(nowMs: number, bootMs: number, asleepMs = 0): string {
    const asleep = Math.max(0, Math.min(asleepMs, nowMs))
    const line = `들어온 지 ${formatSeconds(nowMs - asleep)} · 프로그램 받기 ${formatSeconds(bootMs)}`
    return asleep >= ASLEEP_SHOWN_MS ? `${line} · 탭이 뒤에 있거나 기기가 쉰 시간(${formatSeconds(asleep)})은 뺐습니다. 그동안은 브라우저가 일을 멈춥니다` : line
}

/** Shorter stretches of sleep are not worth a remark. */
export const ASLEEP_SHOWN_MS = 5000
/** The watch looks every 250ms; a longer gap between two looks means the tab was held back. */
export const TICK_MS = 250
const HELD_BACK_MS = 2000

/**
 * How much of the gap between two looks was sleep. A tab behind another one is looked at about once a second at best
 * (then once a minute), a frozen tab or a sleeping device not at all; a tab in front every 250ms.
 */
export function asleepIn(gapMs: number, hidden: boolean): number {
    if (!Number.isFinite(gapMs) || gapMs <= 0) return 0
    if (hidden) return gapMs
    return gapMs > HELD_BACK_MS ? gapMs - TICK_MS : 0
}

const hexOf = (text: string) => [...new TextEncoder().encode(text)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

/** Is this request the app reading its save data from the server? */
export function isDatabaseRead(input: unknown, init?: { headers?: unknown; method?: string } | null): boolean {
    try {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as { url?: string })?.url ?? ''
        if (!/\/api\/read(?:\?|$)/.test(url)) return false
        const source = init?.headers ?? (input as { headers?: unknown })?.headers
        if (!source) return false
        const headers = source instanceof Headers ? source : new Headers(source as Record<string, string>)
        return headers.get('file-path') === hexOf(DATABASE_KEY)
    } catch {
        return false
    }
}

interface WatchDeps {
    /** Becomes true once the app has finished starting. */
    onLoaded: (done: () => void) => void
    /** Called after this start has been written into the device's record (startupLog.ts). */
    onRecorded?: () => void
    /** (g43) The start is taking long, or the page is being left before it is done: what is known so far. Only after the server let us in. */
    onOpening?: (run: StartupRun) => void
}

/** (g43) A start still going on this long after the save data began to come is told to the server. */
export const OPENING_TOLD_MS = 5000

/** Is the app asking something (the password, a question at the start)? The time it waits for the answer is not the app's. */
export function isAsking(root: ParentNode): boolean {
    return Boolean(root.querySelector('[role="dialog"] input, [role="dialog"] button, [role="alertdialog"] button'))
}

let watching = false

/**
 * Starts watching. Called once, as the app's code is first run (before it reads its save data).
 * Returns a function that stops it (also called by itself once the app has started).
 */
export function startStartupWatch(deps: WatchDeps): () => void {
    if (watching || typeof window === 'undefined' || typeof window.fetch !== 'function' || typeof document === 'undefined') return () => {}
    watching = true
    const bootMs = performance.now()
    let lastTotal = 0
    try { lastTotal = Math.max(0, Number(localStorage.getItem(LAST_BYTES_KEY)) || 0) } catch { /* no storage: the total stays unknown */ }
    const progress: StartupProgress = { received: 0, lastTotal, done: false, started: false, speed: 0, receiveMs: 0 }
    let samples: { at: number; bytes: number }[] = []
    let receiveStart = 0
    let stopped = false
    // the server has answered with the save data: it knows who we are, and will take a word about this start
    let letIn = false

    async function follow(response: Response) {
        if (stopped || !response.ok || !response.body) return
        // 사본을 읽는다: 앱이 읽는 원래 응답은 그대로다.
        const reader = response.clone().body?.getReader()
        if (!reader) return
        progress.started = true
        if (!letIn) { letIn = true; setTimeout(tellOpening, OPENING_TOLD_MS) }
        progress.done = false
        progress.received = 0
        receiveStart = performance.now()
        samples = [{ at: receiveStart, bytes: 0 }]
        try {
            for (;;) {
                const { done, value } = await reader.read()
                if (done) break
                progress.received += value?.byteLength ?? 0
                const at = performance.now()
                samples.push({ at, bytes: progress.received })
                if (samples.length > 400) samples = samples.slice(-200)
                if (stopped) { void reader.cancel().catch(() => {}); return }
            }
            progress.done = true
            progress.receiveMs = performance.now() - receiveStart
            if (progress.received > 0) {
                try { localStorage.setItem(LAST_BYTES_KEY, String(progress.received)) } catch { /* not remembered */ }
            }
        } catch {
            // 받다가 끊겼다(앱 쪽에서도 같은 일이 나고, 앱이 알아서 다룬다). 사본을 놓아 준다.
            void reader.cancel().catch(() => {})
        }
    }

    const original = window.fetch
    const wrapped: typeof window.fetch = function (this: unknown, ...args: Parameters<typeof window.fetch>) {
        const pending = original.apply(this === undefined ? window : this, args)
        try {
            if (!stopped && isDatabaseRead(args[0], args[1] as { headers?: unknown })) {
                pending.then((response) => { void follow(response).catch(() => {}) }, () => {})
            }
        } catch { /* watching must never get in the way */ }
        return pending
    } as typeof window.fetch
    window.fetch = wrapped

    // 로딩 화면의 "…하는 중" 줄 아래에 두 줄을 붙인다. 로딩 화면이 사라지면 같이 사라진다.
    let box: HTMLElement | null = null
    function draw() {
        try {
            if (!progress.done && progress.started) {
                progress.speed = recentSpeed(samples)
                progress.receiveMs = performance.now() - receiveStart
            }
            if (!box || !box.isConnected) {
                const status = document.querySelector('[data-startup-version]')?.parentElement?.querySelector('[role="status"]')
                const row = status?.parentElement
                if (!row?.parentElement) return
                box = document.createElement('div')
                box.setAttribute('data-bangju-startup', '')
                box.style.cssText = 'margin-top:0.75rem;max-width:90vw;text-align:center;font-size:0.8rem;line-height:1.5;opacity:0.8;font-variant-numeric:tabular-nums'
                box.append(document.createElement('p'), document.createElement('p'))
                row.insertAdjacentElement('afterend', box)
            }
            const [first, second] = box.children
            const line = progressLine(progress)
            if (first.textContent !== line) first.textContent = line
            const whole = elapsedLine(performance.now() - waitedMs, bootMs, asleepMs)
            if (second.textContent !== whole) second.textContent = whole
        } catch { /* nothing shown this time */ }
    }
    // Time the tab could not work (behind another tab, or the device asleep) is measured by the gaps between looks.
    let asleepMs = 0
    // (g43) Time a question stood on the screen (the password, mostly) is not the app's time either.
    let waitedMs = 0
    let lookedAt = performance.now()
    let looks = 0
    const look = () => {
        const at = performance.now()
        try {
            const asleep = asleepIn(at - lookedAt, document.hidden)
            asleepMs += asleep
            if (isAsking(document)) waitedMs += Math.max(0, at - lookedAt - asleep)
        } catch { /* counted as awake */ }
        lookedAt = at
        // kept about once a second: a phone may close the page without a word
        if (++looks % 4 === 0) keepOpen()
        draw()
    }
    const timer = setInterval(look, TICK_MS)

    // (g43) 끝까지 못 연 것도 남긴다: 켜지는 동안 "여기까지 왔다"를 이 기기에 적어 두고, 다 켜지면 지운다. 다음에 열 때 남아 있으면
    // 지난번은 끝까지 못 연 것이다. 서버가 들여보내 준 뒤라면(저장 자료를 받기 시작) 오래 걸릴 때와 화면을 떠날 때 서버에도 알린다.
    const began = Math.round(Date.now() - performance.now())
    const soFar = (): StartupRun => ({
        at: Date.now(), totalMs: Math.max(1, Math.round(performance.now() - asleepMs - waitedMs)), asleepMs: Math.round(asleepMs),
        bytes: progress.received, receiveMs: progress.started ? Math.round(progress.done ? progress.receiveMs : performance.now() - receiveStart) : 0,
        ...(waitedMs >= 1 ? { waitedMs: Math.round(waitedMs) } : {}), began, unfinished: true,
    })
    function keepOpen() {
        try { localStorage.setItem(STARTUP_OPEN_KEY, JSON.stringify(soFar())) } catch { /* not kept */ }
    }
    function tellOpening() {
        if (stopped || !letIn) return
        const run = soFar()
        if (run.totalMs >= UNFINISHED_MIN_MS) { try { deps.onOpening?.(run) } catch { /* told the next time */ } }
    }
    const leaving = () => { if (document.hidden) { keepOpen(); tellOpening() } }
    document.addEventListener('visibilitychange', leaving)
    try {
        const kept = localStorage.getItem(STARTUP_OPEN_KEY)
        const reloaded = (performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload'
        const last = leftOpen(kept, Date.now(), reloaded)
        if (last) localStorage.setItem(STARTUP_LOG_KEY, JSON.stringify(addRun(parseRuns(localStorage.getItem(STARTUP_LOG_KEY)), last)))
        if (kept) localStorage.removeItem(STARTUP_OPEN_KEY)
    } catch { /* no storage */ }

    // ready: 앱이 다 켜져서 멈추는 것이면 true. 그때만 이번에 걸린 시간을 이 기기의 기록에 한 줄 더한다(startupLog.ts).
    const stop = (ready = false) => {
        if (stopped) return
        stopped = true
        clearInterval(timer)
        document.removeEventListener('visibilitychange', leaving)
        try { if (ready) localStorage.removeItem(STARTUP_OPEN_KEY) } catch { /* no storage */ }
        if (window.fetch === wrapped) window.fetch = original
        try { box?.remove() } catch { /* already gone */ }
        try {
            sessionStorage.setItem(LAST_RUN_KEY, JSON.stringify({
                bytes: progress.received, done: progress.done, receiveMs: Math.round(progress.receiveMs), bootMs: Math.round(bootMs), totalMs: Math.round(performance.now() - asleepMs - waitedMs), asleepMs: Math.round(asleepMs),
            }))
        } catch { /* not kept */ }
        if (ready) {
            try {
                const run: StartupRun = {
                    at: Date.now(), totalMs: Math.max(1, Math.round(performance.now() - asleepMs - waitedMs)), asleepMs: Math.round(asleepMs),
                    ...(waitedMs >= 1 ? { waitedMs: Math.round(waitedMs) } : {}), began,
                    // 다 받은 것을 본 때만 양을 적는다(못 봤으면 0: 어림하지 않는다).
                    bytes: progress.done ? progress.received : 0, receiveMs: progress.done ? Math.round(progress.receiveMs) : 0,
                }
                localStorage.setItem(STARTUP_LOG_KEY, JSON.stringify(addRun(parseRuns(localStorage.getItem(STARTUP_LOG_KEY)), run)))
                deps.onRecorded?.()
            } catch { /* not kept: the app has started all the same */ }
        }
    }
    try { deps.onLoaded(() => stop(true)) } catch { /* stops by the time limit below */ }
    // 무슨 일이 있어도 십 분 뒤에는 그만 지켜본다(그때는 기록하지 않는다: 다 켜진 것이 아니다).
    setTimeout(() => stop(false), 10 * 60 * 1000)
    return () => stop(false)
}
