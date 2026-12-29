// 방주: 간편 모드의 옆 창에서 모듈·플러그인을 다룰 때 쓰는 셈. 화면 없이 시험할 수 있게 순수 함수만 둔다.
// 여기서 읽고 쓰는 값은 전부 RisuBard가 원래 쓰는 것이다(전체 켜짐 목록, 봇의 모듈 목록, 플러그인의 켜짐).
// 방주가 새로 만드는 저장 값은 없다.

/** A module is switched on through any of these (RisuBard's own rules, `getModules`). */
export type ModuleWay = 'global' | 'bot' | 'chat' | 'persona' | 'preset'

export const MODULE_WAYS: readonly ModuleWay[] = ['global', 'bot', 'chat', 'persona', 'preset']

export const MODULE_WAY_LABELS: Record<ModuleWay, string> = {
    global: '전체',
    bot: '이 봇',
    chat: '이 채팅',
    persona: '페르소나',
    preset: '프리셋',
}

export interface ModuleRef {
    id: string
    namespace?: string
}

/** The id lists a module can be named in. A list that does not apply here (no bot, no chat) is left out. */
export interface ModuleScopes {
    globalIds?: readonly string[] | null
    botIds?: readonly string[] | null
    chatIds?: readonly string[] | null
    /** The active persona's list, with the id of the module embedded in that persona. */
    personaIds?: readonly (string | null | undefined)[] | null
    /** The preset's module link (`moduleIntergration`, already split). */
    presetIds?: readonly string[] | null
}

function names(module: ModuleRef, ids: readonly (string | null | undefined)[] | null | undefined): boolean {
    if (!ids || !module.id) return false
    // RisuBard switches a module on when a list names its id or its namespace.
    return ids.includes(module.id) || Boolean(module.namespace && ids.includes(module.namespace))
}

/** Through which ways this module is on right now (in the order they are shown); empty when it is off. */
export function moduleWays(module: ModuleRef, scopes: ModuleScopes): ModuleWay[] {
    const lists: Record<ModuleWay, ModuleScopes[keyof ModuleScopes]> = {
        global: scopes.globalIds,
        bot: scopes.botIds,
        chat: scopes.chatIds,
        persona: scopes.personaIds,
        preset: scopes.presetIds,
    }
    return MODULE_WAYS.filter((way) => names(module, lists[way]))
}

/** "전체 · 이 봇"; an empty text when the module is off. */
export function waysText(ways: readonly ModuleWay[]): string {
    return ways.map((way) => MODULE_WAY_LABELS[way]).join(' · ')
}

/** The preset's module link is one text with commas. */
export function splitIds(text: string | null | undefined): string[] {
    return (text ?? '').split(',').map((id) => id.trim()).filter(Boolean)
}

/** The list with this id put in, or taken out when it was there. Never changes the list it was given. */
export function toggleId(ids: readonly string[] | null | undefined, id: string): string[] {
    const list = (ids ?? []).filter((item) => typeof item === 'string' && item.length > 0)
    if (!id) return list
    return list.includes(id) ? list.filter((item) => item !== id) : [...list, id]
}

/** The list with all of these ids in it (on) or none of them (off). Keeps the order it had; new ids go to the end. */
export function withIds(ids: readonly string[] | null | undefined, changed: readonly string[], on: boolean): string[] {
    const list = (ids ?? []).filter((item) => typeof item === 'string' && item.length > 0)
    const wanted = new Set(changed.filter(Boolean))
    if (!on) return list.filter((item) => !wanted.has(item))
    const have = new Set(list)
    return [...list, ...[...wanted].filter((item) => !have.has(item))]
}

/** The keys from one place of the shown list to another, both ends included (a Shift click). */
export function rangeBetween<T>(keys: readonly T[], from: number, to: number): T[] {
    if (!keys.length) return []
    const first = Math.max(0, Math.min(from, to))
    const last = Math.min(keys.length - 1, Math.max(from, to))
    return keys.slice(first, last + 1)
}

