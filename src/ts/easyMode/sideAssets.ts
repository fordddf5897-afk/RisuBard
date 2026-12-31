// 방주(g44): 옆 창의 "이미지" 탭 — 어디에 든 것인지(캐릭터 이미지 · 감정 이미지 · 추가 에셋 · 켜진 모듈, g46)와 종류로 가르고,
//   이름으로 찾고, 긴 이름을 읽을 수 있게 나누는 계산만 하는 부분.
//   그리는 일은 src/lib/EasyMode/EasySideAssets.svelte. 값은 읽기만 한다(넣고 지우는 곳은 RisuBard의 "이미지 · 에셋").
import { ASSET_VIEWER_IMAGE_EXTS, resolveAssetExt } from 'src/ts/assetViewer.svelte'

export type SideAssetKind = 'picture' | 'video' | 'sound' | 'other'
export const SIDE_ASSET_KINDS: { kind: SideAssetKind; name: string }[] = [
    { kind: 'picture', name: '그림' }, { kind: 'video', name: '영상' }, { kind: 'sound', name: '소리' }, { kind: 'other', name: '그 밖' },
]
const VIDEO = ['mp4', 'webm', 'mov', 'm4v']
const SOUND = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus']

export interface SideAsset {
    name: string
    path: string
    kind: SideAssetKind
    /** Its place in its own list (two may have the same name). */
    at: number
    /** One of a kind among all that the tab shows. */
    key: string
}

/** The kind, from the extension kept with it, or (older data) from the end of its stored name. */
export function sideAssetKind(path: string, extension?: string): SideAssetKind {
    const ext = (extension || path.split('.').pop() || '').toLowerCase()
    if (ASSET_VIEWER_IMAGE_EXTS.includes(ext)) return 'picture'
    if (VIDEO.includes(ext)) return 'video'
    return SOUND.includes(ext) ? 'sound' : 'other'
}

/** The assets of one list (a bot's or a module's), broken entries left out, in the list's order. */
export function sideAssets(raw: unknown, from = 'extra'): SideAsset[] {
    if (!Array.isArray(raw)) return []
    return raw.flatMap((entry, at) => {
        if (!Array.isArray(entry) || typeof entry[1] !== 'string' || !entry[1]) return []
        const name = typeof entry[0] === 'string' && entry[0].trim() ? entry[0] : '이름 없음'
        // (g57) the extension that is kept may be "unknown", a file name or a MIME type: read the way RisuBard's own viewer does since 1.2.7
        return [{ name, path: entry[1], kind: sideAssetKind(entry[1], resolveAssetExt(entry)), at, key: `${from}:${at}` }]
    })
}

// ---- 어디에 든 것인가 (g46) ----

export type SideSourceKind = 'face' | 'emotion' | 'extra' | 'module'
export interface SideSource {
    kind: SideSourceKind
    /** 'face', 'emotion', 'extra', or 'module:' and the module's id. */
    id: string
    /** What stands over its pictures. */
    name: string
    assets: SideAsset[]
    /** Of a module: its id. */
    moduleId?: string
}
/** The words on the buttons that choose among them. */
export const SIDE_SOURCE_NAMES: Record<SideSourceKind, string> = { face: '캐릭터', emotion: '감정', extra: '추가 에셋', module: '모듈' }

interface BotPictures {
    image?: unknown
    ccAssets?: unknown
    emotionImages?: unknown
    additionalAssets?: unknown
    license?: unknown
}
interface ModulePictures {
    id: string
    name?: string
    assets?: unknown
}

/** A card whose maker closed it: the app does not show what is inside, and neither does this tab. */
export const isClosedCard = (bot: BotPictures | null | undefined): boolean => bot?.license === 'private'

/**
 * Everything there is to see for this bot, by where it is kept: the bot's own picture and its other icons, its emotion pictures,
 * its additional assets, and the assets of each module that is on. What has nothing is left out.
 */
