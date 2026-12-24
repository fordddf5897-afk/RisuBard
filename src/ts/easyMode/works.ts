// Read-only views of RisuAI characters for the easy-mode home and work pages.
// Nothing here changes the character data model: optional easy-mode metadata
// lives in `character.extentions[EASY_META_KEY]`, which card export/import
// already carries as `data.extensions`, so cards stay RisuAI-compatible.
import { toChatPreviewText } from '../risubard/chatPreviewText'
import { makersOf, type Makers } from './makers'
import { isSiteBased } from './siteWork'
import { cleanCast, type CastPerson } from './botIntro'

export const EASY_META_KEY = 'risuEasy'

/** Optional per-character metadata written by easy mode. Every field may be absent. */
export interface EasyWorkMeta {
    /** One-line subtitle shown under the work title. */
    subtitle?: string
    /** Start-situation titles. Index 0 is the first message, index n is alternateGreetings[n - 1]. */
    startTitles?: string[]
    /** Start-situation descriptions, indexed like startTitles. */
    startDescriptions?: string[]
    /** 방주: the cast shown on the work's page (written by the sub model, put in only when the user says so). */
    cast?: CastPerson[]
}

/** The character fields easy mode reads. Kept structural so tests need no full character. */
export interface EasyCharacterLike {
    type?: string
    chaId: string
    name: string
    image?: string
    tags?: string[]
    creator?: string
    creatorNotes?: string
    firstMessage?: string
    alternateGreetings?: string[]
    firstMsgIndex?: number
    lastInteraction?: number
    creation_date?: number
    trashTime?: number
    nickname?: string
    chats?: Array<{ id?: string; name?: string; lastDate?: number; message?: unknown[]; fmIndex?: number; _placeholder?: boolean }>
    extentions?: Record<string, unknown>
}

export interface EasyWork {
    /** Index in DBState.db.characters at the time the list was built. */
    index: number
    chaId: string
    name: string
    subtitle: string
    tags: string[]
    image: string
    creator: string
    /** 방주: who made it, as the user wrote it down (community id, Realm id). '' where nothing is written. */
    makers: Makers
    lastInteraction: number
    createdAt: number
    chatCount: number
    /** 방주: made from chatbot-site prompts (K1). False means a plain RisuAI bot. */
    siteBased: boolean
    /** 방주: the translated name shown under the name (kept apart from the bot; see translatedNames.ts). Absent when there is none. */
    alias?: string
}

export type EasyWorkSort = 'recent' | 'new' | 'name' | 'realm' | 'community'

export interface StartSituation {
    /** Value for Chat.fmIndex: -1 is the first message, n is alternateGreetings[n]. */
    fmIndex: number
    title: string
    description: string
    isDefault: boolean
    hasCustomTitle: boolean
}

export function readEasyMeta(character: Pick<EasyCharacterLike, 'extentions'>): EasyWorkMeta {
    const raw = character.extentions?.[EASY_META_KEY]
    if (!raw || typeof raw !== 'object') return {}
    const value = raw as Record<string, unknown>
    const strings = (input: unknown) => Array.isArray(input) ? input.map((item) => typeof item === 'string' ? item : '') : undefined
    return {
        subtitle: typeof value.subtitle === 'string' ? value.subtitle : undefined,
        startTitles: strings(value.startTitles),
        startDescriptions: strings(value.startDescriptions),
        cast: Array.isArray(value.cast) && cleanCast(value.cast).length ? cleanCast(value.cast) : undefined,
    }
}

/** Returns a new extentions object with the patch merged into the easy-mode entry. */
export function withEasyMeta(
    extentions: Record<string, unknown> | undefined,
    patch: Partial<EasyWorkMeta>,
): Record<string, unknown> {
    const current = readEasyMeta({ extentions })
    const next: EasyWorkMeta = { ...current, ...patch }
    for (const key of Object.keys(next) as (keyof EasyWorkMeta)[]) {
        if (next[key] === undefined) delete next[key]
    }
    return { ...(extentions ?? {}), [EASY_META_KEY]: next }
}

/** First meaningful line of the creator notes, used when no subtitle was set. */
export function firstLine(text: string | undefined, maxLength = 48): string {
    if (!text) return ''
    const plain = toChatPreviewText(text, { user: '', char: '' })
    const line = plain.split('\n').map((item) => item.trim()).find((item) => item.length > 0) ?? ''
    return line.length > maxLength ? `${line.slice(0, maxLength - 1)}…` : line
}