function namesLine(names: readonly string[]): string {
    const shown = names.slice(0, 5).map((name) => `"${name || '(이름 없음)'}"`).join(', ')
    return names.length > 5 ? `${shown} 외 ${names.length - 5}개` : shown
}

/** Asked before modules are deleted: how many, which, and what leans on them. */
export function deleteModulesQuestion(names: readonly string[], use: { on: number; tiedBots: number }): string {
    const lines = [`모듈 ${names.length}개를 지웁니다: ${namesLine(names)}`, '', '지우면 되돌릴 수 없습니다.']
    if (use.on) lines.push(`이 가운데 ${use.on}개는 지금 "전체"로 켜져 있습니다.`)
    if (use.tiedBots) lines.push(`이 모듈을 "이 봇"으로 묶어 둔 작품이 ${use.tiedBots}개 있습니다. 그 작품들에서는 이 모듈이 더는 작동하지 않습니다.`)
    lines.push('', '지울까요?')
    return lines.join('\n')
}

/** Asked before plugins are deleted. */
export function deletePluginsQuestion(names: readonly string[], on: number): string {
    const lines = [`플러그인 ${names.length}개를 지웁니다: ${namesLine(names)}`, '', '지우면 되돌릴 수 없습니다. 플러그인이 저장해 둔 자기 설정값은 앱에 남습니다.']
    if (on) lines.push(`이 가운데 ${on}개는 지금 켜져 있습니다. 지우면 바로 내려갑니다.`)
    lines.push('', '지울까요?')
    return lines.join('\n')
}

/** Every word of the search is somewhere in one of the texts (capital letters do not matter). An empty search matches. */
export function matchesQuery(texts: readonly (string | null | undefined)[], query: string): boolean {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return true
    const hay = texts.map((text) => (text ?? '').toLowerCase()).join('\n')
    return words.every((word) => hay.includes(word))
}

export interface BotToModuleCount {
    lore: number
    regex: number
    trigger: number
    assets: number
    hasDesc: boolean
    firstMessages: number
    hasGlobalNote: boolean
}

interface BotLike {
    globalLore?: unknown[] | null
    customscript?: unknown[] | null
    triggerscript?: unknown[] | null
    additionalAssets?: unknown[] | null
    desc?: string | null
    firstMessage?: string | null
    alternateGreetings?: (string | null)[] | null
    replaceGlobalNote?: string | null
}

/** What RisuBard's own converter takes from a bot into a module (shown before the module is made). */
export function countBotToModule(bot: BotLike): BotToModuleCount {
    const greetings = (bot.alternateGreetings ?? []).length
    return {
        lore: (bot.globalLore ?? []).length,
        regex: (bot.customscript ?? []).length,
        trigger: (bot.triggerscript ?? []).length,
        assets: (bot.additionalAssets ?? []).length,
        hasDesc: Boolean(bot.desc),
        firstMessages: bot.firstMessage || greetings > 0 ? (bot.firstMessage ? 1 : 0) + greetings : 0,
        hasGlobalNote: Boolean(bot.replaceGlobalNote),
    }
}

export function botToModuleQuestion(name: string, count: BotToModuleCount): string {
    const lines = [
        `"${name}"(으)로 모듈을 하나 새로 만듭니다. 이 작품은 그대로 둡니다.`,
        '',
        `옮겨지는 것: 로어북 ${count.lore}개, 정규식 ${count.regex}개, 트리거 ${count.trigger}개, 추가 그림 ${count.assets}개, 그리고 제작자 노트·배경·토글·표지.`,
    ]
    if (count.hasDesc) lines.push('설명은 "항상 켜지는 로어북 항목"으로 들어갑니다. 이 모듈을 켠 봇에서는 이 설명이 늘 모델에게 갑니다.')
    if (count.firstMessages) lines.push(`첫 메시지 ${count.firstMessages}개는 표시가 붙은 로어북 항목 하나로 들어갑니다.`)
    if (count.hasGlobalNote) lines.push('글로벌 노트 바꿈도 항상 켜지는 로어북 항목으로 들어갑니다.')
    lines.push('옮겨지지 않는 것: 성격·시나리오·예시 대화 같은 나머지 칸, 대화 기록, 태그·폴더·만든 사람.')
    lines.push('', '새 모듈은 꺼진 채로 들어갑니다. 만들까요?')
    return lines.join('\n')
}

