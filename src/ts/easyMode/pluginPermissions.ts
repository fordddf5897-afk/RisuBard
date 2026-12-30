// 방주(g47): 플러그인 권한을 사용자가 직접 정하기 — 계산만 하는 부분.
//   RisuBard는 권한 종류마다, 플러그인의 코드가 바뀔 때마다, 대부분은 허용한 지 3일마다 다시 묻는다. 여기서는 권한마다
//   "허용"(묻지 않고 쓰게 함) · "묻기"(RisuBard가 하던 대로) · "막기"(묻지 않고 못 쓰게 함)를 정해 둔다. 정하지 않은 것은 전부 "묻기"다.
//   "허용"은 그 코드에만 적용된다. 앱에서 업데이트하면(또는 업데이트 주소가 같은 새 파일을 넣으면) 새 코드로 이어진다(carriedChoices, g56).
//   다른 길로 코드가 바뀌면 한 번 다시 묻고, "예"면 새 코드로 이어진다. "막기"는 코드가 바뀌어도 그대로다.
//   적고 읽는 일과 묻는 일은 pluginPermissionsKept.svelte.ts, 화면은 src/lib/EasyMode/EasyPluginEdit.svelte.
import type { PluginPermission } from '../plugins/apiV3/pluginPermissionCache'

export type PermissionChoice = 'allow' | 'ask' | 'block'
export interface KeptChoice {
    choice: PermissionChoice
    /** The hash of the plugin's code that the yes was given to. */
    code?: string
    /** Of "묻기" only: a yes given to a question holds until then. */
    until?: number
}
/** Plugin name → permission → what was chosen. */
export type KeptChoices = Record<string, Partial<Record<PluginPermission, KeptChoice>>>

export interface PermissionKind {
    kind: PluginPermission
    name: string
    what: string
    /** The app asks again three days after a yes. */
    periodic: boolean
    /** Handed over once and then held: a change is felt only when the plugin is started again. */
    held: boolean
    /** How the plugin's code looks when it uses this. */
    used: RegExp
}
export const PERMISSION_KINDS: readonly PermissionKind[] = [
    { kind: 'provider', name: '모델 부르기', what: '답을 만드는 모델을 대신 부릅니다. Provider Manager 같은 플러그인의 모델을 쓰려면 있어야 합니다. API 요금이 나갈 수 있습니다.', periodic: true, held: false, used: /\baddProvider\b/ },
    { kind: 'db', name: '저장 자료 읽기', what: '작품, 대화, 설정을 읽습니다.', periodic: true, held: false, used: /\bgetDatabase\b/ },
    { kind: 'dbWrite', name: '저장 자료 고치기', what: '작품, 대화, 로어북, 모듈, 설정을 바꿉니다.', periodic: true, held: false, used: /\b(setDatabase(Lite)?|patchDatabase|setChar(acter)?|setCharacterToIndex|setChatToIndex)\b/ },
    { kind: 'replacer', name: '주고받는 글 바꾸기', what: '모델에 보내는 글과 받은 답을 읽고 바꿉니다.', periodic: true, held: true, used: /\b(addRisuReplacer|addRisuChatListener|registerBodyIntercepter)\b/ },
    { kind: 'mainDom', name: '앱 화면 만지기', what: '앱의 화면을 읽고, 버튼이나 창을 넣거나 바꿉니다.', periodic: false, held: true, used: /\bgetRootDocument\b/ },
    { kind: 'inlay', name: '대화의 그림', what: '대화에 붙은 그림을 읽거나 새 그림을 넣습니다.', periodic: true, held: false, used: /\b(readInlay|createInlay)\b/ },
    { kind: 'sendChat', name: '대신 말하기', what: '나 대신 메시지를 보냅니다. 답이 만들어져서 요금이 나갈 수 있습니다.', periodic: false, held: false, used: /\bsendChat\b/ },
    { kind: 'embedding', name: '글 유사도 비교', what: '임베딩 모델로 글이 얼마나 비슷한지 비교합니다. API 요금이 나갈 수 있습니다.', periodic: true, held: false, used: /\b(similaritySearchScored|createEmbeddingIndex)\b/ },
    { kind: 'fetchLogs', name: '요청 기록 보기', what: '모델에 보낸 요청과 답의 기록을 읽습니다.', periodic: false, held: false, used: /\bgetFetchLogs\b/ },
    { kind: 'bardWikiWrite', name: '바드위키 고치기', what: '지금 대화의 바드위키 문서를 만들고, 고치고, 지웁니다.', periodic: false, held: false, used: /BardWiki/ },
]
export const PERIOD_MS = 3 * 24 * 60 * 60 * 1000
/** For a yes that has no end but the next change of the code. */
export const NO_END = Number.MAX_SAFE_INTEGER