export function sideSources(bot: BotPictures | null | undefined, modules: readonly (ModulePictures | null | undefined)[]): SideSource[] {
    const sources: SideSource[] = []
    const put = (kind: SideSourceKind, id: string, name: string, assets: SideAsset[], moduleId?: string) => { if (assets.length) sources.push({ kind, id, name, assets, ...(moduleId ? { moduleId } : {}) }) }
    if (bot && !isClosedCard(bot)) {
        const faces: SideAsset[] = []
        const face = (path: unknown, name: string) => {
            if (typeof path !== 'string' || !path || faces.some((item) => item.path === path)) return
            faces.push({ name, path, kind: 'picture', at: faces.length, key: `face:${faces.length}` })
        }
        face(bot.image, '대표 이미지')
        for (const icon of Array.isArray(bot.ccAssets) ? bot.ccAssets as { uri?: unknown; name?: unknown }[] : []) face(icon?.uri, typeof icon?.name === 'string' && icon.name.trim() ? icon.name : `아이콘 ${faces.length + 1}`)
        put('face', 'face', '캐릭터 이미지', faces)
        put('emotion', 'emotion', '감정 이미지', sideAssets(bot.emotionImages, 'emotion').map((asset) => ({ ...asset, kind: 'picture' as const })))
        put('extra', 'extra', '추가 에셋', sideAssets(bot.additionalAssets))
    }
    for (const module of modules) if (module?.id) put('module', `module:${module.id}`, module.name?.trim() || '(이름 없음)', sideAssets(module.assets, `module:${module.id}`), module.id)
    return sources
}

/** How many there are of each kind; kinds without any are left out. */
export function sideAssetCounts(assets: readonly SideAsset[]): { kind: SideAssetKind; name: string; count: number }[] {
    return SIDE_ASSET_KINDS.map((item) => ({ ...item, count: assets.filter((asset) => asset.kind === item.kind).length })).filter((item) => item.count > 0)
}

/** Those of one kind whose name has all the words that were typed. `also`: more to find one by (whose picture it is, as the list calls them). */
export function findSideAssets(assets: readonly SideAsset[], kind: SideAssetKind, typed: string, also?: ReadonlyMap<SideAsset, string>): SideAsset[] {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
    return assets.filter((asset) => {
        if (asset.kind !== kind) return false
        const text = `${asset.name} ${also?.get(asset) ?? ''}`.toLowerCase()
        return words.every((word) => text.includes(word))
    })
}

// ---- 긴 이름 (g45) ----
// 에셋의 이름은 앞부분이 같은 것이 많다("Kurosaki Ichigo_웃음", "Kurosaki Ichigo_화남" …). 좁은 칸에 그대로 쓰면 앞부분만 보이고
// 정작 서로 다른 뒷부분이 잘린다. 그래서 같은 앞부분은 묶음의 제목으로 한 번만 쓰고, 그림 아래에는 다른 부분만 쓴다.

export interface SideAssetGroup {
    /** The beginning its names share; '' for names that share none. */
    head: string
    items: { asset: SideAsset; label: string }[]
}

const GAP = /[\s_\-.·:|/,+~]/
const FILE_END = /\.(png|webp|jpe?g|gif|avif|svg)$/i
/** How wide a text is written, in half-width letters. */
const wide = (text: string): number => [...text].reduce((sum, letter) => sum + (/[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7ff\uf900-\ufaff\uff00-\uff60]/.test(letter) ? 2 : 1), 0)
/** About what one line under a picture holds, and what three do. */
const ONE_LINE = 14
const THREE_LINES = 38
/** Fewer than this many is no group. */
const GROUP_LEAST = 3

/** A name that is still too long for its place: the middle goes, for the end is what tells names apart. */
export function shortAssetName(name: string, most = THREE_LINES): string {
    if (wide(name) <= most) return name
    const letters = [...name]
    const half = (from: string[], room: number) => { const kept: string[] = []; let used = 0; for (const letter of from) { used += wide(letter); if (used > room) break; kept.push(letter) } return kept }
    const end = half([...letters].reverse(), Math.ceil((most - 1) * 0.6)).reverse().join('')
    return `${half(letters, Math.floor((most - 1) * 0.4)).join('').trimEnd()}…${end.trimStart()}`
}

