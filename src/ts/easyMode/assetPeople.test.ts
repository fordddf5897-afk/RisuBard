import { describe, expect, it } from 'vitest'
import { cleanEdits, isEdited, joinedAgain, mergedInto, peopleArrow, peopleOf, renamed, sortPeople, splitUp, takenOut, type PeopleEdits } from './assetPeople'
import { sideAssets } from './sideAssets'

const of = (...names: string[]) => sideAssets(names.map((name, at) => [name, `assets/${at}.png`, 'png']))
const each = (people: string[], shows = ['웃음', '화남', '슬픔'], gap = '_') => people.flatMap((name) => shows.map((what) => `${name}${gap}${what}`))
const told = (names: string[], edits: PeopleEdits = {}) => peopleOf(of(...names), edits).map((one) => `${one.name} ${one.count}`)

describe('whose pictures they are, read from the names (g57)', () => {
    it('two of the same surname are two', () => {
        expect(told(each(['Kurosaki Ichigo', 'Kurosaki Karin', 'Inoue Orihime']))).toEqual(['Kurosaki Ichigo 3', 'Kurosaki Karin 3', 'Inoue Orihime 3'])
        expect(told(each(['Kurosaki Ichigo', 'Kurosaki Karin'], ['1', '2'], ' - '))).toEqual(['Kurosaki Ichigo 2', 'Kurosaki Karin 2'])
        expect(told(['Kurosaki Ichigo (1)', 'Kurosaki Ichigo (2)', 'Kurosaki Karin (1).png', 'Kurosaki Karin (2).PNG'])).toEqual(['Kurosaki Ichigo 2', 'Kurosaki Karin 2'])
    })
    it('also when the whole name is written with one kind of gap, if others are seen doing the same', () => {
        expect(told(each(['kurosaki_ichigo', 'kurosaki_karin', 'inoue_orihime'], ['angry', 'smile']))).toEqual(['kurosaki_ichigo 2', 'kurosaki_karin 2', 'inoue 2'])
        expect(told(each(['Kurosaki Ichigo', 'Kurosaki Karin', 'Ellen'], ['angry', 'smile'], ' '))).toEqual(['Kurosaki Ichigo 2', 'Kurosaki Karin 2', 'Ellen 2'])
    })
    it('what a picture shows is not taken for a name', () => {
        expect(told(['엘렌_웃음_1', '엘렌_웃음_2', '엘렌_화남_1', '엘렌_화남_2', '미카_웃음_1', '미카_웃음_2'])).toEqual(['엘렌 4', '미카 2'])
        // (one character alone in several clothes)
        expect(told(['엘렌_교복_웃음', '엘렌_교복_화남', '엘렌_사복_웃음', '엘렌_사복_화남'])).toEqual(['엘렌 4'])
    })
    it('short names, names that end in a number, and capitals', () => {
        expect(told(each(['엘렌', '미카']))).toEqual(['엘렌 3', '미카 3'])
        expect(told(['bg1', 'bg2', 'BG_3', 'title'])).toEqual(['bg 3', '그 밖 1'])
        expect(told(['Ichigo_a', 'ichigo_b', 'ICHIGO-c'])).toEqual(['Ichigo 3'])
        expect(told(['엘렌', '엘렌_웃음'])).toEqual(['엘렌 2'])
    })
    it('two words known to be one name are one name everywhere', () => {
        expect(told(['Kurosaki Ichigo_angry', 'Kurosaki Ichigo_sad', 'Kurosaki Ichigo 2', 'Kurosaki Ichigo', 'kurosaki_ichigo_smile'])).toEqual(['Kurosaki Ichigo 5'])
    })
    it('what stands alone, or has no gap to read a name by, belongs to nobody and stands last', () => {
        expect(told(['비 오는 거리', '엘렌웃음', ...each(['미카']), '주제'])).toEqual(['미카 3', '그 밖 3'])
        expect(told(['비 오는 거리', '비 오는 밤'])).toEqual(['비 오는 2'])
        expect(told([])).toEqual([])
    })
    it('under each picture stands what differs, never nothing', () => {
        const [one] = peopleOf(of('Kurosaki Ichigo_웃음.png', 'Kurosaki Ichigo_팔짱 1', 'Kurosaki Ichigo'))
        expect(one.parts.map((part) => part.items.map((item) => item.label))).toEqual([['웃음', '팔짱 1', 'Kurosaki Ichigo']])
        expect(peopleOf(of('비 오는 거리', '비 오는 밤'))[0].parts[0].items.map((item) => item.label)).toEqual(['거리', '밤'])
    })
})

