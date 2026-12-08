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
