// 방주(g57): 옆 창의 "이미지" 탭 — 그림이 많은 추가 에셋과 모듈을 캐릭터별 목록으로 묶는 계산만 하는 부분.
//   누구의 그림인지는 에셋의 이름에서 읽는다("Kurosaki Ichigo_웃음" → Kurosaki Ichigo). 이름만 보고 정하는 것이라 틀릴 수 있어서,
//   사용자가 목록을 고칠 수 있다: 보이는 이름, 합치기, 나누기, 그 밖으로 보내기. 고친 것은 이 화면에서 보는 모양일 뿐이다.
//   에셋의 이름은 대화에서 그림을 부르는 열쇠라서 절대 바꾸지 않고, 봇과 모듈에도 아무것도 적지 않는다(적는 일은 assetPeopleKept.svelte.ts).
import { shortAssetName, type SideAsset } from './sideAssets'

/** What the user changed in one list. The keys are those of `keyOf`. (`sameSurname` and `heldApart`: how a row that was changed stays a row when assets are added.) */
export interface PeopleEdits {
    /** Shown instead of the name that was read. */
    names?: Record<string, string>
    /** Shown together with another one ('': with what belongs to nobody). */
    into?: Record<string, string>
    /** Read one word further: the ones that share a surname. */
    split?: string[]
    /** Put back into one: not read further by itself any more. */
    whole?: string[]
}

/** Pictures of one beginning; under each what differs. */
export interface PersonPart { key: string; head: string; items: { asset: SideAsset; label: string }[] }
export interface Person {
    /** '' for what belongs to nobody. */
    key: string
    /** What the list shows. */
    name: string
    /** As it was read from the assets' names. */
    read: string
    count: number
    /** Its own first, then those put together with it. */
    parts: PersonPart[]
    /** Those that were put together with this one. */
    merged: { key: string; name: string; count: number }[]
    renamed: boolean
    /** It came out of one that was read a word further, by itself or by hand, or is what was left of it: that one's key. */
    from: string
    /** Reading its names one word further gives several. */
    canSplit: boolean
}

