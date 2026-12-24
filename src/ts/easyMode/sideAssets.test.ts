import { describe, expect, it } from 'vitest'
import { findSideAssets, firstOfGroups, groupSideAssets, shortAssetName, sideAssetCounts, sideAssetKind, sideAssets } from './sideAssets'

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

describe('long names of the pictures (g45)', () => {
    const of = (...names: string[]) => sideAssets(names.map((name) => [name, 'assets/a.png', 'png']))
    const told = (...names: string[]) => groupSideAssets(of(...names)).map((group) => `${group.head}: ${group.items.map((item) => item.label).join(', ')}`)

    it('writes the beginning that names share once, and under the picture only what differs', () => {
        expect(told('Kurosaki Ichigo_angry.png', 'Kurosaki Ichigo_smile.png', 'Kurosaki Ichigo_arms crossed.png')).toEqual(['Kurosaki Ichigo: angry, smile, arms crossed'])
        expect(told('Kurosaki Ichigo (1)', 'Kurosaki Ichigo (2)', 'Kurosaki Ichigo (10)')).toEqual(['Kurosaki Ichigo: (1), (2), (10)'])
        expect(told('검은 머리 라비안_웃음', '검은 머리 라비안_울음', '검은 머리 라비안_놀람')).toEqual(['검은 머리 라비안: 웃음, 울음, 놀람'])
    })

    it('several characters: a group each, and what shares no beginning at the end', () => {
        expect(told('Ichigo-happy face', 'street at night', 'Rukia-happy', 'Ichigo-sad', 'Rukia-sad', 'Ichigo-angry', 'Rukia-angry face', 'title')).toEqual([
            'Ichigo: happy face, sad, angry', 'Rukia: happy, sad, angry face', ': street at night, title',
        ])
    })

    it('never leaves a name without words, and two alike are no group', () => {
        expect(told('Kurosaki Ichigo', 'Kurosaki Ichigo_1', 'Kurosaki Ichigo_2')).toEqual(['Kurosaki: Ichigo, Ichigo_1, Ichigo_2'])
        expect(told('Kurosaki Ichigo_1', 'Kurosaki Ichigo_2')).toEqual([': Kurosaki Ichigo_1, Kurosaki Ichigo_2'])
        expect(told('same_name_here_x', 'same_name_here_x', 'same_name_here_x')).toEqual(['same_name_here: x, x, x'])
        expect(told()).toEqual([])
    })

    it('short names stay as they are', () => {
        expect(told('bg_1', 'bg_2', 'bg_3', '웃음')).toEqual([': bg_1, bg_2, bg_3, 웃음'])
    })

    it('a name that is still too long loses its middle, not its end', () => {
        expect(shortAssetName('standing in the rain at night 03', 26)).toBe('standing i…ain at night 03')
        expect(shortAssetName('short')).toBe('short')
        expect(shortAssetName('standing pose from the side 3')).toBe('standing pose from the side 3')
        expect(shortAssetName('비가 내리는 밤거리에 혼자 서 있는 모습 3', 26).endsWith('있는 모습 3')).toBe(true)
    })

    it('a part of the list keeps the places of the whole', () => {
        const groups = groupSideAssets(of('Ichigo-happy face', 'Ichigo-sad', 'Ichigo-angry', 'street at night', 'title'))
        expect(firstOfGroups(groups, 2).map((group) => [group.head, group.from, group.total, group.items.length])).toEqual([['Ichigo', 0, 3, 2]])
        expect(firstOfGroups(groups, 4).map((group) => [group.head, group.from, group.total, group.items.length])).toEqual([['Ichigo', 0, 3, 3], ['', 3, 2, 1]])
    })
})