describe('the list as the user changed it (g57)', () => {
    const names = [...each(['Kurosaki Ichigo', '이치고', 'female']), '거리']
    it('another name is shown; the assets are the same ones with the names they had', () => {
        const edits = renamed({}, 'kurosaki ichigo', ' 쿠로사키  이치고 ', 'Kurosaki Ichigo')
        const people = peopleOf(of(...names), edits)
        expect(people.map((one) => one.name)).toEqual(['쿠로사키 이치고', '이치고', 'female', '그 밖'])
        expect(people[0]).toMatchObject({ read: 'Kurosaki Ichigo', renamed: true })
        expect(people[0].parts[0].items.map((item) => item.asset.name)).toEqual(['Kurosaki Ichigo_웃음', 'Kurosaki Ichigo_화남', 'Kurosaki Ichigo_슬픔'])
        // (the name that was read, or none: as it was)
        for (const back of ['Kurosaki Ichigo', '', '   ']) expect(renamed(edits, 'kurosaki ichigo', back, 'Kurosaki Ichigo')).toEqual({})
    })
    it('two are put together, and taken apart again', () => {
        const edits = mergedInto({}, '이치고', 'kurosaki ichigo')
        const people = peopleOf(of(...names), edits)
        expect(people.map((one) => `${one.name} ${one.count}`)).toEqual(['Kurosaki Ichigo 6', 'female 3', '그 밖 1'])
        expect(people[0].merged).toEqual([{ key: '이치고', name: '이치고', count: 3 }])
        expect(people[0].parts.map((part) => `${part.head}: ${part.items.length}`)).toEqual(['Kurosaki Ichigo: 3', '이치고: 3'])
        expect(takenOut(edits, '이치고')).toEqual({})
    })
    it('one that is nobody goes to the rest', () => {
        const people = peopleOf(of(...names), mergedInto({}, 'female', ''))
        expect(people.map((one) => `${one.name} ${one.count}`)).toEqual(['Kurosaki Ichigo 3', '이치고 3', '그 밖 4'])
        expect(people[2].merged).toEqual([{ key: 'female', name: 'female', count: 3 }])
        expect(people[2].parts.map((part) => part.head)).toEqual(['', 'female'])
    })
    it('put into one that was itself put into a third, into each other, or into one that is gone: nothing gets lost', () => {
        expect(told(names, { into: { female: '이치고', 이치고: 'kurosaki ichigo' } })).toEqual(['Kurosaki Ichigo 9', '그 밖 1'])
        expect(told(names, { into: { female: '이치고', 이치고: 'female' } })).toEqual(['Kurosaki Ichigo 3', '이치고 3', 'female 3', '그 밖 1'])
        expect(told(names, { into: { female: '없는 사람' } })).toEqual(['Kurosaki Ichigo 3', '이치고 3', 'female 3', '그 밖 1'])
        // (the screen never makes the second of these: what is put into another stands on its own from then on)
        expect(mergedInto({ into: { female: '이치고' } }, '이치고', 'female')).toEqual({ into: { 이치고: 'female' } })
    })
    it('one is read a word further, also twice, and put back', () => {
        const all = [...each(['kurosaki_ichigo', 'kurosaki_karin'], ['angry', 'smile']), 'kurosaki_house']
        expect(told(all)).toEqual(['kurosaki 5'])
        expect(peopleOf(of(...all))[0]).toMatchObject({ canSplit: true, from: '' })
        const edits = splitUp({}, 'kurosaki')
        const people = peopleOf(of(...all), edits)
        expect(people.map((one) => `${one.name} ${one.count}`)).toEqual(['kurosaki_ichigo 2', 'kurosaki_karin 2', '그 밖 1'])
        expect(people[0]).toMatchObject({ key: 'kurosaki ichigo', from: 'kurosaki', canSplit: false })
        expect(joinedAgain(edits, 'kurosaki')).toEqual({})
        expect(told(each(['female_Kurosaki Ichigo', 'female_Kurosaki Karin', 'female_Inoue Orihime']), { split: ['female'] })).toEqual(['female_Kurosaki Ichigo 3', 'female_Kurosaki Karin 3', 'female_Inoue Orihime 3'])
        const deep = each(['a_b_c', 'a_b_d', 'a_e_f'], ['x1', 'y1'])
        expect(told(deep, { split: ['a', 'a b'] })).toEqual(['a_b_c 2', 'a_b_d 2', 'a_e 2'])
    })
    it('what is changed holds on when assets are added', () => {
        const edits = renamed(mergedInto({}, 'female', ''), 'kurosaki ichigo', '이치고 씨', 'Kurosaki Ichigo')
        expect(told([...names, 'Kurosaki Ichigo_놀람', 'female_놀람', ...each(['Inoue Orihime'])], edits)).toEqual(['이치고 씨 4', '이치고 3', 'Inoue Orihime 3', '그 밖 5'])
    })
    it('keeps only what is well formed of what was read', () => {
        for (const bad of [null, [], 3, 'x', { names: [], into: 3, split: 'a' }, { names: { a: 3, b: ' ' }, into: { a: 'a', b: null }, split: [3, ''] }]) expect(cleanEdits(bad)).toEqual({})
        expect(cleanEdits({ names: { constructor: '이름\n둘' }, into: { a: '' }, split: ['b', 'b'], other: 1 })).toEqual({ names: { constructor: '이름 둘' }, into: { a: '' }, split: ['b'] })
        expect(isEdited({})).toBe(false); expect(isEdited({ split: ['b'] })).toBe(true)
        expect(cleanEdits(JSON.parse('{"names":{"__proto__":"x"},"into":{"__proto__":""}}'))).toEqual(JSON.parse('{"names":{"__proto__":"x"},"into":{"__proto__":""}}'))
        expect(renamed({}, 'a', 'ㄱ'.repeat(200), 'a').names?.a.length).toBe(80)
    })
})