/** The first word of a name, with the gap behind it; '' when the name is one word. */
function firstWord(name: string): string {
    const at = [...name].findIndex((letter, index) => index > 0 && GAP.test(letter))
    return at < 0 ? '' : [...name].slice(0, at).join('')
}

/** Where the beginning that all the names share ends: always behind a gap, and never the whole of a name. */
function sharedLength(names: readonly string[]): number {
    const lower = names.map((name) => name.toLowerCase())
    let same = 0
    while (lower.every((name) => same < name.length && name[same] === lower[0][same])) same++
    for (let at = same; at > 0; at--) {
        if (GAP.test(names[0][at - 1]) && names.every((name) => name.length > at && !GAP.test(name[at]))) return at
    }
    return 0
}

/**
 * The assets in groups of names that begin alike, in the order they come; those that share no beginning last.
 * Short names are left as they are: one group without a head.
 */
export function groupSideAssets(assets: readonly SideAsset[]): SideAssetGroup[] {
    const plain = (list: readonly SideAsset[]): SideAssetGroup => ({ head: '', items: list.map((asset) => ({ asset, label: shortAssetName(asset.name.replace(FILE_END, '') || asset.name) })) })
    const named = assets.map((asset) => ({ asset, name: asset.name.replace(FILE_END, '') }))
    if (!named.some((item) => wide(item.name) > ONE_LINE)) return assets.length ? [plain(assets)] : []
    const byWord = new Map<string, typeof named>()
    for (const item of named) {
        const word = firstWord(item.name).toLowerCase()
        byWord.set(word, [...(byWord.get(word) ?? []), item])
    }
    const groups: SideAssetGroup[] = []
    const grouped = new Set<SideAsset>()
    for (const [word, items] of byWord) {
        const at = word && items.length >= GROUP_LEAST ? sharedLength(items.map((item) => item.name)) : 0
        const head = items[0].name.slice(0, at).replace(/[\s_\-.·:|/,+~]+$/, '')
        // (nothing but gaps is no title: "__웃음", "__화남" …)
        if (!head) continue
        for (const item of items) grouped.add(item.asset)
        groups.push({ head, items: items.map((item) => ({ asset: item.asset, label: shortAssetName(item.name.slice(at)) })) })
    }
    const rest = assets.filter((asset) => !grouped.has(asset))
    return rest.length ? [...groups, plain(rest)] : groups
}

/** A group under the source it is of. */
export interface SideSection extends SideAssetGroup {
    source: SideSource
    /** The first group of its source: the source's name stands over it. */
    opens: boolean
    /** The only group of its source: it needs no name of its own when it has none. */
    alone: boolean
    /** How many of the source are shown in all. */
    sourceTotal: number
}

/** The pictures of the sources that match what was typed, source by source and in them group by group. */
export function sideSections(sources: readonly SideSource[], typed: string, also?: ReadonlyMap<SideAsset, string>): SideSection[] {
    return sources.flatMap((source) => {
        const found = findSideAssets(source.assets, 'picture', typed, also)
        const groups = groupSideAssets(found)
        return groups.map((group, at) => ({ ...group, source, opens: at === 0, alone: groups.length === 1, sourceTotal: found.length }))
    })
}

/** The first so many of the groups' items (the list is drawn a part at a time); empty groups are left out. */
export function firstOfGroups<T extends { items: readonly unknown[] }>(groups: readonly T[], limit: number): (T & { from: number; total: number })[] {
    let from = 0
    return groups.flatMap((group) => {
        const at = from
        from += group.items.length
        return at < limit ? [{ ...group, from: at, total: group.items.length, items: group.items.slice(0, limit - at) }] : []
    })
}