export const NOBODY = '그 밖'
const FILE_END = /\.(png|webp|jpe?g|gif|avif|svg)$/i
const GAPS = /[\s_\-.·:|/,+~]+/
const LEADING = /^[\s_\-.·:|/,+~]+/
const TRAILING = /[\s_\-.·:|/,+~([]+$/
/** What parts a name from what the picture shows, the surest first. A space comes last: names have spaces of their own. */
const BREAKS = [/_/, /[-.·:|/,+~([]/]
/** Fewer than this many is nobody of its own. */
const LEAST = 2

const bare = (name: string): string => name.replace(FILE_END, '') || name
/** The same for "Kurosaki Ichigo", "kurosaki_ichigo" and "Kurosaki  ichigo". */
export const keyOf = (text: string): string => text.normalize('NFC').toLowerCase().split(GAPS).filter(Boolean).join(' ')

/** How far the name of the one in the picture goes, from `from` on. */
function headEnd(name: string, from = 0): number {
    const start = from + (LEADING.exec(name.slice(from))?.[0].length ?? 0)
    const rest = name.slice(start)
    for (const mark of BREAKS) {
        const at = rest.search(mark)
        // (something has to come behind it: "엘렌_" says nothing about what it shows)
        if (at > 0 && rest.slice(at).replace(LEADING, '')) return start + at
    }
    const space = rest.search(/\s/)
    if (space > 0) return start + space
    // "엘렌1", "엘렌2": the number is not part of the name
    const plain = rest.replace(/\d+$/, '')
    return start + (plain ? plain.length : rest.length)
}

/** Where the first `count` words of a name end. */
function wordsEnd(name: string, count: number): number {
    let at = LEADING.exec(name)?.[0].length ?? 0
    for (let left = count; left > 0; left--) {
        const rest = name.slice(at)
        const gap = rest.search(GAPS)
        if (gap < 0) return name.length
        at += gap
        if (left > 1) at += LEADING.exec(name.slice(at))?.[0].length ?? 0
    }
    return at
}

interface Read { asset: SideAsset; name: string; end: number; key: string; from: string }
const words = (text: string): string[] => keyOf(text).split(' ').filter(Boolean)
const isWord = (text: string): boolean => /\p{L}/u.test(text)
const byKey = (all: readonly Read[]): Map<string, Read[]> => {
    const groups = new Map<string, Read[]>()
    for (const one of all) { const own = groups.get(one.key); if (own) own.push(one); else groups.set(one.key, [one]) }
    return groups
}
/** Those of one group read one word further; the ones that end there stay as they are. */
function further(group: readonly Read[]): Read[] {
    return group.map((one) => {
        if (!one.name.slice(one.end).replace(LEADING, '')) return one
        const end = headEnd(one.name, one.end)
        return end > one.end ? { ...one, end, key: keyOf(one.name.slice(0, end)), from: one.key } : one
    })
}
/** Only those that are several of a kind are read further; a single one stays with the group it came from. */
function parts(group: readonly Read[]): { all: Read[]; count: number } {
    const read = further(group)
    const groups = byKey(read)
    const real = new Set([...groups].filter(([key, items]) => key !== group[0].key && items.length >= LEAST).map(([key]) => key))
    return { all: read.map((one, at) => (real.has(one.key) ? one : group[at])), count: real.size }
}

/**
 * Two of the same surname, when the whole name is written with one kind of gap ("kurosaki_ichigo_angry", "kurosaki_karin_angry").
 * That looks just like one character in several clothes, so it is taken for two names only when the second word is found with this
 * surname alone, and what follows it is told of others too, be it only of the other one of this surname (angry, smile …).
 * What is missed here can be split by hand, and what was split wrongly be put back into one (`whole`).
 * One that the user gave a name or put together with another stays one: split, its key would be gone, and what was changed with it.
 */
function sameSurname(all: readonly Read[], { names = {}, into = {}, whole = [] }: PeopleEdits): Read[] {
    const groups = byKey(all)
    const staysOne = new Set([...whole, ...Object.keys(names), ...Object.keys(into), ...Object.values(into)])
    if ([...groups.values()].filter((group) => group.length >= LEAST).length < 2) return [...all]
    const tails = new Map<string, Set<string>>()
    for (const [key, group] of groups) tails.set(key, new Set(group.flatMap((one) => words(one.name.slice(one.end)))))
    return [...groups].flatMap(([key, group]) => {
        if (staysOne.has(key)) return group
        const split = parts(group)
        if (split.count < 2) return group
        const second = byKey(split.all.filter((one) => one.key !== key))
        const others = [...tails].filter(([other]) => other !== key).map(([, own]) => own)
        const told = [...second.values()].map((items) => ({ word: words(items[0].name.slice(group[0].end, items[0].end)), tail: new Set(items.flatMap((one) => words(one.name.slice(one.end))).filter(isWord)) }))
        const names = told.every(({ word }) => word.some(isWord) && !others.some((own) => word.some((part) => isWord(part) && own.has(part))))
        const known = (word: string, at: number) => others.some((own) => own.has(word)) || told.some((other, index) => index !== at && other.tail.has(word))
        return names && told.every(({ tail }, at) => [...tail].some((word) => known(word, at))) ? split.all : group
    })
}

function readAll(assets: readonly SideAsset[], edits: PeopleEdits): Read[] {
    const first = assets.map((asset) => {
        const name = bare(asset.name)
        const end = headEnd(name)
        return { asset, name, end, key: keyOf(name.slice(0, end)), from: '' }
    })
    // "Kurosaki Ichigo_angry" tells that these two words are one name: then so they are in "Kurosaki Ichigo 2" and "kurosaki_ichigo_sad"
    const long = new Set(first.filter((one) => one.key.includes(' ') && one.end < one.name.length).map((one) => one.key))
    let all = sameSurname(!long.size ? first : first.map((one) => {
        const own = words(one.name)
        for (let count = own.length; count > words(one.key).length; count--) {
            const key = own.slice(0, count).join(' ')
            if (long.has(key)) return { ...one, key, end: wordsEnd(one.name, count) }
        }
        return one
    }), edits)
    // (what comes out of one may itself be split again)
    const left = new Set(edits.split)
    for (let found = true; found && left.size;) {
        found = false
        for (const [key, group] of byKey(all)) {
            if (!left.has(key)) continue
            left.delete(key)
            const out = parts(group)
            if (out.count) { const own = new Set(group); all = [...all.filter((one) => !own.has(one)), ...out.all]; found = true }
        }
    }
    return all
}

/** How far the beginning goes that is written once: the name, or all the words they share when only spaces part them ("비 오는 거리", "비 오는 밤" → "비 오는"). */
function sharedEnd(group: readonly Read[]): number {
    const first = group[0]
    if (group.some((one) => one.end !== first.end || !/^\s/.test(one.name.slice(one.end)))) return 0
    const lower = group.map((one) => one.name.toLowerCase())
    let same = 0
    while (lower.every((name) => same < name.length && name[same] === lower[0][same])) same++
    for (let at = same; at > first.end; at--) if (/\s/.test(first.name[at - 1]) && group.every((one) => one.name.length > at)) return at
    return 0
}
const clean = (head: string): string => head.replace(LEADING, '').replace(TRAILING, '')
/** Never without words: a name that is all beginning is written whole. */
const labelOf = (one: Read, end: number): string => shortAssetName(one.name.slice(end).replace(LEADING, '') || one.name)

/** The whole list: in the order they first come, what belongs to nobody last. Every asset is in it exactly once. */
export function peopleOf(assets: readonly SideAsset[], edits: PeopleEdits = {}): Person[] {
    const all = readAll(assets, edits)
    const apart = new Set(all.map((one) => one.from).filter(Boolean))
    const place = new Map(assets.map((asset, at) => [asset, at]))
    const into = edits.into ?? {}
    const names = edits.names ?? {}
    const groups = new Map([...byKey(all)].filter(([key, group]) => key && (group.length >= LEAST || Object.hasOwn(names, key) || Object.hasOwn(into, key) || Object.values(into).includes(key))))
    /** Where one is shown in the end: one may have been put into another that was itself put into a third. */
    const target = (key: string): string => {
        const seen = new Set<string>()
        let at = key
        while (Object.hasOwn(into, at) && !seen.has(at)) {
            seen.add(at)
            const next = into[at]
            if (next === '') return ''
            // (what it was put into is not there any more: it stands by itself again)
            if (!groups.has(next)) return at
            at = next
        }
        // (two that were put into each other: neither may get lost)
        return seen.has(at) ? key : at
    }
    const ends = new Map([...groups].map(([key, group]) => [key, sharedEnd(group)]))
    const read = (key: string) => clean(groups.get(key)![0].name.slice(0, ends.get(key) || groups.get(key)![0].end)) || key
    const nameOf = (key: string) => (Object.hasOwn(names, key) ? names[key] : read(key))
    const people = new Map<string, Person>()
    const person = (key: string): Person => {
        const known = people.get(key)
        if (known) return known
        const made: Person = key
            ? { key, name: nameOf(key), read: read(key), count: 0, parts: [], merged: [], renamed: Object.hasOwn(names, key), from: apart.has(key) ? key : groups.get(key)!.find((one) => one.from)?.from ?? '', canSplit: parts(groups.get(key)!).count >= 2 }
            : { key: '', name: NOBODY, read: NOBODY, count: 0, parts: [], merged: [], renamed: false, from: '', canSplit: false }
        people.set(key, made)
        return made
    }
    for (const one of [...all].sort((a, b) => place.get(a.asset)! - place.get(b.asset)!)) {
        const own = groups.has(one.key) ? one.key : ''
        const into = person(own ? target(own) : '')
        let part = into.parts.find((item) => item.key === own)
        if (!part) { part = { key: own, head: own ? nameOf(own) : '', items: [] }; into.parts.push(part) }
        part.items.push({ asset: one.asset, label: own ? labelOf(one, ends.get(own) || one.end) : shortAssetName(one.name) })
        into.count++
    }
    for (const one of people.values()) one.parts.sort((a, b) => Number(b.key === one.key) - Number(a.key === one.key))
    for (const [key, group] of groups) {
        const to = target(key)
        if (to !== key) people.get(to)!.merged.push({ key, name: nameOf(key), count: group.length })
    }
    const nobody = people.get('')
    return [...[...people.values()].filter((one) => one.key), ...(nobody ? [nobody] : [])]
}

/** By what each picture is found besides its own name: the name of its row, and its own when it was put together with another or sent to the rest. */
export const namesShown = (people: readonly Person[]): [SideAsset, string][] =>
    people.flatMap((one) => one.parts.flatMap((part) => part.items.map((item): [SideAsset, string] => [item.asset, `${one.key ? one.name : ''} ${part.head}`])))

// ---- 정렬 ----
export type PeopleSort = 'base' | 'name' | 'count'
export const PEOPLE_SORTS: readonly { value: PeopleSort; label: string; usual: '▲' | '▼'; ends: [string, string] }[] = [
    { value: 'base', label: '기본 순서', usual: '▼', ends: ['에셋이 들어 있는 순서', '들어 있는 순서 거꾸로'] },
    { value: 'name', label: '이름', usual: '▲', ends: ['가나다 · A~Z 순', '가나다 · A~Z 거꾸로'] },
    { value: 'count', label: '이미지 수', usual: '▼', ends: ['이미지가 많은 것부터', '이미지가 적은 것부터'] },
]
const sortItem = (sort: PeopleSort) => PEOPLE_SORTS.find((item) => item.value === sort) ?? PEOPLE_SORTS[0]
export const peopleArrow = (sort: PeopleSort, flipped: boolean): '▲' | '▼' => (flipped === (sortItem(sort).usual === '▲') ? '▼' : '▲')
export const peopleEnd = (sort: PeopleSort, flipped: boolean): string => sortItem(sort).ends[flipped ? 1 : 0]

const inWords = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })
/** In another order; what belongs to nobody stays last whichever way round. */
export function sortPeople(people: readonly Person[], sort: PeopleSort, flipped: boolean): Person[] {
    const own = people.filter((one) => one.key)
    if (sort === 'name') own.sort((a, b) => inWords.compare(a.name, b.name))
    if (sort === 'count') own.sort((a, b) => b.count - a.count)
    if (flipped) own.reverse()
    return [...own, ...people.filter((one) => !one.key)]
}

// ---- 고친 것 ----
const NAME_MOST = 80
const text = (value: unknown, most: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '')
const put = <T>(to: Record<string, T>, key: string, value: T) => { Object.defineProperty(to, key, { value, enumerable: true, configurable: true, writable: true }) }

/** Only what is well formed of what was read; anything else is as if it had not been changed. */
export function cleanEdits(raw: unknown): PeopleEdits {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const { names, into, split, whole } = raw as Record<string, unknown>
    const entries = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value as Record<string, unknown>).filter(([key]) => key && key.length <= 300) : [])
    const keys = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((key): key is string => typeof key === 'string' && key !== '' && key.length <= 300))] : [])
    const kept: Required<PeopleEdits> = { names: {}, into: {}, split: keys(split), whole: keys(whole) }
    for (const [key, value] of entries(names)) { const name = text(value, NAME_MOST); if (name) put(kept.names, key, name) }
    for (const [key, value] of entries(into)) if (typeof value === 'string' && value !== key && value.length <= 300) put(kept.into, key, value)
    return { ...(Object.keys(kept.names).length ? { names: kept.names } : {}), ...(Object.keys(kept.into).length ? { into: kept.into } : {}), ...(kept.split.length ? { split: kept.split } : {}), ...(kept.whole.length ? { whole: kept.whole } : {}) }
}
export const isEdited = (edits: PeopleEdits): boolean => Object.keys(edits).length > 0
/** Something in it has to be seen as a list. (That one stays in one row does not: alone, its pictures are there at once as before.) */
export const needsList = (edits: PeopleEdits): boolean => Object.keys(edits).some((what) => what !== 'whole')

