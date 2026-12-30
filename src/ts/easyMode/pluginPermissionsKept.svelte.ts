// 방주(g47): 플러그인 권한 — 정한 것을 적고 읽고, 플러그인이 쓰려 할 때 판단하고, 필요하면 묻는 부분. 계산은 pluginPermissions.ts.
//   RisuBard의 v3.svelte.ts가 부른다(permitted, askPermission, carryChoices, forgetChoices). 정하지 않은 권한은 전부 RisuBard의 원래 길로 간다.
//   서버의 `cache/` 자리에 파일 하나로 둔다(RisuBard도 권한의 답을 여기에 둔다). 앱의 저장 자료나 백업에는 들어가지 않는다.
//   두 기기가 같이 적어도 서로 지우지 않게, 읽은 것에 한 가지만 고쳐 "그 사이에 바뀌지 않았으면"이라는 조건으로 적고, 바뀌었으면 다시 읽어 고친다.
import { alertSelect } from '../alert'
import type { PluginPermission } from '../plugins/apiV3/pluginPermissionCache'
import { readPersistentJsonWithVersion, writePersistentJson, writePersistentJsonConditional } from '../storage/persistentKv'
import { afterYes, carriedChoices, choiceAt, cleanChoices, kindOf, verdict, withChoice, type KeptChoice, type KeptChoices, type PermissionChoice } from './pluginPermissions'

const KEPT_KEY = 'cache/bangju-plugin-permissions.json'
const STALE_MS = 60_000

/** What is chosen, for the screen. */
export const permissionChoices = $state<{ all: KeptChoices; refused: string[] }>({ all: {}, refused: [] })

let loading: Promise<void> | null = null
let readAt = 0
function read(): Promise<void> {
    return loading ??= (async () => {
        try {
            permissionChoices.all = cleanChoices((await readPersistentJsonWithVersion<unknown>(KEPT_KEY)).value)
            readAt = Date.now()
        } catch (error) {
            // not to be read right now: what is known stays, and what is not known is asked
            console.warn('[Bangju] plugin permissions could not be read', error)
        } finally { loading = null }
    })()
}
/** Reads what is kept, unless it was read just now. */
export async function loadChoices(fresh = false): Promise<void> {
    if (fresh || !readAt) await read()
    else if (Date.now() - readAt > STALE_MS) void read()
}

let writing: Promise<unknown> = Promise.resolve()
/** Puts one choice down. The rest of the file stays as whoever wrote last left it. */
function keep(change: (kept: KeptChoices) => KeptChoices): Promise<void> {
    permissionChoices.all = change(permissionChoices.all)
    const run = writing.catch(() => {}).then(async () => {
        for (let attempt = 0; ; attempt++) {
            const { value, etag } = await readPersistentJsonWithVersion<unknown>(KEPT_KEY)
            const next = change(cleanChoices(value))
            try {
                if (etag) await writePersistentJsonConditional(KEPT_KEY, next, etag)
                else await writePersistentJson(KEPT_KEY, next)
                permissionChoices.all = next
                readAt = Date.now()
                return
            } catch (error) {
                if (attempt >= 4) throw error
            }
        }
    })
    writing = run
    return run
}

const keyOf = (plugin: string, kind: string, code: string) => `${plugin}\n${kind}\n${code}`

/** Chosen by hand on the screen. "묻기" also ends a yes that was given before. */
export async function choosePermission(plugin: string, kind: PluginPermission, choice: PermissionChoice, code: string): Promise<void> {
    await choosePermissions([{ plugin, kind, code }], choice)
}
/** The same for several at once: put down in one go. */
export async function choosePermissions(items: readonly { plugin: string; kind: PluginPermission; code: string }[], choice: PermissionChoice): Promise<void> {
    if (!items.length) return
    permissionChoices.refused = permissionChoices.refused.filter((refused) => !items.some((item) => refused.startsWith(`${item.plugin}\n${item.kind}\n`)))
    await keep((kept) => items.reduce((all, { plugin, kind, code }) => withChoice(all, plugin, kind, (choice === 'allow' ? { choice, code } : { choice }) satisfies KeptChoice), kept))
}
/** The plugin was updated in the app: its new code goes on with what was allowed. (If it cannot be written down, the plugin is updated all the same, and asks once more another time.) */
export async function carryChoices(from: string, to: string): Promise<void> {
    await loadChoices(true)
    if (!carriedChoices(permissionChoices.all, from, to)) return
    await keep((kept) => carriedChoices(kept, from, to) ?? kept).catch((error) => console.warn('[Bangju] what was allowed could not be carried over to the updated plugin', error))
}
/** The app's own "권한 응답 초기화" clears these too. Without a name: all plugins. */
export async function forgetChoices(plugin?: string): Promise<void> {
    permissionChoices.refused = plugin === undefined ? [] : permissionChoices.refused.filter((item) => !item.startsWith(`${plugin}\n`))
    await loadChoices()
    if (plugin === undefined ? !Object.keys(permissionChoices.all).length : !Object.hasOwn(permissionChoices.all, plugin)) return
    await keep((kept) => (plugin === undefined ? {} : Object.fromEntries(Object.entries(kept).filter(([name]) => name !== plugin))))
}