describe('the order of the list (g57)', () => {
    const people = peopleOf(of(...each(['다솜'], ['1', '2', '3']), ...each(['가온']), ...each(['Bella'], ['a', 'b', 'c', 'd']), ...each(['나래'], ['1', '2']), 'x'))
    const order = (...how: Parameters<typeof sortPeople> extends [unknown, ...infer Rest] ? Rest : never) => sortPeople(people, ...how).map((one) => one.name).join()
    it('as they come, by name, by how many; pressed again the other way round; the rest always last', () => {
        expect(order('base', false)).toBe('다솜,가온,Bella,나래,그 밖'); expect(order('base', true)).toBe('나래,Bella,가온,다솜,그 밖')
        expect(order('name', false).endsWith('그 밖')).toBe(true)
        expect(order('name', false).split(',').slice(0, 4).reverse().join()).toBe(order('name', true).split(',').slice(0, 4).join())
        expect(order('name', false).replace('Bella,', '')).toBe('가온,나래,다솜,그 밖')
        expect(order('count', false)).toBe('Bella,다솜,가온,나래,그 밖'); expect(order('count', true)).toBe('나래,가온,다솜,Bella,그 밖')
        expect([peopleArrow('name', false), peopleArrow('name', true), peopleArrow('count', false), peopleArrow('count', true)].join('')).toBe('▲▼▼▲')
    })
    it('by the name that is shown, not the one that was read', () => {
        expect(sortPeople(peopleOf(of(...each(['가온', '나래'])), { names: { 가온: '하늘' } }), 'name', false).map((one) => one.name)).toEqual(['나래', '하늘'])
    })
})

it('odd names and any changes: every asset is there exactly once, with words under it (g57)', () => {
    const parts = ['_', '__', ' ', '-', 'a', 'A', 'b', 'Kurosaki', 'Ichigo', '웃음', '.png', '(', ')', ':', '1', '2', '']
    let seed = 11
    const next = (most: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % most }
    for (let round = 0; round < 6000; round++) {
        const names = Array.from({ length: 1 + next(12) }, () => Array.from({ length: 1 + next(6) }, () => parts[next(parts.length)]).join('') || 'x')
        const assets = of(...names)
        let edits: PeopleEdits = {}
        for (let step = 0; step < 4; step++) {
            const people = peopleOf(assets, edits)
            const all = people.flatMap((one) => one.parts.flatMap((part) => part.items))
            const fine = all.length === assets.length && new Set(all.map((item) => item.asset.key)).size === assets.length && all.every((item) => item.label.trim())
                && people.every((one) => one.name.trim() && one.count === one.parts.reduce((sum, part) => sum + part.items.length, 0)) && new Set(people.map((one) => one.key)).size === people.length
            if (!fine) throw new Error(JSON.stringify({ names, edits }))
            const one = people[next(people.length)]; const other = people[next(people.length)]
            if (!one.key) continue
            edits = [() => renamed(edits, one.key, '새 이름', one.read), () => (other.key === one.key ? edits : mergedInto(edits, one.key, other.key)), () => splitUp(edits, one.key), () => mergedInto(edits, one.key, '')][next(4)]()
        }
    }
})
