import { describe, expect, it } from 'vitest'
import { groupCounts, orderByTags, orderWorks } from './workOrder'
import { formatBytes, sizeOfCharacter, utf8Length } from './workSize'
import type { EasyWork } from './works'

const work = (name: string, tags: string[], extra: Partial<EasyWork> = {}): EasyWork => ({ index: 0, chaId: name, name, subtitle: '', tags, image: '', creator: '', makers: { community: '', realm: '' }, lastInteraction: 0, createdAt: 0, chatCount: 0, siteBased: false, ...extra })
const names = (works: EasyWork[]) => works.map((item) => item.name).join(',')

describe('putting works with similar tags next to each other', () => {
    // female is on 4 works, fantasy on 3, male on 2, school on 1
    const works = [
        work('가', ['male', 'fantasy']),
        work('나', ['female']),
        work('다', []),
        work('라', ['fantasy', 'female']),
        work('마', ['school', 'female']),
        work('바', ['#female ', 'fantasy']),
        work('사', ['male']),
    ]

    it('groups by the most used tag a work has, then by its next tags', () => {
        const { works: ordered, lead } = orderByTags(works)
        // female group: alone first, then female+fantasy (two of them, by name), then female+school; then fantasy+male; then male; untagged last
        expect(names(ordered)).toBe('나,라,바,마,가,사,다')
        expect([...ordered.map((item) => lead.get(item.chaId))]).toEqual(['female', 'female', 'female', 'female', 'fantasy', 'male', ''])
    })

    it('counts each group for its heading', () => {
        const { works: ordered, lead } = orderByTags(works)
        expect(Object.fromEntries(groupCounts(ordered, lead))).toEqual({ female: 4, fantasy: 1, male: 1, '': 1 })
    })

    it('does not change the list it was given, and handles no works', () => {
        const before = names(works)
        orderByTags(works)
        expect(names(works)).toBe(before)
        expect(orderByTags([]).works).toEqual([])
    })
})

describe('the orders of a work list', () => {
    const works = [work('다', ['b'], { createdAt: 3, lastInteraction: 1 }), work('가', ['a', 'b'], { createdAt: 1, lastInteraction: 3 }), work('나', [], { createdAt: 2, lastInteraction: 2 })]
    const sizes = new Map([['가', 100], ['나', 300], ['다', 200]])

    it('name, newest, recent, size and tags, each of which can be flipped', () => {
        expect(names(orderWorks(works, 'name').works)).toBe('가,나,다')
        expect(names(orderWorks(works, 'name', { flipped: true }).works)).toBe('다,나,가')
        expect(names(orderWorks(works, 'new').works)).toBe('다,나,가')
        expect(names(orderWorks(works, 'recent').works)).toBe('가,나,다')
        expect(names(orderWorks(works, 'size', { sizes }).works)).toBe('나,다,가')
        expect(names(orderWorks(works, 'size', { sizes, flipped: true }).works)).toBe('가,다,나')
        const tagged = orderWorks(works, 'tags')
        expect(names(tagged.works)).toBe('다,가,나')
        expect(tagged.lead?.get('가')).toBe('b')
        expect(names(orderWorks(works, 'tags', { flipped: true }).works)).toBe('나,가,다')
        expect(orderWorks(works, 'name').lead).toBe(null)
    })

    it('size order without sizes falls back to the name', () => {
        expect(names(orderWorks(works, 'size').works)).toBe('가,나,다')
    })
})

describe('the size of a work', () => {
    it('counts UTF-8 bytes', () => {
        expect(utf8Length('abc')).toBe(3)
        expect(utf8Length('가나')).toBe(6)
        expect(utf8Length('é')).toBe(2)
        expect(utf8Length('😀')).toBe(4)
        expect(utf8Length('')).toBe(0)
    })

    it('is the bot without its conversations', () => {
        const bot = { name: '봇', desc: 'x'.repeat(1000), chats: [{ message: [{ data: 'y'.repeat(50000) }] }] }
        const size = sizeOfCharacter(bot)
        expect(size).toBeGreaterThan(1000)
        expect(size).toBeLessThan(1100)
        expect(sizeOfCharacter({ ...bot, chats: [] })).toBe(size)
        expect(sizeOfCharacter(null)).toBe(0)
    })

    it('is written the way the other screens write sizes', () => {
        expect(formatBytes(0)).toBe('0B')
        expect(formatBytes(900)).toBe('900B')
        expect(formatBytes(250880)).toBe('245KB')
        expect(formatBytes(1887436)).toBe('1.8MB')
        expect(formatBytes(209715200)).toBe('200MB')
    })
})
