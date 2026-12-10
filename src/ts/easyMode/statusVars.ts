// 방주: 상태창 패널에 쓸 값(채팅 변수)이 있는 작품 찾기. 읽기만 한다 — 봇도 채팅도 바꾸지 않고, 밖으로 나가는 것도 없다.
//   상태창 패널은 채팅의 변수 값을 보여 준다. 그래서 만들기 전에, 쓰는 작품 가운데 변수를 쓰는 작품이 얼마나 되는지부터 센다.
//   · 값이 들어 있는 작품: 채팅 가운데 변수 값이 실제로 들어 있는 것이 있다(지금 바로 보여 줄 값이 있다).
//   · 변수를 적는 작품: 값은 아직 없지만, 봇 안에 변수를 적는 장치(기본 변수, {{setvar}}, 트리거, Lua)가 있다.
//   · 그 밖: 변수를 쓰지 않는다. 그 가운데 메시지를 HTML로 꾸미는 정규식이 있는 작품을 따로 센다(상태창을 메시지 글 안에 그리는 봇일 수 있다 — 어림이다).
// 변수 이름은 봇에 글자 그대로 적힌 것만 찾는다. Lua가 이름을 이어 붙여 만드는 변수는 이름을 알 수 없어 "Lua가 적는다"로만 센다.
// 채팅에 든 값은 서버에 묻는다(GET /api/bangju/chat-vars — 이름과 개수만 온다). 앱은 채팅 내용을 그 채팅을 열 때만 받아서,
// 열어 보지 않은 채팅에 값이 들었는지는 앱만으로는 알 수 없다. 앱이 이미 들고 있는 채팅(지금 열려 있는 것)의 값은 거기에 더한다.
// 방주가 스스로 적는 값(프리셋 노트 스위치, 이름이 bangju_ 로 시작)은 봇의 변수가 아니므로 세지 않는다.

/** Chat variables are kept under this prefix in a chat's scriptstate. */
const STATE_PREFIX = '$'
/** Values 방주 itself keeps in a chat (the preset-note switches). Not a bot's variables. */
const OWN_PREFIX = 'bangju_'
export const isBotVariable = (name: string): boolean => !!name && !name.startsWith(OWN_PREFIX)

export interface VarScan {
    writes: Set<string>
    reads: Set<string>
    /** Lua writes a chat variable (the name may be built at run time). */
    luaWrites: boolean
    /** Display regex scripts whose output draws HTML. */
    htmlRegex: number
}

export function emptyScan(): VarScan {
    return { writes: new Set(), reads: new Set(), luaWrites: false, htmlRegex: 0 }
}

// {{setvar::name::value}} and its kin. The app reads a function name without case, spaces, "_" and "-".
const CBS_CALL = /\{\{([A-Za-z][A-Za-z \t_-]{2,19})::((?:(?!::|\{\{|\}\}|[\r\n]).)+)(::|\}\})/g
const CBS_WRITERS = new Set(['setvar', 'addvar', 'setdefaultvar'])

/** Variable names written and read by the {{...}} script of a text. */
export function scanText(text: unknown, into: VarScan): void {
    if (typeof text !== 'string' || text.length < 10 || !text.includes('{{')) return
    CBS_CALL.lastIndex = 0
    for (let match = CBS_CALL.exec(text); match; match = CBS_CALL.exec(text)) {
        const fn = match[1].toLowerCase().replace(/[\s_-]/g, '')
        if (CBS_WRITERS.has(fn) && match[3] === '::') into.writes.add(match[2])
        else if (fn === 'getvar' && match[3] === '}}') into.reads.add(match[2])
        // an argument may hold another call: go on from just after this call's name
        CBS_CALL.lastIndex = match.index + 2 + match[1].length
    }
}