const without = <T>(from: Record<string, T> | undefined, key: string): Record<string, T> => Object.fromEntries(Object.entries(from ?? {}).filter(([own]) => own !== key))
/** An empty name, or the one that was read: as it was. */
export const renamed = (edits: PeopleEdits, key: string, name: string, read: string): PeopleEdits => {
    const wanted = text(name, NAME_MOST)
    return cleanEdits({ ...edits, names: { ...without(edits.names, key), ...(wanted && wanted !== read ? { [key]: wanted } : {}) } })
}
/** `to` '': with what belongs to nobody. The one it is put into stands on its own from now on, or the two could be put into each other. */
export const mergedInto = (edits: PeopleEdits, key: string, to: string): PeopleEdits => cleanEdits({ ...edits, into: { ...without(to ? without(edits.into, to) : edits.into, key), [key]: to } })
export const takenOut = (edits: PeopleEdits, key: string): PeopleEdits => cleanEdits({ ...edits, into: without(edits.into, key) })
const minus = (keys: readonly string[] | undefined, key: string): string[] => (keys ?? []).filter((own) => own !== key)
export const splitUp = (edits: PeopleEdits, key: string): PeopleEdits => cleanEdits({ ...edits, split: [...(edits.split ?? []), key], whole: minus(edits.whole, key) })
/** Into one again; from now on it is not split by itself either. */
export const joinedAgain = (edits: PeopleEdits, key: string): PeopleEdits => cleanEdits({ ...edits, split: minus(edits.split, key), whole: [...minus(edits.whole, key), key] })
/**
 * To be done before anything about these rows is changed: one that was split by itself is from now on split because the user wants it so.
 * Otherwise it could become one again when assets are added (another character gets the same second word), and what was changed would be gone with its key.
 */
export const heldApart = (edits: PeopleEdits, ...rows: readonly (Person | undefined)[]): PeopleEdits => rows.reduce<PeopleEdits>((own, row) => (row?.from ? splitUp(own, row.from) : own), edits)