export const kindOf = (kind: string): PermissionKind | undefined => PERMISSION_KINDS.find((item) => item.kind === kind)

/** Only what is well formed of what was read; anything else is as if it was never chosen (then the app asks). */
export function cleanChoices(raw: unknown): KeptChoices {
    const kept: KeptChoices = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return kept
    for (const [plugin, own] of Object.entries(raw)) {
        if (!own || typeof own !== 'object') continue
        for (const { kind } of PERMISSION_KINDS) {
            const one = (own as Record<string, unknown>)[kind] as Partial<KeptChoice> | undefined
            if (!one || typeof one !== 'object' || !['allow', 'ask', 'block'].includes(String(one.choice))) continue
            // (a yes that does not say to which code it was given is no yes)
            if (one.choice === 'allow' && typeof one.code !== 'string') continue
            Object.defineProperty(kept, plugin, { value: { ...(Object.hasOwn(kept, plugin) ? kept[plugin] : {}), [kind]: {
                choice: one.choice as PermissionChoice, ...(typeof one.code === 'string' ? { code: one.code } : {}), ...(typeof one.until === 'number' && Number.isFinite(one.until) ? { until: one.until } : {}),
            } }, enumerable: true, configurable: true, writable: true })
        }
    }
    return kept
}

export const choiceAt = (kept: KeptChoices, plugin: string, kind: PluginPermission): KeptChoice | undefined => (Object.hasOwn(kept, plugin) ? kept[plugin][kind] : undefined)

/** With this one put in (undefined: taken out). Never changes what it was given. */
export function withChoice(kept: KeptChoices, plugin: string, kind: PluginPermission, choice: KeptChoice | undefined): KeptChoices {
    const own = { ...(Object.hasOwn(kept, plugin) ? kept[plugin] : {}) }
    if (choice) own[kind] = choice
    else delete own[kind]
    const rest = Object.fromEntries(Object.entries(kept).filter(([name]) => name !== plugin))
    return Object.keys(own).length ? { ...rest, [plugin]: own } : rest
}

/** Whether the plugin may do it now: true, false, or that it has to be asked — anew, or as the app always did. */
export function verdict(choice: KeptChoice | undefined, code: string, now: number): boolean | 'ask' | 'ask-anew' {
    if (!choice) return 'ask'
    if (choice.choice === 'block') return false
    const sameCode = choice.code === code
    if (choice.choice === 'allow') return sameCode || 'ask-anew'
    return (sameCode && (choice.until ?? 0) > now) || 'ask-anew'
}

/**
 * The plugin was updated in the app: what was allowed for the old code is allowed for the new one. A yes that ends after three days
 * keeps the day it ends. Null when nothing was allowed for the old code. (By the code alone: it holds the plugin's name.)
 */
export function carriedChoices(kept: KeptChoices, from: string, to: string): KeptChoices | null {
    const moved = Object.entries(kept).flatMap(([plugin, own]) => Object.entries(own).filter(([, one]) => one.code === from).map(([kind, one]) => ({ plugin, kind: kind as PluginPermission, one })))
    if (!moved.length || from === to) return null
    return moved.reduce((all, { plugin, kind, one }) => withChoice(all, plugin, kind, { ...one, code: to }), kept)
}

/** What a yes to the question leaves behind. `always`: the answer was "계속 허용". */
export function afterYes(choice: KeptChoice | undefined, kind: PluginPermission, code: string, now: number, always: boolean): KeptChoice | undefined {
    if (always || choice?.choice === 'allow') return { choice: 'allow', code }
    // (never chosen: the app itself remembers the yes, as it always did)
    if (!choice) return undefined
    return { choice: 'ask', code, until: kindOf(kind)?.periodic ? now + PERIOD_MS : NO_END }
}