/**
 * The question can come while something is being typed: the Enter meant for the chat must not answer it. The window puts the cursor on its
 * first button (here "계속 허용"); it is moved to the window itself, so that only a press on a button, or Tab and then Enter, is an answer.
 */
function keepEnterOut(): void {
    if (typeof document === 'undefined') return
    const until = Date.now() + 1500
    const move = () => {
        const on = document.activeElement
        const box = on instanceof HTMLElement && on.tagName === 'BUTTON' ? on.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') : null
        if (box) { box.tabIndex = -1; box.focus(); return }
        if (Date.now() < until) requestAnimationFrame(move)
    }
    requestAnimationFrame(move)
}

/** Said "계속 허용" to the question that was just answered. */
const always = new Set<string>()
/** The question itself, in place of the app's yes/no window: the same words, with "계속 허용" to choose as well. */
export async function askPermission(plugin: string, kind: PluginPermission, words: string): Promise<boolean> {
    const periodic = kindOf(kind)?.periodic
    const options = periodic ? ['계속 허용 (다시 묻지 않기)', '3일 동안 허용', '아니오'] : ['허용', '아니오']
    const question = alertSelect(options, `${words.replaceAll('||', '│')}\n\n나중에 바꾸는 곳: 옆 창 → 플러그인 → 이름 → 설정 · 권한`)
    keepEnterOut()
    const answer = String(await question)
    always.delete(`${plugin}\n${kind}`)
    if (periodic && answer === '0') always.add(`${plugin}\n${kind}`)
    return periodic ? answer === '0' || answer === '1' : answer === '0'
}

const waiting = new Map<string, Promise<boolean>>()
/**
 * May this plugin do this now? `ask(anew)` goes the app's own way: the answer it remembers, or the question (anew: the question in any case).
 * Asked for the same thing several times at once, it puts one question. A no holds until the app is opened again.
 */
export async function permitted(plugin: string, code: string, kind: PluginPermission, ask: (anew: boolean) => Promise<boolean>): Promise<boolean> {
    if (!kindOf(kind)) return ask(false)
    await loadChoices()
    const key = keyOf(plugin, kind, code)
    const now = verdict(choiceAt(permissionChoices.all, plugin, kind), code, Date.now())
    if (typeof now === 'boolean') return now
    if (permissionChoices.refused.includes(key)) return false
    const before = waiting.get(key)
    if (before) return before
    const run = (async () => {
        const granted = await ask(now === 'ask-anew')
        const mark = `${plugin}\n${kind}`
        const forGood = always.delete(mark)
        if (!granted) {
            permissionChoices.refused = [...permissionChoices.refused, key]
            return false
        }
        const next = afterYes(choiceAt(permissionChoices.all, plugin, kind), kind, code, Date.now(), forGood)
        // (the plugin does not wait for the writing; if it fails, the question simply comes again another time)
        if (next) void keep((kept) => withChoice(kept, plugin, kind, next)).catch((error) => console.warn('[Bangju] plugin permission could not be kept', error))
        return true
    })().finally(() => waiting.delete(key))
    waiting.set(key, run)
    return run
}

/** What the chat says when a plugin's model is wanted and the plugin may not call models. */
export const modelRefusedWords = (plugin: string): string => `플러그인 "${plugin}"의 "모델 부르기" 권한이 막혀 있어서 보내지 않았습니다. 옆 창 → 플러그인 → 이름 → 설정 · 권한에서 허용할 수 있습니다.`

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && readAt) void read() })
