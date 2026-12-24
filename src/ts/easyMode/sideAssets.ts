// 방주(g44): 옆 창의 "추가 에셋" — 봇에 든 추가 에셋을 종류별로 가르고 이름으로 찾는 계산만 하는 부분.
//   그리는 일은 src/lib/EasyMode/EasySideAssets.svelte. 값은 읽기만 한다(넣고 지우는 곳은 RisuBard의 "이미지 · 에셋").
import { ASSET_VIEWER_IMAGE_EXTS } from 'src/ts/assetViewer.svelte'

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
    /** Its place in the bot's own list (two may have the same name). */
    at: number
}

/** The kind, from the extension kept with it, or (older data) from the end of its stored name. */
export function sideAssetKind(path: string, extension?: string): SideAssetKind {
    const ext = (extension || path.split('.').pop() || '').toLowerCase()
    if (ASSET_VIEWER_IMAGE_EXTS.includes(ext)) return 'picture'
    if (VIDEO.includes(ext)) return 'video'
    return SOUND.includes(ext) ? 'sound' : 'other'
}

/** The bot's additional assets, broken entries left out, in the bot's order. */
export function sideAssets(raw: unknown): SideAsset[] {
    if (!Array.isArray(raw)) return []
    return raw.flatMap((entry, at) => {
        if (!Array.isArray(entry) || typeof entry[1] !== 'string' || !entry[1]) return []
        const name = typeof entry[0] === 'string' && entry[0].trim() ? entry[0] : '이름 없음'
        return [{ name, path: entry[1], kind: sideAssetKind(entry[1], typeof entry[2] === 'string' ? entry[2] : ''), at }]
    })
}

/** How many there are of each kind; kinds without any are left out. */
export function sideAssetCounts(assets: readonly SideAsset[]): { kind: SideAssetKind; name: string; count: number }[] {
    return SIDE_ASSET_KINDS.map((item) => ({ ...item, count: assets.filter((asset) => asset.kind === item.kind).length })).filter((item) => item.count > 0)
}

/** Those of one kind whose name has all the words that were typed. */
export function findSideAssets(assets: readonly SideAsset[], kind: SideAssetKind, typed: string): SideAsset[] {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
    return assets.filter((asset) => asset.kind === kind && words.every((word) => asset.name.toLowerCase().includes(word)))
}