/** The permissions a plugin's code seems to use, and the others. A plugin can also be found asking for one by name. */
export function kindsUsed(script: string, known: readonly PluginPermission[]): { used: PermissionKind[]; others: PermissionKind[] } {
    const byName = script.includes('requestPluginPermission')
    const uses = (item: PermissionKind) => known.includes(item.kind) || item.used.test(script) || (byName && new RegExp(`['"\`]${item.kind}['"\`]`).test(script))
    return { used: PERMISSION_KINDS.filter(uses), others: PERMISSION_KINDS.filter((item) => !uses(item)) }
}

// ---- 여러 플러그인을 한꺼번에(g48) ----
export interface PickedPlugin {
    name: string
    label: string
    script: string
}
/** One permission, and those of the picked plugins whose code uses it. `now`: what is chosen, when it is the same for all of them. */
export interface SharedPermission {
    item: PermissionKind
    who: { name: string; label: string; choice: PermissionChoice }[]
    now: PermissionChoice | 'mixed'
}
/** Only what each plugin's own code uses: a permission no picked plugin uses is not offered, and one that a plugin does not use is not given to it. */
export function sharedPermissions(plugins: readonly PickedPlugin[], kept: KeptChoices): SharedPermission[] {
    const uses = plugins.map((plugin) => ({ plugin, used: kindsUsed(plugin.script, Object.keys(Object.hasOwn(kept, plugin.name) ? kept[plugin.name] : {}) as PluginPermission[]).used }))
    return PERMISSION_KINDS.flatMap((item) => {
        const who = uses.filter(({ used }) => used.includes(item)).map(({ plugin }) => ({ name: plugin.name, label: plugin.label, choice: choiceAt(kept, plugin.name, item.kind)?.choice ?? 'ask' as const }))
        return who.length ? [{ item, who, now: who.every((one) => one.choice === who[0].choice) ? who[0].choice : 'mixed' as const }] : []
    })
}
export const CHOICE_NAMES: Record<PermissionChoice, string> = { allow: '허용', ask: '묻기', block: '막기' }
/** Who is named under a permission; with what each has, when they differ. */
export function whoLine(shared: SharedPermission): string {
    return shared.who.map((one) => (shared.now === 'mixed' ? `${one.label}(${CHOICE_NAMES[one.choice]})` : one.label)).join(', ')
}
/** Asked before everything is allowed at once: all of it is named. */
export function allowAllQuestion(shared: readonly SharedPermission[], plugins: number): string {
    return `플러그인 ${plugins}개에 아래 권한을 한꺼번에 허용합니다.\n\n${shared.map((one) => `· ${one.item.name}: ${one.who.map((who) => who.label).join(', ')}`).join('\n')}\n\n묻지 않고 쓰게 됩니다. 만든 사람을 믿을 수 있는 플러그인만 골랐는지 봐 주세요.${shared.some((one) => ['provider', 'sendChat', 'embedding'].includes(one.item.kind)) ? ' 요금이 나갈 수 있는 권한이 들어 있습니다.' : ''}\n앱에서 업데이트하면 허용해 둔 권한이 그대로 이어집니다. 파일로 새로 넣으면 한 번 다시 물을 수 있습니다.\n\n허용할까요?`
}

/** The words under a permission: how it stands now. `app`: what the app itself remembers of a question. */
export function standing(choice: KeptChoice | undefined, code: string, now: number, app: { granted?: boolean; until?: number } | undefined, refused: boolean): string {
    const until = (at: number) => { const day = new Date(at); return `${day.getMonth() + 1}월 ${day.getDate()}일 ${String(day.getHours()).padStart(2, '0')}:${String(day.getMinutes()).padStart(2, '0')}` }
    if (choice?.choice === 'block') return '묻지 않고 막습니다.'
    if (choice?.choice === 'allow') return choice.code === code ? '묻지 않고 허용합니다.' : '플러그인의 코드가 바뀌어서, 다음에 쓸 때 한 번 다시 묻습니다.'
    if (refused) return '아니오라고 답해서, 앱을 다시 열 때까지 막혀 있습니다.'
    const end = choice ? (choice.code === code ? choice.until : undefined) : app?.granted ? app.until ?? NO_END : undefined
    if (end !== undefined && end > now) return end === NO_END ? '허용해 두었습니다. 파일로 새로 넣으면 다시 물을 수 있습니다.' : `허용해 두었습니다. ${until(end)}에 다시 묻습니다.`
    if (!choice && app?.granted === false) return '거부해 두었습니다. 다시 묻지 않습니다.'
    return '다음에 쓸 때 묻습니다.'
}