export function isListedCharacter(character: EasyCharacterLike | null | undefined): character is EasyCharacterLike {
    return !!character && character.type !== 'group' && !character.trashTime
}

export function toEasyWork(character: EasyCharacterLike, index: number): EasyWork {
    const meta = readEasyMeta(character)
    return {
        index,
        chaId: character.chaId,
        name: character.name?.trim() || '이름 없는 작품',
        subtitle: meta.subtitle?.trim() || firstLine(character.creatorNotes),
        tags: [...new Set((character.tags ?? []).map((tag) => tag.trim()).filter(Boolean))],
        image: character.image ?? '',
        creator: character.creator ?? '',
        makers: makersOf(character),
        lastInteraction: character.lastInteraction ?? 0,
        createdAt: character.creation_date ?? 0,
        chatCount: character.chats?.length ?? 0,
        siteBased: isSiteBased(character),
    }
}

export function listWorks(characters: readonly (EasyCharacterLike | null | undefined)[]): EasyWork[] {
    const works: EasyWork[] = []
    characters.forEach((character, index) => {
        if (isListedCharacter(character)) works.push(toEasyWork(character, index))
    })
    return works
}

function normalize(text: string): string {
    return text.toLocaleLowerCase().replace(/\s+/g, '')
}

export function matchesQuery(work: EasyWork, query: string): boolean {
    const needle = normalize(query)
    if (!needle) return true
    return [work.name, work.alias ?? '', work.subtitle, work.creator, work.makers.community, work.makers.realm, ...work.tags].some((field) => normalize(field).includes(needle))
}

export function filterWorks(works: readonly EasyWork[], options: { query?: string; tag?: string | null }): EasyWork[] {
    return works.filter((work) => (!options.tag || work.tags.includes(options.tag)) && matchesQuery(work, options.query ?? ''))
}

export function sortWorks(works: readonly EasyWork[], sort: EasyWorkSort): EasyWork[] {
    const byName = (a: EasyWork, b: EasyWork) => a.name.localeCompare(b.name, 'ko')
    const copy = [...works]
    switch (sort) {
        case 'name':
            return copy.sort(byName)
        case 'new':
            return copy.sort((a, b) => (b.createdAt - a.createdAt) || byName(a, b))
        // 방주: by who made it. Works with the same value come together in name order; works without one go last.
        case 'realm':
        case 'community':
            return copy.sort((a, b) => {
                const left = a.makers[sort]
                const right = b.makers[sort]
                if (!left !== !right) return left ? -1 : 1
                return left.localeCompare(right, 'ko') || byName(a, b)
            })
        case 'recent':
        default:
            return copy.sort((a, b) => (b.lastInteraction - a.lastInteraction) || byName(a, b))
    }
}

