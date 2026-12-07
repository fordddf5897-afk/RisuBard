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
/**
 * 짝: "이 커뮤 아이디가 적힌 봇의 Realm 아이디는 이것"(toRealm), "이 Realm 아이디가 적힌 봇의 커뮤 아이디는 이것"(toCommunity).
 * 두 아이디가 다 적힌 봇에서 알아낸다(knownPairs). 방향이 따로다: 한 Realm 아이디가 두 커뮤 아이디와 적혀 있어도,
 * 그 커뮤 아이디가 늘 그 Realm 아이디와만 적혀 있으면 커뮤 아이디에서 Realm 아이디는 알 수 있다.
 * A change may carry pairs: after it, a bot that has one id and nothing in the other box gets that id's partner.
 */
export interface MakerPairs { toRealm: Record<string, string>; toCommunity: Record<string, string> }
/**
 * What may be asked for: written values ('' clears one, a kind left out stays), or a tag moved into one value —
 * and beside either, or alone, pairs to fill the empty box with.
 */
export type MakersChange =
    | { set: Partial<Makers>; pairs?: Partial<MakerPairs> }
    | { fromTag: { tag: string; kind: MakerKind; drop: boolean }; overwrite: boolean; pairs?: Partial<MakerPairs> }
    | { pairs: Partial<MakerPairs> }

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


const own = (map: Record<string, string> | undefined, key: string): string =>
    (map && Object.prototype.hasOwnProperty.call(map, key) && typeof map[key] === 'string' ? cleanMaker(map[key]) : '')

/**
 * What a change does to one bot: the values afterwards, whether the named tag is to be removed, and whether anything changes.
 * kept: the bot carries the tag but already has another value there, and the change does not overwrite.
 */
export function planMakers(card: CardLike, change: MakersChange): { changed: boolean; kept: boolean; makers: Makers; dropTag: string | null } {
    const makers = makersOf(card)
    const next = { ...makers }
    let kept = false
    let dropTag: string | null = null
    // touched: the change itself wrote a value into this bot. Pairs sent beside a change go only to such bots:
    // a tag moved in one bot must not fill the boxes of the others. Pairs sent alone go to every bot named.
    let touched = !('fromTag' in change) && !('set' in change)
    if ('fromTag' in change) {
        const tag = cleanTag(change.fromTag.tag)
        const carried = (Array.isArray(card.tags) ? card.tags : []).some((item) => cleanTag(item) === tag)
        if (tag && carried) {
            const value = cleanMaker(tag)
            const kind = change.fromTag.kind
            if (next[kind] && next[kind] !== value && !change.overwrite) kept = true
            else {
                next[kind] = value
                touched = true
                if (change.fromTag.drop) dropTag = tag
            }
        }
    } else if ('set' in change) {
        for (const kind of MAKER_KINDS) if (typeof change.set[kind] === 'string') next[kind] = cleanMaker(change.set[kind])
        touched = true
    }
    // The pairs come last: they look at what the bot holds after the change above, and only fill an empty box.
    if (touched && change.pairs) {
        if (next.community && !next.realm) next.realm = own(change.pairs.toRealm, next.community)
        else if (next.realm && !next.community) next.community = own(change.pairs.toCommunity, next.realm)
    }
    return { changed: next.community !== makers.community || next.realm !== makers.realm || dropTag !== null, kept, makers: next, dropTag }
}

/**
 * What is certain among these bots, each way: an id that is written together with exactly one id of the other kind.
 * An id seen with two different partners gives nothing that way (nothing is filled by a guess).
 */
export function knownPairs(all: readonly Makers[]): MakerPairs {
    const byRealm = new Map<string, Set<string>>()
    const byCommunity = new Map<string, Set<string>>()
    const add = (map: Map<string, Set<string>>, key: string, value: string) => {
        if (!map.has(key)) map.set(key, new Set())
        map.get(key)!.add(value)
    }
    for (const makers of all) {
        if (!makers.realm || !makers.community) continue
        add(byRealm, makers.realm, makers.community)
        add(byCommunity, makers.community, makers.realm)
    }
    const single = (map: Map<string, Set<string>>) => {
        const out: Record<string, string> = Object.create(null)
        for (const key of [...map.keys()].sort()) if (map.get(key)!.size === 1) out[key] = [...map.get(key)!][0]
        return out
    }
    return { toRealm: single(byCommunity), toCommunity: single(byRealm) }
}

/** The id that goes with this one in the other box ('' when it has none, or more than one). */
export function pairOf(pairs: Partial<MakerPairs>, kind: MakerKind, value: string): string {
    return own(kind === 'community' ? pairs.toRealm : pairs.toCommunity, cleanMaker(value))
}

/** Just the one pair of this id, in the shape a change carries (undefined when it has none). */
export function pairFor(pairs: Partial<MakerPairs>, kind: MakerKind, value: string): Partial<MakerPairs> | undefined {
    const id = cleanMaker(value)
    const other = pairOf(pairs, kind, id)
    if (!other) return undefined
    return kind === 'community' ? { toRealm: { [id]: other } } : { toCommunity: { [id]: other } }
}

/** The bots these pairs would fill: one id written, the other box empty, and a partner known for that id. */
export function pairFills<T extends { makers: Makers }>(works: readonly T[], pairs: Partial<MakerPairs>): { work: T; from: MakerKind; id: string; fill: string }[] {
    const fills: { work: T; from: MakerKind; id: string; fill: string }[] = []
    for (const work of works) {
        const { realm, community } = work.makers
        if (Boolean(realm) === Boolean(community)) continue
        const from: MakerKind = realm ? 'realm' : 'community'
        const fill = pairOf(pairs, from, realm || community)
        if (fill) fills.push({ work, from, id: realm || community, fill })
    }
    return fills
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