export interface ModuleToBotCount {
    lore: number
    regex: number
    trigger: number
    assets: number
    hasDesc: boolean
    hasFirstMessage: boolean
}

interface ModuleLike {
    lorebook?: { content?: string }[] | null
    regex?: unknown[] | null
    trigger?: unknown[] | null
    assets?: unknown[] | null
}

/** What RisuBard's own converter makes of a module (the marked entries go back to their own boxes). */
export function countModuleToBot(module: ModuleLike): ModuleToBotCount {
    const lore = module.lorebook ?? []
    const starts = (mark: string) => lore.some((entry) => (entry?.content ?? '').startsWith(mark))
    const hasDesc = starts('@@indicator character_desc')
    const hasFirstMessage = starts('@@indicator character_first_message')
    const hasNote = lore.some((entry) => /^@@indicator (?:replace_global_note|phi)(?:\s|$)/.test(entry?.content ?? ''))
    return {
        lore: lore.length - (hasDesc ? 1 : 0) - (hasFirstMessage ? 1 : 0) - (hasNote ? lore.filter((entry) => /^@@indicator (?:replace_global_note|phi)(?:\s|$)/.test(entry?.content ?? '')).length : 0),
        regex: (module.regex ?? []).length,
        trigger: (module.trigger ?? []).length,
        assets: (module.assets ?? []).length,
        hasDesc,
        hasFirstMessage,
    }
}

export function moduleToBotQuestion(name: string, count: ModuleToBotCount): string {
    return [
        `"${name}" 모듈로 작품을 하나 새로 만듭니다. 모듈은 그대로 둡니다.`,
        '',
        `옮겨지는 것: 로어북 ${count.lore}개, 정규식 ${count.regex}개, 트리거 ${count.trigger}개, 그림 ${count.assets}개, 그리고 설명글(제작자 노트로)·배경·토글·아이콘(표지로).`,
        count.hasDesc ? '설명: 모듈에 표시된 항목이 있어 설명 칸으로 돌아갑니다.' : '설명: 모듈에 표시된 항목이 없어 비워 둡니다.',
        count.hasFirstMessage ? '첫 메시지: 모듈에 표시된 항목이 있어 첫 메시지로 돌아갑니다.' : '첫 메시지: 모듈에 표시된 항목이 없어 비워 둡니다.',
        '',
        '만들까요?',
    ].join('\n')
}

// ---- 플러그인 줄에 적는 것 ----

/** "API V3.0" for the plugin's API version; nothing when the plugin does not say. */
export function apiLabel(version: unknown): string {
    if (version === '3.0' || version === '2.1') return `API V${version}`
    if (version === 2 || version === 1) return `API V${version}`
    return ''
}

/** When this browser first saw a plugin in the version it has now. `at` is null when it was already there before we looked. */
export interface SeenEntry {
    v: string
    at: number | null
}

/**
 * Keeps the dates up to date. The app keeps no date for a plugin, so only what was seen here is known:
 * a plugin whose version changed gets today, a plugin that is new since the last look gets today,
 * and on the very first look every plugin gets no date (nothing is made up).
 */
export function reconcileSeen(
    prev: Readonly<Record<string, SeenEntry>> | null | undefined,
    plugins: readonly { name: string; versionOfPlugin?: string }[],
    now: number,
): Record<string, SeenEntry> {
    const first = prev === null || prev === undefined
    const next: Record<string, SeenEntry> = {}
    for (const plugin of plugins) {
        if (!plugin?.name) continue
        const version = plugin.versionOfPlugin ?? ''
        const before = prev?.[plugin.name]
        if (before && typeof before === 'object' && before.v === version) next[plugin.name] = { v: version, at: typeof before.at === 'number' ? before.at : null }
        else next[plugin.name] = { v: version, at: first ? null : now }
    }
    return next
}