const LUA_WRITE = /\b(setChatVar|setChatVarChanged|setState|setStateChanged)\s*\(/
const LUA_CALL = /\b(setChatVar|setChatVarChanged|getChatVar|setState|setStateChanged|getState)\s*\(\s*[^,()]*,\s*(["'])((?:(?!\2)[^\\\r\n])+)\2\s*[,)]/g

/** Variable names a Lua code writes and reads with a literal name. setState keeps its value under "__name". */
export function scanLua(code: unknown, into: VarScan): void {
    if (typeof code !== 'string' || !code) return
    if (LUA_WRITE.test(code)) into.luaWrites = true
    LUA_CALL.lastIndex = 0
    for (let match = LUA_CALL.exec(code); match; match = LUA_CALL.exec(code)) {
        const name = (match[1].includes('State') ? '__' : '') + match[3]
        if (match[1].startsWith('set')) into.writes.add(name)
        else into.reads.add(name)
    }
}

interface TriggerLike {
    conditions?: unknown
    effect?: unknown
}

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const asRecord = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' ? value as Record<string, unknown> : null)

export function scanTriggers(triggers: unknown, into: VarScan): void {
    for (const raw of asList(triggers)) {
        const trigger = asRecord(raw) as TriggerLike | null
        if (!trigger) continue
        for (const rawCondition of asList(trigger.conditions)) {
            const condition = asRecord(rawCondition)
            if (condition && condition.type === 'var' && typeof condition.var === 'string' && condition.var) into.reads.add(condition.var)
        }
        for (const rawEffect of asList(trigger.effect)) {
            const effect = asRecord(rawEffect)
            if (!effect) continue
            const type = effect.type
            if (type === 'triggerlua' || type === 'triggercode') { scanLua(effect.code, into); continue }
            if ((type === 'setvar' || type === 'v2SetVar') && typeof effect.var === 'string' && effect.var) into.writes.add(effect.var)
            // block-style effects put their result in a variable
            if (typeof effect.outputVar === 'string' && effect.outputVar) into.writes.add(effect.outputVar)
            for (const value of Object.values(effect)) scanText(value, into)
        }
    }
}

const HTML_TAG = /<[a-z][a-z0-9]*(\s[^<>]*)?>/i

export function scanRegexScripts(scripts: unknown, into: VarScan): void {
    for (const raw of asList(scripts)) {
        const script = asRecord(raw)
        if (!script) continue
        scanText(script.in, into)
        scanText(script.out, into)
        if (script.type === 'editdisplay' && typeof script.out === 'string' && HTML_TAG.test(script.out)) into.htmlRegex++
    }
}

export function scanLorebook(book: unknown, into: VarScan): void {
    for (const raw of asList(book)) {
        const entry = asRecord(raw)
        if (entry) scanText(entry.content, into)
    }
}

/** Names declared as "name=value" lines (the bot's default variables). */
export function defaultNames(text: unknown): string[] {
    if (typeof text !== 'string' || !text) return []
    const names: string[] = []
    for (const line of text.split('\n')) {
        const at = line.indexOf('=')
        const name = at > 0 ? line.slice(0, at) : ''
        if (name && !names.includes(name)) names.push(name)
    }
    return names
}

export interface VarChatLike {
    scriptstate?: Record<string, unknown> | null
}

export interface VarCharacterLike {
    chaId?: string
    name?: string
    type?: string
    trashTime?: number
    chats?: readonly (VarChatLike | null | undefined)[] | null
    defaultVariables?: string
    [key: string]: unknown
}

export type VarKind = 'live' | 'writes' | 'none'

export interface WorkVars {
    chaId: string
    name: string
    kind: VarKind
    /** Names holding a value in at least one chat. */
    live: string[]
    /** Chats holding at least one value, and all chats. */
    liveChats: number
    chats: number
    /** Names the bot itself declares or writes. */
    writes: string[]
    luaWrites: boolean
    /** Names the bot reads but nothing in it writes. */
    readsOnly: string[]
    htmlRegex: number
}

// Texts of a bot where {{...}} script runs.
const TEXT_FIELDS = ['desc', 'firstMessage', 'systemPrompt', 'postHistoryInstructions', 'personality', 'scenario', 'exampleMessage', 'replaceGlobalNote', 'additionalText', 'backgroundHTML', 'virtualscript']

export function liveNames(chats: VarCharacterLike['chats']): LiveVars {
    const names = new Set<string>()
    let liveChats = 0
    let count = 0
    for (const chat of chats ?? []) {
        if (!chat) continue
        count++
        const state = chat.scriptstate
        if (!state || typeof state !== 'object') continue
        let any = false
        for (const key of Object.keys(state)) {
            if (!key.startsWith(STATE_PREFIX) || key.length === STATE_PREFIX.length) continue
            const value = state[key]
            if (value === undefined || value === null) continue
            const name = key.slice(STATE_PREFIX.length)
            if (!isBotVariable(name)) continue
            names.add(name)
            any = true
        }
        if (any) liveChats++
    }
    return { names: [...names], liveChats, chats: count }
}

export interface LiveVars {
    names: string[]
    liveChats: number
    chats: number
}

export interface ChatVarsAnswer {
    byId: Map<string, LiveVars>
    /** Chats in the list whose stored file could not be read (not counted). */
    unread: number
}

/** The server's answer to "which chats hold values", checked. null when it is not such an answer. */
export function readChatVarsAnswer(raw: unknown): ChatVarsAnswer | null {
    const answer = asRecord(raw)
    const characters = asRecord(answer?.characters)
    if (!answer || !characters) return null
    const byId = new Map<string, LiveVars>()
    for (const [id, value] of Object.entries(characters)) {
        const entry = asRecord(value)
        if (!id || !entry) continue
        const all = asList(entry.names).filter((name): name is string => typeof name === 'string' && !!name)
        const names = [...new Set(all.filter(isBotVariable))]
        const count = (field: unknown) => (typeof field === 'number' && Number.isFinite(field) && field > 0 ? Math.floor(field) : 0)
        // a chat that holds only 방주's own values is not a chat with the bot's values
        byId.set(id, { names, liveChats: names.length ? Math.max(1, Math.min(count(entry.liveChats), count(entry.chats) || count(entry.liveChats))) : 0, chats: count(entry.chats) })
    }
    return { byId, unread: typeof answer.unread === 'number' && answer.unread > 0 ? Math.floor(answer.unread) : 0 }
}

/** What the server read from the stored chats, with what the app holds of the chats it has open added. */
export function mergeLive(served: LiveVars | undefined, held: LiveVars): LiveVars {
    if (!served) return held
    const names = [...new Set([...served.names, ...held.names])]
    return { names, liveChats: Math.max(served.liveChats, held.liveChats), chats: Math.max(served.chats, held.chats) }
}

/** What one bot in use has to show in a status panel. `served`: what the server read from its stored chats. */
export function scanWork(character: VarCharacterLike, served?: LiveVars): WorkVars {
    const scan = emptyScan()
    for (const field of TEXT_FIELDS) scanText(character[field], scan)
    for (const greeting of asList(character.alternateGreetings)) scanText(greeting, scan)
    scanLorebook(character.globalLore, scan)
    scanRegexScripts(character.customscript, scan)
    scanTriggers(character.triggerscript, scan)
    for (const name of defaultNames(character.defaultVariables)) scan.writes.add(name)
    const live = mergeLive(served, liveNames(character.chats))
    const writes = [...scan.writes]
    return {
        chaId: character.chaId ?? '',
        name: (character.name ?? '').trim() || '(이름 없음)',
        kind: live.names.length ? 'live' : writes.length || scan.luaWrites ? 'writes' : 'none',
        live: live.names,
        liveChats: live.liveChats,
        chats: live.chats,
        writes,
        luaWrites: scan.luaWrites,
        readsOnly: [...scan.reads].filter((name) => !scan.writes.has(name)),
        htmlRegex: scan.htmlRegex,
    }
}

export interface VarModuleLike {
    id?: string
    name?: string
    lorebook?: unknown
    regex?: unknown
    trigger?: unknown
    backgroundEmbedding?: unknown
}

export interface ModuleVars {
    id: string
    name: string
    writes: string[]
    luaWrites: boolean
    /** Turned on for every chat. */
    on: boolean
}

/** A module that writes chat variables (it does so for every bot it is on for). null when it writes none. */
export function scanModule(module: VarModuleLike, enabled: readonly string[] = []): ModuleVars | null {
    const scan = emptyScan()
    scanLorebook(module.lorebook, scan)
    scanRegexScripts(module.regex, scan)
    scanTriggers(module.trigger, scan)
    scanText(module.backgroundEmbedding, scan)
    if (!scan.writes.size && !scan.luaWrites) return null
    return { id: module.id ?? '', name: (module.name ?? '').trim() || '(이름 없음)', writes: [...scan.writes], luaWrites: scan.luaWrites, on: !!module.id && enabled.includes(module.id) }
}

export function isCounted(character: VarCharacterLike | null | undefined): character is VarCharacterLike {
    return !!character && character.type !== 'group' && !character.trashTime
}

export interface VarTotals {
    works: number
    live: number
    writes: number
    none: number
    /** Among "none": bots with a display regex that draws HTML. */
    noneWithHtml: number
}

export function totalsOf(found: readonly WorkVars[]): VarTotals {
    const totals: VarTotals = { works: found.length, live: 0, writes: 0, none: 0, noneWithHtml: 0 }
    for (const work of found) {
        totals[work.kind]++
        if (work.kind === 'none' && work.htmlRegex) totals.noneWithHtml++
    }
    return totals
}

/** The bots with something to show first: most values first, then by name. */
export function orderFound(found: readonly WorkVars[]): WorkVars[] {
    const rank: Record<VarKind, number> = { live: 0, writes: 1, none: 2 }
    return [...found].sort((a, b) => rank[a.kind] - rank[b.kind]
        || b.live.length - a.live.length
        || b.writes.length - a.writes.length
        || a.name.localeCompare(b.name, 'ko'))
}

export const NAMES_SHOWN = 8

/** "hp, mp, 호감도 외 4개" */
export function namesLine(names: readonly string[], shown = NAMES_SHOWN): string {
    if (!names.length) return ''
    const head = names.slice(0, shown).join(', ')
    return names.length > shown ? `${head} 외 ${names.length - shown}개` : head
}

export function workLine(work: WorkVars): string {
    if (work.kind === 'live') return `값이 든 변수 ${work.live.length}개 · 값이 든 채팅 ${work.liveChats}/${work.chats}개`
    if (work.kind === 'writes') {
        const parts: string[] = []
        if (work.writes.length) parts.push(`적는 변수 ${work.writes.length}개`)
        if (work.luaWrites) parts.push('Lua가 변수를 적음')
        return `${parts.join(' · ')} · 값이 든 채팅은 아직 없음`
    }
    return work.htmlRegex ? `변수 없음 · HTML로 꾸미는 정규식 ${work.htmlRegex}개` : '변수 없음'
}

export const COPY_NAMES = 40

export const unreadLine = (unread: number): string => `저장된 파일을 읽지 못한 채팅: ${unread}개 (세지 않았습니다)`

/** What "결과 복사" puts on the clipboard: counts, and names of bots, modules and variables. Never a value. */
export function summaryText(found: readonly WorkVars[], modules: readonly ModuleVars[], appDefaults: readonly string[], unread = 0): string {
    const totals = totalsOf(found)
    const lines = [
        '방주 · 변수를 쓰는 작품 세기',
        `쓰는 작품 ${totals.works}개`,
        `- 값이 들어 있는 작품: ${totals.live}개`,
        `- 값은 아직 없지만 변수를 적는 작품: ${totals.writes}개`,
        `- 변수를 쓰지 않는 작품: ${totals.none}개 (그 가운데 메시지를 HTML로 꾸미는 정규식이 있는 작품 ${totals.noneWithHtml}개)`,
        `변수를 적는 모듈: ${modules.length}개${modules.length ? ' — ' + modules.map((module) => `${module.name}${module.on ? '(켜짐)' : ''}`).join(', ') : ''}`,
        `앱 전체 기본 변수: ${appDefaults.length}개`,
    ]
    if (unread > 0) lines.push(unreadLine(unread))
    const ordered = orderFound(found)
    for (const [kind, title] of [['live', '값이 들어 있는 작품'], ['writes', '값은 아직 없지만 변수를 적는 작품']] as const) {
        const list = ordered.filter((work) => work.kind === kind)
        if (!list.length) continue
        lines.push('', `[${title}]`)
        list.forEach((work, at) => {
            const names = kind === 'live' ? work.live : work.writes
            lines.push(`${at + 1}. ${work.name} — ${workLine(work)}${names.length ? ': ' + namesLine(names, COPY_NAMES) : ''}`)
        })
    }
    return lines.join('\n')
}
