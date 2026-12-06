import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { cleanMaker, knownMakers, makersLine, makersOf, planMakers, withMakers, type MakersChange } from './makers'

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
})

describe('in the home', () => {
    it('finds works by their makers and sorts by them, works without a value last (also when turned round)', async () => {
        const { flipWorks, matchesQuery, sortWorks, toEasyWork } = await import('./works')
        const make = (name: string, community: string, realm: string) => toEasyWork({ chaId: name, name, extentions: community || realm ? { bangjuMakers: { community, realm } } : undefined }, 0)
        const works = [make('다', '', 'kim'), make('가', 'gil', ''), make('나', '', 'ahn'), make('라', 'gil', 'kim'), make('마', '', '')]
        expect(works[3].makers).toEqual({ community: 'gil', realm: 'kim' })
        expect(matchesQuery(works[0], 'KIM')).toBe(true)
        expect(matchesQuery(works[1], 'gil')).toBe(true)
        expect(matchesQuery(works[4], 'gil')).toBe(false)
        const byRealm = sortWorks(works, 'realm')
        expect(byRealm.map((work) => work.name).join('')).toBe('나다라가마')
        expect(flipWorks(byRealm, 'realm').map((work) => work.name).join('')).toBe('라다나가마')
        expect(sortWorks(works, 'community').map((work) => work.name).join('')).toBe('가라나다마')
        expect(flipWorks(sortWorks(works, 'name'), 'name').map((work) => work.name).join('')).toBe('마라다나가')
    })
})
