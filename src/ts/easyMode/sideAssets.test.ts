import { describe, expect, it } from 'vitest'
import { findSideAssets, sideAssetCounts, sideAssetKind, sideAssets } from './sideAssets'

describe('the additional assets in the side panel (g44)', () => {
    const raw = [['웃음 라비안', 'assets/a.png', 'png'], ['비 오는 거리', 'assets/b.webp', ''], ['주제곡', 'assets/c.mp3', 'mp3'], ['  ', 'assets/d', 'mp4'], ['글꼴', 'assets/e.woff2', 'woff2'], ['깨진 것'], null, ['빈 것', '', 'png']]

    it('sorts them by kind, by the extension that is kept or the end of the stored name', () => {
        expect(sideAssets(raw).map((asset) => [asset.name, asset.kind, asset.at])).toEqual([
            ['웃음 라비안', 'picture', 0], ['비 오는 거리', 'picture', 1], ['주제곡', 'sound', 2], ['이름 없음', 'video', 3], ['글꼴', 'other', 4],
        ])
        expect(sideAssetKind('assets/x.PNG')).toBe('picture')
        for (const nothing of [undefined, null, 'x', {}]) expect(sideAssets(nothing)).toEqual([])
    })

    it('counts only the kinds there are, pictures first', () => {
        expect(sideAssetCounts(sideAssets(raw)).map((item) => `${item.name} ${item.count}`)).toEqual(['그림 2', '영상 1', '소리 1', '그 밖 1'])
        expect(sideAssetCounts([])).toEqual([])
    })

    it('finds by all the words of the name, within the kind', () => {
        const all = sideAssets(raw)
        expect(findSideAssets(all, 'picture', ' 라비안  웃음 ').map((asset) => asset.at)).toEqual([0])
        expect(findSideAssets(all, 'picture', '').length).toBe(2)
        expect(findSideAssets(all, 'sound', '라비안')).toEqual([])
    })
})