/** "26. 12. 9." in the device's own time. */
export function shortDate(at: number): string {
    const date = new Date(at)
    return `${String(date.getFullYear()).slice(2)}. ${date.getMonth() + 1}. ${date.getDate()}.`
}

/** How many buttons a plugin put where (known only while the plugin is running). */
export interface PluginPlaces {
    /** The classic home's side menu and the settings menu: used on the site, not inside a chat. */
    home: number
    /** The chat's own menu and the buttons floating over a chat. */
    chat: number
}

export type PluginUse = 'home' | 'chat' | 'both' | 'none' | 'unknown'

export function pluginUse(places: PluginPlaces | null | undefined): PluginUse {
    if (!places) return 'unknown'
    if (places.home > 0 && places.chat > 0) return 'both'
    if (places.home > 0) return 'home'
    if (places.chat > 0) return 'chat'
    return 'none'
}

export const PLUGIN_USE_LABELS: Record<PluginUse, string> = {
    home: '홈에서 씀',
    chat: '채팅에서 씀',
    both: '홈 · 채팅',
    none: '버튼 없음',
    unknown: '꺼져 있어 모름',
}

/** Does a plugin with this use belong under the chosen filter? ('' = all) */
export function matchesUse(use: PluginUse, filter: '' | 'home' | 'chat' | 'other'): boolean {
    if (!filter) return true
    if (filter === 'home') return use === 'home' || use === 'both'
    if (filter === 'chat') return use === 'chat' || use === 'both'
    return use === 'none' || use === 'unknown'
}

// ---- 플러그인 보관함 ----

/** Is what the archive holds exactly what was sent? (compared as the text both are written as) */
export function sameRecord(a: unknown, b: unknown): boolean {
    if (a === undefined || b === undefined || a === null || b === null) return false
    try { return JSON.stringify(inKeyOrder(a)) === JSON.stringify(inKeyOrder(b)) } catch { return false }
}
// The same record can come back with its fields in another order (the server keeps modules and plugins in its own
// layout and puts them together again): the order of the fields of an object says nothing, the order of a list does.
function inKeyOrder(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(inKeyOrder)
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {}
        for (const key of Object.keys(value as object).sort()) out[key] = inKeyOrder((value as Record<string, unknown>)[key])
        return out
    }
    return value
}

/** Asked before plugins go to the archive. */
export function archivePluginsQuestion(names: readonly string[], on: number, stored?: { count: number; bytes: number }): string {
    const lines = [
        `플러그인 ${names.length}개를 보관함으로 옮깁니다: ${namesLine(names)}`,
        '',
        '앱에서는 빠집니다. 코드와 설정값, 켜짐 여부는 그대로 NAS의 보관함에 남고, 이 창의 "보관함"에서 다시 불러올 수 있습니다.',
    ]
    if (stored && stored.count > 0) lines.push(`이 플러그인들이 앱에 저장해 둔 자료 ${stored.count}개(${sizeText(stored.bytes)})도 같이 보관함으로 옮깁니다. 불러오면 같이 돌아옵니다. 주인이 기록되지 않은 자료는 옮기지 않고 앱에 그대로 둡니다.`)
    if (on) lines.push(`이 가운데 ${on}개는 지금 켜져 있습니다. 옮기면 바로 내려갑니다(불러오면 켜진 채로 돌아옵니다).`)
    lines.push('', '옮길까요?')
    return lines.join('\n')
}

