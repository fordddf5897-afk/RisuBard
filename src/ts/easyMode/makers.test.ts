import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { cleanMaker, knownMakers, knownPairs, makersLine, makersOf, pairFills, pairFor, pairOf, planMakers, withMakers, type MakersChange } from './makers'

const server = createRequire(import.meta.url)('../../../server/node/bangju/makers.cjs')
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

describe('the two values', () => {
    it('reads them from the bot, trimmed, and gives blanks where there is none', () => {
        expect(makersOf({ extentions: { bangjuMakers: { community: '  커뮤  길동 ', realm: 'kim' } } })).toEqual({ community: '커뮤 길동', realm: 'kim' })
        expect(makersOf({ extentions: { bangju: { base: 'site' } } })).toEqual({ community: '', realm: '' })
        expect(makersOf(null)).toEqual({ community: '', realm: '' })
        expect(makersOf({ extentions: { bangjuMakers: ['x'] as unknown as Record<string, unknown> } })).toEqual({ community: '', realm: '' })
    })
    it('writes them without touching the rest; an empty pair leaves no trace', () => {
        expect(withMakers({ bangju: { base: 'site' } }, { community: 'a', realm: '' })).toEqual({ bangju: { base: 'site' }, bangjuMakers: { community: 'a' } })
        expect(withMakers({ bangju: 1, bangjuMakers: { community: 'a' } }, { community: '', realm: '' })).toEqual({ bangju: 1 })
        expect(withMakers(undefined, { realm: ' r ' })).toEqual({ bangjuMakers: { realm: 'r' } })
    })
    it('lists what was written, most used first, and makes one line of a pair', () => {
        expect(knownMakers([{ community: 'a', realm: 'x' }, { community: 'b', realm: 'x' }, { community: 'a', realm: '' }], 'community')).toEqual([{ tag: 'a', count: 2 }, { tag: 'b', count: 1 }])
        expect(makersLine({ community: 'c', realm: 'r' })).toBe('Realm r · 커뮤 c')
        expect(makersLine({ community: '', realm: '' })).toBe('')
        expect(cleanMaker(3)).toBe('')
    })
})

