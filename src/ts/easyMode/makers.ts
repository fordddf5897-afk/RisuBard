// 방주: 만든 사람 두 칸(커뮤 아이디, Realm 아이디)의 계산.
// 서버의 server/node/bangju/makers.cjs와 같은 규칙이다(둘이 같은 답을 내는지는 makers.test.ts가 견준다).
// 이 파일은 앱의 다른 부분을 불러오지 않는다(계산만 한다). 봇에 실제로 적는 일은 makersApply.ts가 한다.
//
// 두 값은 봇 안의 extentions.bangjuMakers = { community, realm }에 둔다. 값이 없는 칸은 적지 않고, 둘 다 없으면 그 자리도 없다.
// 모델에 보내는 글에는 들어가지 않는다. 카드에 원래 적혀 있던 "제작자" 칸은 건드리지 않는다.

export const MAKERS_KEY = 'bangjuMakers'
export type MakerKind = 'community' | 'realm'
export const MAKER_KINDS: readonly MakerKind[] = ['community', 'realm']
export const MAKER_NAMES: Record<MakerKind, string> = { community: '커뮤 아이디', realm: 'Realm 아이디' }
export const MAX_MAKER_LENGTH = 60

export interface Makers { community: string; realm: string }
/** What may be asked for: written values ('' clears one, a kind left out stays), or a tag moved into one value. */
export type MakersChange =
    | { set: Partial<Makers> }
    | { fromTag: { tag: string; kind: MakerKind; drop: boolean }; overwrite: boolean }

interface CardLike { tags?: unknown; extentions?: Record<string, unknown> | null }

export const cleanMaker = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const cleanTag = (tag: unknown): string => (typeof tag === 'string' ? tag.trim().replace(/^#+/, '').trim() : '')
const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** The two values of a bot, '' where there is none. */
export function makersOf(card: CardLike | null | undefined): Makers {
    const stored = plain(card?.extentions?.[MAKERS_KEY]) ? card!.extentions![MAKERS_KEY] as Record<string, unknown> : {}
    return { community: cleanMaker(stored.community), realm: cleanMaker(stored.realm) }
}

/** The bot's `extentions` with the two values written (a new object; nothing else in it changes). */
export function withMakers(extentions: Record<string, unknown> | null | undefined, makers: Partial<Makers>): Record<string, unknown> {
    const next: Record<string, string> = {}
    for (const kind of MAKER_KINDS) {
        const value = cleanMaker(makers[kind])
        if (value) next[kind] = value
    }
    const { [MAKERS_KEY]: _old, ...others } = plain(extentions) ? extentions : {}
    return Object.keys(next).length ? { ...others, [MAKERS_KEY]: next } : others
}

/**
 * What a change does to one bot: the values afterwards, whether the named tag is to be removed, and whether anything changes.
 * kept: the bot carries the tag but already has another value there, and the change does not overwrite.
 */
export function planMakers(card: CardLike, change: MakersChange): { changed: boolean; kept: boolean; makers: Makers; dropTag: string | null } {
    const makers = makersOf(card)
    const same = { changed: false, kept: false, makers, dropTag: null }
    if ('fromTag' in change) {
        const tag = cleanTag(change.fromTag.tag)
        const carried = (Array.isArray(card.tags) ? card.tags : []).some((item) => cleanTag(item) === tag)
        if (!tag || !carried) return same
        const value = cleanMaker(tag)
        const kind = change.fromTag.kind
        if (makers[kind] && makers[kind] !== value && !change.overwrite) return { ...same, kept: true }
        const next = { ...makers, [kind]: value }
        return { changed: next[kind] !== makers[kind] || change.fromTag.drop, kept: false, makers: next, dropTag: change.fromTag.drop ? tag : null }
    }
    const next = { ...makers }
    for (const kind of MAKER_KINDS) if (typeof change.set[kind] === 'string') next[kind] = cleanMaker(change.set[kind])
    return { changed: next.community !== makers.community || next.realm !== makers.realm, kept: false, makers: next, dropTag: null }
}

/** Every value written so far for one kind with how many bots carry it, most used first. */
export function knownMakers(all: readonly Makers[], kind: MakerKind): { tag: string; count: number }[] {
    const counts = new Map<string, number>()
    for (const makers of all) if (makers[kind]) counts.set(makers[kind], (counts.get(makers[kind]) ?? 0) + 1)
    return [...counts].sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0], 'ko')).map(([tag, count]) => ({ tag, count }))
}

/** One line for a card or a detail page: "Realm 이름 · 커뮤 이름", '' when neither is written. */
export function makersLine(makers: Makers): string {
    return [makers.realm ? `Realm ${makers.realm}` : '', makers.community ? `커뮤 ${makers.community}` : ''].filter(Boolean).join(' · ')
}