/** "12KB", "1.4MB". */
export function sizeText(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) return ''
    if (bytes < 1024) return `${bytes}B`
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`
    return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

// ---- 목록의 순서 ----

/** '' = the app's own order, 'name' = by name, 'new' = the one put in last first, 'size' = the biggest first. */
export type AddonOrder = '' | 'name' | 'new' | 'size'

/**
 * The rows in the chosen order; the list given is left as it is.
 * "new": the app keeps no date for a module or a plugin, but it puts each new one at the end of its list,
 * so the list backwards is "the newest first".
 */
export function orderRows<T>(rows: readonly T[], order: AddonOrder, nameOf: (row: T) => string, sizeOf: (row: T) => number, backwards = false): T[] {
    const inOrder = orderedRows(rows, order, nameOf, sizeOf)
    // `backwards` turns the chosen order round (Z→A, the oldest first, the smallest first). The app's own order has no "other way": it stays.
    return backwards && order !== '' ? inOrder.reverse() : inOrder
}
function orderedRows<T>(rows: readonly T[], order: AddonOrder, nameOf: (row: T) => string, sizeOf: (row: T) => number): T[] {
    if (order === 'name') return [...rows].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'ko', { numeric: true, sensitivity: 'base' }))
    if (order === 'new') return [...rows].reverse()
    if (order === 'size') {
        return rows.map((row, at) => ({ row, at, size: sizeOf(row) })).sort((a, b) => b.size - a.size || a.at - b.at).map((item) => item.row)
    }
    return [...rows]
}

/** What the order chooser calls each order, the usual way and turned round. */
export function orderLabel(order: AddonOrder, backwards: boolean): string {
    if (order === 'name') return backwards ? '이름 거꾸로' : '이름'
    if (order === 'new') return backwards ? '오래된 추가' : '최근 추가'
    if (order === 'size') return backwards ? '용량 작은 것' : '용량 큰 것'
    return '정렬: 기본'
}

// ---- 모듈 보관: 속은 보관함에 맡기고, 앱에는 껍데기를 남긴다 ----
// 껍데기 = 그 모듈이 누구인지(고유 번호, 이름, 네임스페이스: 작품과 채팅이 이것으로 묶는다)와 그 모듈의 그림 이름표.
// 그림 이름표가 앱에 남아 있으므로 앱과 서버의 어떤 정리도 그 그림을 "안 쓰는 파일"로 세지 않는다.
// 속(로어북, 정규식, 트리거, 그 밖의 전부)은 보관함의 기록에 그대로 있고, 불러오면 그 기록이 껍데기 자리에 그대로 들어간다.

/** What the shell says in the module's description (shown in the app's own module list; never sent to a model). */
export const KEPT_NOTICE = '[방주 보관 중] 이 모듈의 내용(로어북·정규식·트리거)은 방주 보관함에 맡겨져 있어 지금은 작동하지 않습니다. 간편 모드 → 옆 창 → 모듈 → 보관함에서 불러오면 그대로 돌아옵니다. 불러오기 전에는 이 모듈을 고치거나 지우지 마세요.'

type Plain = Record<string, unknown>
/** The fields of a module that stay in the app while its inside is kept. */
const SHELL_KEEPS = ['namespace', 'assets', 'icon', 'hideIcon'] as const
const SHELL_OWN = new Set<string>(['name', 'description', 'id', 'bangjuKept', ...SHELL_KEEPS])

function plainCopy<T>(value: T): T {
    return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T
}

/**
 * The shell left in the app for a module whose record went to the archive.
 * `extraRefs`: picture files the record names only inside its text (not in its list of pictures); they are written
 * into the mark so that they keep counting as used, exactly as they did while the text was in the app.
 */
export function shellOf(record: Plain, now: number, extraRefs: readonly string[] = []): Plain {
    const shell: Plain = { name: record.name, description: KEPT_NOTICE, id: record.id }
    for (const key of SHELL_KEEPS) if (record[key] !== undefined) shell[key] = plainCopy(record[key])
    shell.bangjuKept = { at: now, refs: [...extraRefs] }
    return shell
}

/** A module whose inside is in the archive. */
export function isKeptShell(module: unknown): boolean {
    const mark = (module as Plain | null | undefined)?.bangjuKept
    return Boolean(mark) && typeof mark === 'object'
}

function isEmptyValue(value: unknown): boolean {
    if (value === undefined || value === null || value === false || value === '') return true
    if (Array.isArray(value)) return value.length === 0
    return false
}

/** Something was put into the shell since (lore, scripts, …): bringing the kept record back would write over it. */
export function shellChanged(module: Plain): boolean {
    return Object.keys(module).some((key) => !SHELL_OWN.has(key) && !isEmptyValue(module[key]))
}

/**
 * Where a kept module stands in the app:
 *   shell   = the shell is there, untouched (the usual case)
 *   changed = the shell is there but something was put into it since
 *   whole   = the app holds a full module of that id (not a shell)
 *   gone    = the app has no module of that id any more
 */
export type KeptModuleState = 'shell' | 'changed' | 'whole' | 'gone'
export function keptModuleState(inApp: Plain | undefined | null): KeptModuleState {
    if (!inApp) return 'gone'
    if (!isKeptShell(inApp)) return 'whole'
    return shellChanged(inApp) ? 'changed' : 'shell'
}

/** Asked before modules go to the archive. */
export function archiveModulesQuestion(names: readonly string[], use: { on: number; tiedBots: number }): string {
    const lines = [
        `모듈 ${names.length}개를 보관함으로 옮깁니다: ${namesLine(names)}`,
        '',
        '내용(로어북, 정규식, 트리거)은 NAS의 보관함에 맡기고, 앱에는 이름과 그림 목록만 든 빈 모듈을 남깁니다. 그림 파일은 그 자리에 그대로 있고, 빈 모듈이 있는 동안 지워지지 않습니다.',
        '켜 둔 것, 작품이나 채팅에 묶어 둔 것, 폴더는 그대로 남습니다. 다만 불러올 때까지는 작동하지 않습니다.',
    ]
    if (use.on) lines.push(`이 가운데 ${use.on}개는 지금 "전체"로 켜져 있습니다.`)
    if (use.tiedBots) lines.push(`이 모듈을 "이 봇"으로 묶어 둔 작품이 ${use.tiedBots}개 있습니다. 그 작품들에서는 불러올 때까지 이 모듈 없이 대화하게 됩니다.`)
    lines.push('', '옮길까요?')
    return lines.join('\n')
}

/** Asked when the kept record would not simply go back into an untouched shell. */
export function restoreModuleQuestion(name: string, state: KeptModuleState): string {
    const shown = name || '(이름 없음)'
    if (state === 'gone') return `앱에 "${shown}"의 빈 모듈이 없습니다(지워졌습니다).\n\n불러오면 모듈 목록 맨 뒤에 새로 들어갑니다. 켜 둔 것과 묶어 둔 것은 앱에서 지워졌을 수 있고, 그 사이에 파일 정리를 했다면 그림이 없을 수 있습니다.\n\n그래도 불러올까요?`
    return `앱에 있는 "${shown}"이(가) 보관한 뒤에 바뀌었습니다(내용이 들어 있습니다).\n\n불러오면 앱에 있는 것을 보관함의 내용으로 덮어씁니다. 앱에 있는 내용은 남지 않습니다.\n\n덮어쓸까요?`
}

/** Asked before a kept module is thrown away. */
export function purgeModuleQuestion(name: string, state: KeptModuleState, use: { on: number; tiedBots: number }): string {
    const shown = name || '(이름 없음)'
    const lines = [`보관함의 모듈 "${shown}"을(를) 영구히 지웁니다.`, '', '되돌릴 수 없습니다. 보관함의 내용이 지워집니다.']
    if (state === 'shell') lines.push('앱에 남아 있는 빈 모듈도 같이 지웁니다(앱의 지우기와 같습니다).')
    else if (state === 'changed' || state === 'whole') lines.push('앱에 있는 모듈은 보관한 뒤에 바뀌었으므로 그대로 둡니다.')
    if (state === 'shell' && use.on) lines.push('이 모듈은 지금 "전체"로 켜져 있습니다.')
    if (state === 'shell' && use.tiedBots) lines.push(`이 모듈을 묶어 둔 작품이 ${use.tiedBots}개 있습니다.`)
    lines.push('', '지울까요?')
    return lines.join('\n')
}

/** The ids a bot is tied to that no module answers to any more (the app ties by a module's id or its namespace). */
export function goneTies(tied: readonly string[] | undefined, modules: readonly { id: string; namespace?: string }[] | undefined): string[] {
    const known = new Set<string>()
    for (const module of modules ?? []) {
        if (module?.id) known.add(module.id)
        if (module?.namespace) known.add(module.namespace)
    }
    return (tied ?? []).filter((id) => !known.has(id))
}

/** The picture files of a module, by file name (its list of pictures and its icon), each once. */
export function pictureNamesOf(module: { assets?: unknown; icon?: unknown } | null | undefined): string[] {
    const names = new Set<string>()
    const add = (value: unknown) => {
        if (typeof value !== 'string' || !value) return
        const name = value.replace(/\\/g, '/').split('/').pop() ?? ''
        if (name) names.add(name)
    }
    for (const asset of Array.isArray(module?.assets) ? module.assets : []) add(Array.isArray(asset) ? asset[1] : undefined)
    add(module?.icon)
    return [...names]
}

/** How many of a module's picture files are known and how much room they take. */
export function picturesOf(module: { assets?: unknown; icon?: unknown } | null | undefined, sizes: Readonly<Record<string, number>>): { count: number; bytes: number } {
    let bytes = 0
    const names = pictureNamesOf(module)
    for (const name of names) bytes += sizes[name] ?? 0
    return { count: names.length, bytes }
}

/** Asked before a plugin is put back to the version kept before its last update. */
export function rollbackPluginQuestion(name: string, now: string, before: string): string {
    return `"${name}"을(를) 업데이트하기 전의 버전으로 되돌립니다: ${now ? `v${now}` : '지금 버전'} → ${before ? `v${before}` : '이전 버전'}\n\n코드와 설정값이 그때 그대로 돌아옵니다. 지금 버전은 남지 않습니다(다시 받으려면 업데이트를 누르면 됩니다).\n\n되돌릴까요?`
}

// ---- 한꺼번에 많이 다룰 때 ----

/** A long list in pieces of at most `size` (the server takes only so many names in one question). */
export function inChunks<T>(list: readonly T[], size: number): T[][] {
    const step = Math.max(1, Math.floor(size))
    const out: T[][] = []
    for (let at = 0; at < list.length; at += step) out.push(list.slice(at, at + step))
    return out
}

/**
 * How far a long move is: "12 / 150 · 1초에 3.2개 · 약 43초 남음".
 * The speed and the time left are named only once something was handled (nothing is guessed before that).
 */
export function progressText(handled: number, total: number, elapsedMs: number): string {
    const head = `${handled} / ${total}`
    if (handled <= 0 || elapsedMs <= 0) return head
    const perSecond = handled / (elapsedMs / 1000)
    const speed = perSecond >= 1
        ? `1초에 ${perSecond >= 10 ? Math.round(perSecond) : Math.round(perSecond * 10) / 10}개`
        : `1개에 ${Math.round((1 / perSecond) * 10) / 10}초`
    const left = total - handled
    if (left <= 0) return `${head} · ${speed}`
    const seconds = Math.ceil(left / perSecond)
    const remaining = seconds >= 90 ? `약 ${Math.round(seconds / 60)}분 남음` : `약 ${seconds}초 남음`
    return `${head} · ${speed} · ${remaining}`
}

// ---- 플러그인이 저장해 둔 자료 (pluginCustomStorage) ----
// 플러그인들은 자기 설정과 자료를 앱의 한 곳(열쇠 → 값)에 같이 넣어 둔다. 누가 넣었는지는 새 방식(V3)으로 쓴 것에만 기록된다(pluginStorageMeta).
// 방주는 주인이 기록된 것만 그 플러그인의 것으로 본다. 기록이 없는 것은 누구 것인지 알 수 없으므로 건드리지 않는다.

export type StoredOwners = Record<string, { plugin: string; updatedAt: number }>
export interface StoredOfPlugin {
    stored: Record<string, unknown>
    owners: StoredOwners
    count: number
}

const asMap = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {})
const sameValue = (a: unknown, b: unknown): boolean => {
    try { return JSON.stringify(inKeyOrder(a)) === JSON.stringify(inKeyOrder(b)) } catch { return false }
}

/** What one plugin stored: the keys recorded as written by it that are in the store now. */
export function storedOf(storage: unknown, meta: unknown, plugin: string): StoredOfPlugin {
    const store = asMap(storage)
    const owners: StoredOwners = {}
    const stored: Record<string, unknown> = {}
    if (!plugin) return { stored, owners, count: 0 }
    for (const [key, record] of Object.entries(asMap(meta))) {
        const owner = record as { plugin?: unknown; updatedAt?: unknown } | null
        if (!owner || owner.plugin !== plugin || !Object.prototype.hasOwnProperty.call(store, key)) continue
        stored[key] = store[key]
        owners[key] = { plugin, updatedAt: Number(owner.updatedAt) || 0 }
    }
    return { stored, owners, count: Object.keys(stored).length }
}

/** The store and its owner records without the given keys. New objects: what was given is not changed. */
export function withoutStored(storage: unknown, meta: unknown, keys: readonly string[]): { storage: Record<string, unknown>; meta: Record<string, unknown> } {
    const gone = new Set(keys)
    const keep = (value: unknown) => Object.fromEntries(Object.entries(asMap(value)).filter(([key]) => !gone.has(key)))
    return { storage: keep(storage), meta: keep(meta) }
}

/** How kept stored data stands against the store now: not there, there with the same value, there with another value. */
export function storedAgainst(storage: unknown, kept: unknown): { missing: string[]; same: string[]; differ: string[] } {
    const store = asMap(storage)
    const out = { missing: [] as string[], same: [] as string[], differ: [] as string[] }
    for (const [key, value] of Object.entries(asMap(kept))) {
        if (!Object.prototype.hasOwnProperty.call(store, key)) out.missing.push(key)
        else if (sameValue(store[key], value)) out.same.push(key)
        else out.differ.push(key)
    }
    return out
}

/**
 * The store with kept data put back. A key that is not in the store is put in. A key that is there with another value:
 * 'kept' writes the kept value over it, 'current' leaves what the app holds. New objects: what was given is not changed.
 */
export function withStored(storage: unknown, meta: unknown, kept: { stored?: unknown; owners?: unknown }, choice: 'kept' | 'current'): { storage: Record<string, unknown>; meta: Record<string, unknown>; put: number; left: number } {
    const nextStorage = { ...asMap(storage) }
    const nextMeta = { ...asMap(meta) }
    const owners = asMap(kept.owners)
    const against = storedAgainst(storage, kept.stored)
    const writing = choice === 'kept' ? [...against.missing, ...against.differ] : against.missing
    const stored = asMap(kept.stored)
    for (const key of writing) {
        nextStorage[key] = stored[key]
        if (owners[key]) nextMeta[key] = owners[key]
    }
    return { storage: nextStorage, meta: nextMeta, put: writing.length, left: choice === 'kept' ? 0 : against.differ.length }
}

/** The choices when a kept plugin's stored data meets other values in the app (the last one is "do not restore"). */
export const STORED_CHOICES = ['보관해 둔 값으로 바꾸고 불러오기', '앱에 지금 있는 값을 두고 불러오기', '불러오지 않기'] as const

/** Shown above those choices. */
export function restoreStoredQuestion(name: string, total: number, differ: number): string {
    return `"${name}"와(과) 같이 보관해 둔 저장 자료 ${total}개 가운데 ${differ}개는, 앱에 지금 다른 값이 들어 있습니다(보관한 뒤에 다시 쓰인 값입니다). 어느 쪽을 남길까요? 고르지 않은 쪽의 ${differ}개 값은 사라집니다.`
}

/** One line for a kept plugin's row: what went to the archive with it. */
export function keptStoredLine(count: number, bytes: number): string {
    return count > 0 ? `저장 자료 ${count}개 · ${sizeText(bytes)}도 같이 보관됨` : ''
}