describe('the same answers as the server', () => {
    const cards = [
        { name: 'plain', tags: ['판타지', '길동', ' #kim '] },
        { name: 'has both', tags: ['길동'], extentions: { bangjuMakers: { community: '영희', realm: 'lee' }, other: 1 } },
        { name: 'site', tags: ['길동', '일상'], extentions: { bangju: { base: 'site', site: { genre: '일상', tags: ['길동'] } } } },
        { name: 'no tags' },
        { name: 'same already', tags: ['길동'], extentions: { bangjuMakers: { community: '길동' } } },
        { name: 'realm only', tags: ['영희'], extentions: { bangjuMakers: { realm: 'lee' } } },
        { name: 'community only', extentions: { bangjuMakers: { community: '영희' } } },
        { name: 'other realm', tags: ['길동'], extentions: { bangjuMakers: { realm: 'park' } } },
    ]
    const changes: MakersChange[] = [
        { set: { community: ' 새  이름 ' } },
        { set: { realm: '' } },
        { set: { community: '', realm: '' } },
        { set: { community: '영희', realm: 'lee' } },
        { fromTag: { tag: '길동', kind: 'community', drop: false }, overwrite: false },
        { fromTag: { tag: '길동', kind: 'community', drop: true }, overwrite: false },
        { fromTag: { tag: '길동', kind: 'realm', drop: true }, overwrite: true },
        { fromTag: { tag: '#kim', kind: 'realm', drop: false }, overwrite: false },
        { fromTag: { tag: '없는 태그', kind: 'realm', drop: true }, overwrite: true },
        // pairs: a bot that ends with one id of a pair and an empty box beside it gets the other id
        { pairs: { toCommunity: { lee: '영희' } } },
        { pairs: { toRealm: { '영희': 'lee', '길동': 'kim' }, toCommunity: { lee: '영희', kim: '길동' } } },
        { set: { realm: 'lee' }, pairs: { toCommunity: { lee: '영희' } } },
        { set: { community: '영희' }, pairs: { toRealm: { '영희': ' lee ' } } },
        { set: { community: '' }, pairs: { toRealm: { '길동': 'kim' }, toCommunity: { kim: '길동' } } },
        { fromTag: { tag: '길동', kind: 'community', drop: true }, overwrite: false, pairs: { toRealm: { '길동': 'kim' } } },
        { fromTag: { tag: '영희', kind: 'community', drop: false }, overwrite: false, pairs: { toRealm: { '영희': 'lee' } } },
        // only one way is known: the other way fills nothing
        { set: { realm: 'kim' }, pairs: { toRealm: { '길동': 'kim' } } },
    ]
    for (const change of changes) {
        it(JSON.stringify(change), () => {
            for (const card of cards) {
                const theirs = copy(card)
                const answer = server.editCard(theirs, server.requested(copy(change)))
                const plan = planMakers(card, change)
                expect({ name: card.name, changed: plan.changed, kept: plan.kept }).toEqual({ name: card.name, changed: answer.changed, kept: answer.kept === true })
                if (!answer.changed) continue
                // what the app would write: the values, and (when asked) the tag taken out
                expect(plan.makers).toEqual(server.makersOf(theirs))
                expect(withMakers(card.extentions as Record<string, unknown> | undefined, plan.makers)[`bangjuMakers`]).toEqual(theirs.extentions?.bangjuMakers)
                const tagGone = !(theirs.tags ?? []).some((tag: string) => tag.trim().replace(/^#+/, '').trim() === plan.dropTag)
                expect(plan.dropTag === null || tagGone).toBe(true)
                expect(plan.dropTag !== null).toBe((card.tags ?? []).length !== (theirs.tags ?? []).length)
            }
        })
    }
    it('refuses what makes no sense', () => {
        for (const bad of [null, {}, { set: {} }, { set: { realm: 'x'.repeat(61) } }, { fromTag: { tag: '', kind: 'realm' } }, { fromTag: { tag: 'x', kind: 'other' } }]) {
            expect(() => server.requested(bad)).toThrow()
        }
    })
    it('refuses pairs that make no sense: a pair with one id, something that is no list of pairs, one id with two partners', () => {
        for (const bad of [
            { pairs: {} }, { pairs: 'x' }, { pairs: [] }, { pairs: { toRealm: 'x' } }, { pairs: { toRealm: { a: '' } } }, { pairs: { toCommunity: { '': 'b' } } },
            { pairs: { toRealm: { a: 'b', ' a ': 'c' } } },
            { set: { realm: 'a' }, pairs: { toCommunity: { a: 'x'.repeat(61) } } },
        ]) expect(() => server.requested(bad)).toThrow()
        // the same pair spelled twice is one pair
        expect(JSON.parse(JSON.stringify(server.requested({ pairs: { toRealm: { a: 'b', ' a ': 'b' } } })))).toEqual({ pairs: { toRealm: { a: 'b' } } })
    })
    it('pairs sent beside a change go only to the bots that change wrote into; sent alone, to every bot named', () => {
        const pairs = { toRealm: { '영희': 'lee' }, toCommunity: { lee: '영희' } }
        const bystander = { name: 'bystander', tags: ['다른태그'], extentions: { bangjuMakers: { community: '영희' } } }
        const carrier = { name: 'carrier', tags: ['lee'] }
        const moved: MakersChange = { fromTag: { tag: 'lee', kind: 'realm', drop: false }, overwrite: false, pairs }
        // the bot that carries the tag gets both; a bot that only happens to hold one id of the pair is left alone
        expect(planMakers(carrier, moved)).toMatchObject({ changed: true, makers: { realm: 'lee', community: '영희' } })
        expect(planMakers(bystander, moved)).toMatchObject({ changed: false, makers: { realm: '', community: '영희' } })
        expect(server.editCard(copy(bystander), server.requested(copy(moved)))).toMatchObject({ changed: false })
        expect(server.editCard(copy(bystander), server.requested({ realmOf: { other: 'lee' }, pairs }), 'this-bot')).toMatchObject({ changed: false })
        const named = copy({ name: 'named', extentions: {} })
        expect(server.editCard(named, server.requested({ realmOf: { 'this-bot': 'lee' }, pairs }), 'this-bot')).toMatchObject({ changed: true })
        expect(server.makersOf(named)).toEqual({ realm: 'lee', community: '영희' })
        // alone, the same pairs do fill it
        expect(planMakers(bystander, { pairs })).toMatchObject({ changed: true, makers: { realm: 'lee', community: '영희' } })
        expect(server.editCard(copy(bystander), server.requested({ pairs }))).toMatchObject({ changed: true })
    })
    it('an id named like a built-in property is an id like any other', () => {
        const odd = { extentions: { bangjuMakers: { community: 'constructor' } } }
        expect(planMakers(odd, { pairs: { toRealm: { '영희': 'lee' } } })).toMatchObject({ changed: false, makers: { realm: '' } })
        expect(server.editCard(copy(odd), server.requested({ pairs: { toRealm: { '영희': 'lee' } } }))).toMatchObject({ changed: false })
        expect(planMakers(odd, { pairs: { toRealm: { constructor: 'lee' } } })).toMatchObject({ changed: true, makers: { realm: 'lee' } })
        expect(server.editCard(copy(odd), server.requested({ pairs: { toRealm: { constructor: 'lee' } } }))).toMatchObject({ changed: true })
    })
    it('a pair never writes over a value, and an emptied box is not filled again by pairs that were not sent', () => {
        const both = { extentions: { bangjuMakers: { realm: 'lee', community: '다른값' } } }
        expect(planMakers(both, { pairs: { toCommunity: { lee: '영희' } } })).toMatchObject({ changed: false, makers: { realm: 'lee', community: '다른값' } })
        expect(planMakers(both, { set: { community: '' } })).toMatchObject({ changed: true, makers: { realm: 'lee', community: '' } })
    })
})

describe('pairs learned from the bots', () => {
    const all = [
        { realm: 'lee', community: '영희' }, { realm: 'lee', community: '영희' }, { realm: 'lee', community: '' },
        // kim is written with two community ids: from kim the community id is not known; from each of them, kim is
        { realm: 'kim', community: '길동' }, { realm: 'kim', community: '길똥' },
        // two Realm ids share one community id: from 철수 the Realm id is not known; from each of them, 철수 is
        { realm: 'park', community: '철수' }, { realm: 'bak', community: '철수' },
        { realm: 'solo', community: '' }, { realm: '', community: '혼자' }, { realm: 'choi', community: '민수' },
    ]
    it('keeps, each way, only an id that goes with exactly one other — the same as the server', () => {
        const pairs = knownPairs(all)
        expect({ ...pairs.toRealm }).toEqual({ '영희': 'lee', '길동': 'kim', '길똥': 'kim', '민수': 'choi' })
        expect({ ...pairs.toCommunity }).toEqual({ lee: '영희', park: '철수', bak: '철수', choi: '민수' })
        expect(JSON.parse(JSON.stringify(server.knownPairs(all)))).toEqual(JSON.parse(JSON.stringify(pairs)))
        expect(JSON.parse(JSON.stringify(knownPairs([])))).toEqual({ toRealm: {}, toCommunity: {} })
    })
    it('finds the partner of an id, the pair to send with a change, and the bots a set of pairs would fill', () => {
        const pairs = knownPairs(all)
        expect(pairOf(pairs, 'realm', ' lee ')).toBe('영희')
        expect(pairOf(pairs, 'community', '민수')).toBe('choi')
        expect(pairOf(pairs, 'community', '길동')).toBe('kim')
        expect(pairOf(pairs, 'realm', 'kim')).toBe('')
        expect(pairOf(pairs, 'community', '철수')).toBe('')
        expect(pairOf(pairs, 'realm', '')).toBe('')
        expect(pairOf(pairs, 'realm', 'constructor')).toBe('')
        expect(pairFor(pairs, 'community', '길동')).toEqual({ toRealm: { '길동': 'kim' } })
        expect(pairFor(pairs, 'realm', 'lee')).toEqual({ toCommunity: { lee: '영희' } })
        expect(pairFor(pairs, 'realm', 'kim')).toBeUndefined()
        const works = all.map((makers, index) => ({ id: index, makers }))
        expect(pairFills(works, pairs).map((fill) => [fill.work.id, fill.from, fill.id, fill.fill])).toEqual([[2, 'realm', 'lee', '영희']])
        expect(pairFills([{ makers: { realm: '', community: '길똥' } }, { makers: { realm: 'kim', community: '' } }], pairs).map((fill) => [fill.from, fill.fill])).toEqual([['community', 'kim']])
    })
})
