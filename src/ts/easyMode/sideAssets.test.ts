import { describe, expect, it } from 'vitest'
import { findSideAssets, firstOfGroups, groupSideAssets, shortAssetName, sideAssetCounts, sideAssetKind, sideAssets, sideSections, sideSources } from './sideAssets'

describe('the additional assets in the side panel (g44)', () => {
    const raw = [['웃음 라비안', 'assets/a.png', 'png'], ['비 오는 거리', 'assets/b.webp', ''], ['주제곡', 'assets/c.mp3', 'mp3'], ['  ', 'assets/d', 'mp4'], ['글꼴', 'assets/e.woff2', 'woff2'], ['깨진 것'], null, ['빈 것', '', 'png']]

    it('sorts them by kind, by the extension that is kept or the end of the stored name', () => {
        expect(sideAssets(raw).map((asset) => [asset.name, asset.kind, asset.at])).toEqual([
            ['웃음 라비안', 'picture', 0], ['비 오는 거리', 'picture', 1], ['주제곡', 'sound', 2], ['이름 없음', 'video', 3], ['글꼴', 'other', 4],
        ])
        expect(sideAssetKind('assets/x.PNG')).toBe('picture')
        for (const nothing of [undefined, null, 'x', {}]) expect(sideAssets(nothing)).toEqual([])
        // (g57) cards that keep no real extension
        expect(sideAssets([['a', 'assets/a.png', 'unknown'], ['b.webp', 'assets/b', 'unknown'], ['c', 'assets/c', 'image/png'], ['d', 'assets/d', 'd.JPG'], ['e', 'assets/e.png', 'mp3']]).map((asset) => asset.kind)).toEqual(['picture', 'picture', 'picture', 'picture', 'sound'])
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
        expect(findSideAssets(all, 'picture', '엘렌 거리', new Map([[all[1], '엘렌']])).map((asset) => asset.at)).toEqual([1])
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

describe('where the pictures are kept (g46)', () => {
    const bot = {
        image: 'assets/main.png', ccAssets: [{ type: 'icon', uri: 'assets/main.png', name: 'main', ext: 'png' }, { type: 'icon', uri: 'assets/second.webp', name: '', ext: 'webp' }, null, { uri: 3 }],
        emotionImages: [['웃음', 'assets/joy'], ['울음', 'assets/sad.png']], additionalAssets: [['거리', 'assets/street.png', 'png'], ['노래', 'assets/song.mp3', 'mp3']],
    }
    const told = (sources: ReturnType<typeof sideSources>) => sources.map((source) => `${source.id} ${source.name}: ${source.assets.map((asset) => asset.name).join(', ')}`)

    it('the bot\'s own picture and icons, its emotions, its assets, then each module that is on', () => {
        const sources = sideSources(bot, [{ id: 'm1', name: '옷장', assets: [['드레스', 'assets/dress.png', 'png']] }, null, { id: 'm2', name: '글만 있는 모듈' }, { id: 'm3', name: ' ', assets: [['모자', 'assets/hat.png', 'png']] }])
        expect(told(sources)).toEqual(['face 캐릭터 이미지: 대표 이미지, 아이콘 2', 'emotion 감정 이미지: 웃음, 울음', 'extra 추가 에셋: 거리, 노래', 'module:m1 옷장: 드레스', 'module:m3 (이름 없음): 모자'])
        expect(sources.flatMap((source) => source.assets).filter((asset) => asset.kind !== 'picture').map((asset) => asset.name)).toEqual(['노래'])
        const keys = sources.flatMap((source) => source.assets.map((asset) => asset.key))
        expect(new Set(keys).size).toBe(keys.length)
    })

    it('a card its maker closed shows nothing of its own, only the modules', () => {
        expect(told(sideSources({ ...bot, license: 'private' }, [{ id: 'm1', name: '옷장', assets: [['드레스', 'assets/dress.png', 'png']] }]))).toEqual(['module:m1 옷장: 드레스'])
        for (const nothing of [undefined, null, {}]) expect(sideSources(nothing, [])).toEqual([])
    })

    it('source by source, each with its name over its first group; a search leaves out what has no match', () => {
        const sources = sideSources(bot, [{ id: 'm1', name: '옷장', assets: ['Ichigo_summer dress', 'Ichigo_winter coat', 'Ichigo_school', 'hat'].map((name) => [name, `assets/${name}.png`, 'png']) }])
        const all = sideSections(sources, '')
        expect(all.map((section) => `${section.opens ? section.source.name + ' ' + section.sourceTotal + ' / ' : ''}${section.head}: ${section.items.length}${section.alone ? '' : ' of more'}`)).toEqual([
            '캐릭터 이미지 2 / : 2', '감정 이미지 2 / : 2', '추가 에셋 1 / : 1', '옷장 4 / Ichigo: 3 of more', ': 1 of more',
        ])
        expect(sideSections(sources, 'coat').map((section) => section.items.map((item) => item.asset.name))).toEqual([['Ichigo_winter coat']])
    })
    it('odd names never give two groups the same title, lose nothing, and never leave a picture without a name', () => {
        const many = (names: string[]) => sideSections(sideSources({ additionalAssets: names.map((name, at) => [name, `assets/${at}.png`, 'png']) }, []), '')
        expect(many(['__웃음', '__화남', '__울음', '아주아주 긴 이름의 그림 하나']).map((section) => section.head)).toEqual([''])
        const parts = ['_', '__', ' ', '-', 'a', 'A', 'Kurosaki', '웃음', '.png', ':', '아주아주긴이름이름', '1', '']
        let seed = 7
        const next = (most: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % most }
        for (let round = 0; round < 4000; round++) {
            const names = Array.from({ length: 1 + next(9) }, () => Array.from({ length: 1 + next(5) }, () => parts[next(parts.length)]).join(''))
            const sections = many(names)
            const titles = sections.map((section) => section.head)
            if (new Set(titles).size !== titles.length || sections.reduce((sum, section) => sum + section.items.length, 0) !== names.length || sections.some((section) => section.items.some((item) => !item.label))) throw new Error(JSON.stringify(names))
        }
    })
})
