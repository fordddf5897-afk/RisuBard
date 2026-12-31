import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mergedInto, renamed, splitUp } from './assetPeople'

// refuse: another device writes just before. fails: what the write is answered with. lost: it is written, and only then `fails`. readLater: that answer waits for this.
const held = vi.hoisted(() => ({ file: null as unknown, etag: 0, refuse: 0, fails: null as unknown, lost: false, tried: 0, keys: new Set<string>(), readLater: null as Promise<void> | null }))
vi.mock('../storage/persistentKv', () => ({
    readPersistentJsonWithVersion: async (key: string) => {
        held.keys.add(key)
        const answer = { value: held.file === null ? null : structuredClone(held.file), etag: held.file === null ? null : String(held.etag) }
        const later = held.readLater; held.readLater = null
        await later
        return answer
    },
    writePersistentJson: async (key: string, value: unknown) => { held.keys.add(key); held.file = JSON.parse(JSON.stringify(value)); held.etag++ },
    writePersistentJsonConditional: async (key: string, value: unknown, etag: string) => {
        held.keys.add(key); held.tried++
        if (held.lost) { held.file = JSON.parse(JSON.stringify(value)); held.etag++ }
        if (held.fails) throw held.fails
        if (held.refuse > 0) { held.refuse--; held.file = { ...(held.file as object), 'bot:b': { split: ['x'] } }; held.etag++ }
        if (etag !== String(held.etag)) throw Object.assign(new Error('409'), { name: 'ConflictError' })
        held.file = JSON.parse(JSON.stringify(value)); held.etag++; return String(held.etag)
    },
}))

describe('what was changed in the picture lists is kept (g57)', () => {
    beforeEach(() => { vi.resetModules(); held.keys.clear(); Object.assign(held, { file: null, etag: 0, refuse: 0, fails: null, lost: false, tried: 0, readLater: null }) })
    it('at once on the screen, then in one small file of its own; nothing is written anywhere else', async () => {
        const kept = await import('./assetPeopleKept.svelte')
        await kept.loadPeopleEdits()
        const first = kept.changePeople('bot:a', (own) => renamed(own, 'ichigo', '이치고', 'Ichigo'))
        expect(kept.peopleEditsOf('bot:a')).toEqual({ names: { ichigo: '이치고' } })
        await first
        await kept.changePeople('bot:a', (own) => mergedInto(own, 'female', ''))
        await kept.changePeople('module:m', (own) => splitUp(own, 'kurosaki'))
        expect(held.file).toEqual({ 'bot:a': { names: { ichigo: '이치고' }, into: { female: '' } }, 'module:m': { split: ['kurosaki'] } })
        expect([...held.keys]).toEqual(['cache/bangju-asset-people.json'])
        // (all put back: nothing is left of it)
        await kept.changePeople('bot:a', () => ({}))
        expect(held.file).toEqual({ 'module:m': { split: ['kurosaki'] } })
        expect(kept.peopleEditsOf('constructor')).toEqual({})
    })
    it('two devices do not wipe out each other, and two changes one right after the other both stay', async () => {
        held.file = { 'bot:a': { names: { x: '엑스' } } }; held.etag = 1; held.refuse = 1
        const kept = await import('./assetPeopleKept.svelte')
        await kept.loadPeopleEdits()
        await Promise.all([kept.changePeople('bot:a', (own) => mergedInto(own, 'female', '')), kept.changePeople('bot:a', (own) => renamed(own, 'y', '와이', 'y'))])
        expect(held.file).toEqual({ 'bot:a': { names: { x: '엑스', y: '와이' }, into: { female: '' } }, 'bot:b': { split: ['x'] } })
    })
    it('what could not be written goes back at once, and does not come along with the next', async () => {
        held.file = { 'bot:a': { split: ['s'] } }; held.etag = 1; held.fails = 'setItem Error'
        const kept = await import('./assetPeopleKept.svelte')
        await kept.loadPeopleEdits()
        const failed = kept.changePeople('bot:a', (own) => renamed(own, 'x', '엑스', 'x'))
        expect(kept.peopleEditsOf('bot:a')).toEqual({ names: { x: '엑스' }, split: ['s'] })
        await expect(failed).rejects.toBe('setItem Error')
        expect(held.tried).toBe(1); expect(kept.peopleEditsOf('bot:a')).toEqual({ split: ['s'] })
        held.fails = null
        await kept.changePeople('bot:a', (own) => renamed(own, 'y', '와이', 'y'))
        expect(held.file).toEqual({ 'bot:a': { names: { y: '와이' }, split: ['s'] } })
    })
    it('written although the answer never came: it stays', async () => {
        held.file = { 'bot:b': { split: ['s'] } }; held.etag = 1; held.fails = new TypeError('Failed to fetch'); held.lost = true
        const kept = await import('./assetPeopleKept.svelte')
        await kept.changePeople('bot:a', (own) => renamed(own, 'x', '엑스', 'x'))
        expect(kept.peopleEditsOf('bot:a')).toEqual({ names: { x: '엑스' } }); expect(held.tried).toBe(1)
    })
    it('an old answer that comes late does not undo what was changed meanwhile', async () => {
        held.file = {}; held.etag = 1
        const kept = await import('./assetPeopleKept.svelte')
        let open = () => {}; held.readLater = new Promise<void>((done) => { open = done })
        const loading = kept.loadPeopleEdits()
        await kept.changePeople('bot:a', (own) => splitUp(own, 'k'))
        open(); await loading
        expect(kept.peopleEditsOf('bot:a')).toEqual({ split: ['k'] })
    })
})