/** Tags by how many works use them, most used first. */
export function popularTags(works: readonly EasyWork[], limit = 20): { tag: string; count: number }[] {
    const counts = new Map<string, number>()
    for (const work of works) {
        for (const tag of new Set(work.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    return [...counts.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => (b.count - a.count) || a.tag.localeCompare(b.tag, 'ko'))
        .slice(0, limit)
}

/**
 * Works opened in a chat before, most recent first. RisuAI stamps lastInteraction
 * when a character's chat is opened; importing a card does not.
 */
export function recentlyPlayed(works: readonly EasyWork[], limit = 10): EasyWork[] {
    return sortWorks(works.filter((work) => work.lastInteraction > 0), 'recent').slice(0, limit)
}

/** The sorted works upside down. In the "who made it" orders the works without a value stay last. */
export function flipWorks(sorted: readonly EasyWork[], sort: EasyWorkSort): EasyWork[] {
    if (sort !== 'realm' && sort !== 'community') return [...sorted].reverse()
    return [...sorted.filter((work) => work.makers[sort]).reverse(), ...sorted.filter((work) => !work.makers[sort])]
}

// 방주: 홈의 정렬 버튼. 쓰고 있는 정렬을 한 번 더 누르면 뒤집힌다(보관함 화면과 같다).
// 화살표는 지금 방향이다: ▲ 작은 것·앞선 것부터(가나다순), ▼ 큰 것·나중 것부터(최근 것부터).
export const HOME_SORTS: { value: EasyWorkSort; label: string; usual: '▲' | '▼'; ends: [string, string] }[] = [
    { value: 'recent', label: '최근 대화', usual: '▼', ends: ['최근에 대화한 것부터', '오래 안 쓴 것부터'] },
    { value: 'name', label: '이름', usual: '▲', ends: ['가나다순', '가나다 거꾸로'] },
    { value: 'realm', label: 'Realm별', usual: '▲', ends: ['가나다순', '가나다 거꾸로'] },
    { value: 'community', label: '커뮤별', usual: '▲', ends: ['가나다순', '가나다 거꾸로'] },
    { value: 'new', label: '최근 추가', usual: '▼', ends: ['최근에 추가한 것부터', '오래전에 추가한 것부터'] },
]

/** The arrow of a sort as it stands now. */
export function sortArrow(sort: EasyWorkSort, flipped: boolean): '▲' | '▼' {
    const usual = HOME_SORTS.find((item) => item.value === sort)?.usual ?? '▼'
    return flipped ? (usual === '▲' ? '▼' : '▲') : usual
}

/** What a press on a sort button leads to: the sort in use is turned over, another starts the usual way round. */
export function pressSort(current: { sort: EasyWorkSort; flipped: boolean }, pressed: EasyWorkSort): { sort: EasyWorkSort; flipped: boolean } {
    return pressed === current.sort ? { sort: current.sort, flipped: !current.flipped } : { sort: pressed, flipped: false }
}

/** In words, for the button's hint. */
export function sortEnd(sort: EasyWorkSort, flipped: boolean): string {
    const ends = HOME_SORTS.find((item) => item.value === sort)?.ends ?? ['', '']
    return ends[flipped ? 1 : 0]
}

function greetingPreview(text: string, names: { user: string; char: string }, maxLength: number): string {
    const plain = toChatPreviewText(text, names).replace(/\s+/g, ' ').trim()
    return plain.length > maxLength ? `${plain.slice(0, maxLength - 1)}…` : plain
}

/**
 * The first message and alternate greetings as Eden-style start situations.
 * Titles come from easy-mode metadata when set; otherwise they are numbered.
 */
export function listStartSituations(
    character: EasyCharacterLike,
    names: { user: string; char?: string },
    maxDescription = 90,
): StartSituation[] {
    const meta = readEasyMeta(character)
    const charName = names.char ?? (character.nickname || character.name)
    const greetings = [character.firstMessage ?? '', ...(character.alternateGreetings ?? [])]
    const defaultIndex = character.firstMsgIndex ?? -1
    const situations: StartSituation[] = []
    greetings.forEach((text, slot) => {
        const fmIndex = slot - 1
        // An empty first message is still a valid start when there is nothing else.
        if (slot === 0 && !text.trim() && greetings.length > 1) return
        const customTitle = meta.startTitles?.[slot]?.trim()
        const customDescription = meta.startDescriptions?.[slot]?.trim()
        situations.push({
            fmIndex,
            title: customTitle || `시작 상황 ${situations.length + 1}`,
            description: customDescription || greetingPreview(text, { user: names.user, char: charName }, maxDescription) || '빈 첫 메시지로 시작합니다.',
            isDefault: fmIndex === defaultIndex,
            hasCustomTitle: !!customTitle,
        })
    })
    return situations
}

/**
 * (g36) The whole first message of one start situation as plain text, line breaks kept: for reading it on the work's page
 * before starting (the list shows only the first two lines). Tags, pictures and script macros are left out the same way the
 * short line does it; {{user}} and {{char}} become the names. '' when that greeting does not exist or is empty.
 */
export function startSituationText(character: EasyCharacterLike, fmIndex: number, names: { user: string; char?: string }): string {
    const greetings = [character.firstMessage ?? '', ...(character.alternateGreetings ?? [])]
    const text = greetings[fmIndex + 1]
    if (typeof text !== 'string') return ''
    return toChatPreviewText(text, { user: names.user, char: names.char ?? (character.nickname || character.name) })
}

/** Metadata slot (see EasyWorkMeta.startTitles) for a Chat.fmIndex value. */
export function startSlot(fmIndex: number): number {
    return fmIndex + 1
}

/** Sets one start-situation title, returning the new extentions object. */
export function withStartTitle(
    character: Pick<EasyCharacterLike, 'extentions' | 'alternateGreetings'>,
    fmIndex: number,
    title: string,
): Record<string, unknown> {
    const meta = readEasyMeta(character)
    const size = (character.alternateGreetings?.length ?? 0) + 1
    const titles = Array.from({ length: size }, (_, slot) => meta.startTitles?.[slot] ?? '')
    titles[startSlot(fmIndex)] = title.trim()
    return withEasyMeta(character.extentions, { startTitles: titles })
}
