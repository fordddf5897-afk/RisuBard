import { describe, expect, test } from 'vitest'
import {
    NAME_SKIP_LIMIT, judgeFinds, nameFindSummary, nameFindTargets, notesKey, readRealmCards, readSkipped, realmPageUrl, realmPictureUrl, realmSearchAsk, sameText, writeSkipped,
} from './realmNameFind'
import { MAKERS_KEY } from './makers'

const card = (id: string, name: string, author: string, desc = '') => ({ id, name, authorname: author, desc, img: `${id}.png` })
const notes = notesKey('  숲속의 마법사   이야기입니다.\n처음 만나는 사람에게도 친절합니다. ')

describe('finding a bot in use on Realm by its name', () => {
    test('which bots are looked up: in use, no Realm number, no Realm id written, a name worth searching, not passed over before', () => {
        const characters = [
            { chaId: 'a', name: '숲의 마법사', creatorNotes: '  소개   글 ' },
            { chaId: 'b', name: '번호 있는 봇', realmId: '123' },
            { chaId: 'c', name: '받은 봇', extentions: { risuRealmImportId: '77' } },
            { chaId: 'd', name: '적어 둔 봇', extentions: { [MAKERS_KEY]: { realm: 'someone', community: '' } } },
            { chaId: 'e', name: '커뮤만 적힌 봇', extentions: { [MAKERS_KEY]: { realm: '', community: 'cc' } } },
            { chaId: 'f', name: '모임', type: 'group' },
            { chaId: 'g', name: '휴지통', trashTime: 5 },
            { chaId: 'h', name: ' A ' },
            { chaId: 'i', name: '넘긴 봇' },
            null,
            { name: '아이디 없는 봇' },
        ]
        expect(nameFindTargets(characters, new Set(['i']))).toEqual([
            { chaId: 'a', name: '숲의 마법사', notes: '소개 글' },
            { chaId: 'e', name: '커뮤만 적힌 봇', notes: '' },
        ])
        expect(nameFindTargets(characters, new Set()).map((target) => target.chaId)).toEqual(['a', 'e', 'i'])
    })

    test('only the name goes to Realm, asked the way the app\'s own search asks', () => {
        expect(realmSearchAsk('  숲의   마법사 ', true)).toBe('search==숲의 마법사 __shared&&page==0&&nsfw==true&&sort==recommended&&web==other')
        // a name cannot add to the question
        expect(realmSearchAsk('a&&nsfw==true==b', false)).toBe('search==a nsfw true b __shared&&page==0&&nsfw==false&&sort==recommended&&web==other')
    })

    test('Realm\'s answer: a list or a list under "cards"; what is not a work is left out', () => {
        const good = card('1', 'A', 'x')
        expect(readRealmCards([good, null, { name: 'no id' }, { id: 'no name' }, 'x'])).toEqual([good])
        expect(readRealmCards({ cards: [good] })).toEqual([good])
        expect(readRealmCards({ error: 'x' })).toEqual([])
        expect(readRealmCards(undefined)).toEqual([])
    })

    test('names are the same when only case and spacing differ; nothing else counts as the same', () => {
        expect(sameText('  The  FOREST\nWizard ')).toBe('the forest wizard')
        expect(judgeFinds('The Forest  Wizard', [card('1', 'the forest wizard', 'kim')], '')).toEqual({ kind: 'found', author: 'kim', sure: false, cardId: '1', img: '1.png' })
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사 2', 'kim'), card('2', '마법사', 'lee')], '')).toEqual({ kind: 'none' })
    })

    test('"sure" only when the description on Realm begins like the bot\'s creator notes, and both say enough', () => {
        const sure = judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim', '숲속의 마법사 이야기입니다. 처음 만나는 사람에게도 친절합니다. 그리고 더 긴 설명')], notes)
        expect(sure).toEqual({ kind: 'found', author: 'kim', sure: true, cardId: '1', img: '1.png' })
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim', '전혀 다른 설명이 길게 적혀 있습니다. 다른 작품입니다.')], notes)).toMatchObject({ kind: 'found', sure: false })
        // too short to tell
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim', '숲속의 마법사')], notesKey('숲속의 마법사'))).toMatchObject({ kind: 'found', sure: false })
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim', '')], notes)).toMatchObject({ kind: 'found', sure: false })
    })

    test('the same name by several people is passed over, unless the description fits the work of exactly one of them', () => {
        const fits = '숲속의 마법사 이야기입니다. 처음 만나는 사람에게도 친절합니다.'
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim'), card('2', '숲의 마법사', 'lee')], notes)).toEqual({ kind: 'many', authors: ['kim', 'lee'] })
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim'), card('2', '숲의 마법사', 'lee', fits)], notes)).toEqual({ kind: 'found', author: 'lee', sure: true, cardId: '2', img: '2.png' })
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim', fits), card('2', '숲의 마법사', 'lee', fits)], notes)).toEqual({ kind: 'many', authors: ['kim', 'lee'] })
        // two works of one person: that person
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', 'kim'), card('2', '숲의 마법사', 'kim')], notes)).toMatchObject({ kind: 'found', author: 'kim', cardId: '1' })
        // a work with no name behind "by", or one too long for the box, is no candidate
        expect(judgeFinds('숲의 마법사', [card('1', '숲의 마법사', ''), card('2', '숲의 마법사', 'x'.repeat(61))], notes)).toEqual({ kind: 'none' })
        expect(judgeFinds('숲의 마법사', [{ id: '3', name: '숲의 마법사', creatorName: '  park   lee ' }], notes)).toMatchObject({ kind: 'found', author: 'park lee', img: '' })
    })

    test('the passed-over bots are remembered as a list, the newest kept', () => {
        expect([...readSkipped('["a","b",3,null]')]).toEqual(['a', 'b'])
        expect(readSkipped('not json').size).toBe(0)
        expect(readSkipped('{"a":1}').size).toBe(0)
        expect(readSkipped(null).size).toBe(0)
        const many = new Set(Array.from({ length: NAME_SKIP_LIMIT + 10 }, (_, at) => `id${at}`))
        const stored = JSON.parse(writeSkipped(many)) as string[]
        expect([stored.length, stored[0], stored[stored.length - 1]]).toEqual([NAME_SKIP_LIMIT, 'id10', `id${NAME_SKIP_LIMIT + 9}`])
    })

    test('addresses and words', () => {
        expect(realmPictureUrl('abc/def 1.png')).toBe('/hub-proxy/resource/abc/def%201.png')
        expect(realmPictureUrl('')).toBe('')
        expect(realmPageUrl('a b/c')).toBe('https://realm.risuai.net/character/a%20b%2Fc')
        expect(nameFindSummary({ done: 5, found: 2, none: 2, many: 1 }, 'done')).toBe('이번에 찾아 본 작품 5개: 후보를 찾은 작품 2개, Realm에서 못 찾은 작품 2개, 같은 이름이 여럿이라 건너뛴 작품 1개. 체크한 것만 적습니다.')
        expect(nameFindSummary({ done: 1, found: 0, none: 1, many: 0 }, 'stopped')).toBe('멈췄습니다. 이번에 찾아 본 작품 1개: 후보를 찾은 작품 0개, Realm에서 못 찾은 작품 1개. 체크한 것만 적습니다.')
        expect(nameFindSummary({ done: 0, found: 0, none: 0, many: 0 }, 'unreachable').startsWith('Realm이 답하지 않거나 거절해서 멈췄습니다(연달아 세 번).')).toBe(true)
    })
})
