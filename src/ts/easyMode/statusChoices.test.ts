import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanStatusChoices, withStatusChoice } from './statusChoices.svelte'

// lost: it is written, and only then `fails`. refuse: another device writes just before. fails: what the write is answered with. readLater, writeLater: that answer waits for this.
const held = vi.hoisted(() => ({ file: null as unknown, etag: 0, refuse: 0, fails: null as unknown, lost: false, tried: 0, reads: 0, readLater: null as Promise<void> | null, writeLater: null as Promise<void> | null }))
vi.mock('../storage/persistentKv', () => ({
    readPersistentJsonWithVersion: async () => {
        held.reads++
        const answer = { value: held.file === null ? null : structuredClone(held.file), etag: held.file === null ? null : String(held.etag) }
        const later = held.readLater; held.readLater = null
        await later
        return answer
    },
    writePersistentJson: async (_key: string, value: unknown) => { held.file = JSON.parse(JSON.stringify(value)); held.etag++ },
    writePersistentJsonConditional: async (_key: string, value: unknown, etag: string) => {
        held.tried++
        await held.writeLater
        if (held.lost) { held.file = JSON.parse(JSON.stringify(value)); held.etag++ }
        if (held.fails) throw held.fails
        if (held.refuse > 0) { held.refuse--; held.file = { ...(held.file as object), other: { off: true } }; held.etag++ }
        if (etag !== String(held.etag)) throw Object.assign(new Error('409'), { name: 'ConflictError' })
        held.file = JSON.parse(JSON.stringify(value)); held.etag++; return String(held.etag)
    },
}))
const pick = { kind: 'box' as const, look: 'DIV.x|', keys: ['장소'] }

describe('what is chosen for a work\'s status window (g50)', () => {
    beforeEach(() => { vi.resetModules(); Object.assign(held, { file: null, etag: 0, refuse: 0, fails: null, lost: false, tried: 0, reads: 0, readLater: null, writeLater: null }) })
    it('keeps what is well formed, and nothing for a work that is as it comes', () => {
        expect(cleanStatusChoices({ a: { fold: true, off: false, pick }, b: { fold: 'yes' }, c: null, d: { pick: { kind: 'x' } }, constructor: { off: true } })).toEqual({ a: { fold: true, pick }, constructor: { off: true } })
        for (const bad of [null, [], 3, 'x']) expect(cleanStatusChoices(bad)).toEqual({})
        const one = withStatusChoice({}, 'a', { fold: true })
        expect(withStatusChoice(one, 'a', { pick })).toEqual({ a: { fold: true, pick } })
        expect(withStatusChoice(one, 'a', { fold: undefined })).toEqual({})
        expect(one).toEqual({ a: { fold: true } })
    })
    it('is on the screen at once and written down after it; two devices do not wipe out each other', async () => {
        const kept = await import('./statusChoices.svelte')
        await kept.loadStatusChoices()
        const first = kept.chooseStatus('a', { fold: true })
        expect(kept.statusChoiceOf('a')).toEqual({ fold: true })
        await first
        held.refuse = 1
        await kept.chooseStatus('b', { pick })
        expect(held.file).toEqual({ a: { fold: true }, other: { off: true }, b: { pick } })
        expect(kept.statusChoiceOf('constructor')).toEqual({})
        // (it is told by this name that another device wrote in between)
        expect(readFileSync(join(__dirname, '../storage/nodeStorage.ts'), 'utf8')).toContain("this.name = 'ConflictError'")
    })
    it('what is folded is remembered with the folding, and only with it; what was kept before that still counts (g55)', () => {
        expect(cleanStatusChoices({ a: { fold: true, folds: pick }, b: { folds: pick }, c: { fold: true, folds: { kind: 'x' } }, d: { fold: true, folds: pick, pick }, e: { fold: true } }))
            .toEqual({ a: { fold: true, folds: pick }, c: { fold: true }, d: { fold: true, pick }, e: { fold: true } })
        expect(withStatusChoice({ a: { fold: true, folds: pick } }, 'a', { fold: undefined, folds: undefined })).toEqual({})
    })
    it('an old answer that comes late does not undo what was chosen meanwhile (g55)', async () => {
        held.file = { x: { off: true } }; held.etag = 1
        const kept = await import('./statusChoices.svelte')
        const gate = () => { let open = () => {}; const wait = new Promise<void>((done) => { open = done }); return { open, wait } }
        // read, chosen, and the answer comes before it is written
        const read = gate(); const write = gate()
        held.readLater = read.wait; held.writeLater = write.wait
        const loading = kept.loadStatusChoices()
        const chosen = kept.chooseStatus('a', { fold: true })
        read.open(); await loading
        expect(kept.statusChoiceOf('a')).toEqual({ fold: true }); expect(kept.statusChoiceOf('x')).toEqual({ off: true })
        write.open(); await chosen; held.writeLater = null
        expect(kept.statusChoiceOf('a')).toEqual({ fold: true })
        // read, chosen and written, and only then the answer
        const late = gate(); held.readLater = late.wait
        const again = kept.loadStatusChoices()
        await kept.chooseStatus('a', { fold: undefined })
        late.open(); await again
        expect(kept.statusChoiceOf('a')).toEqual({}); expect(held.file).toEqual({ x: { off: true } })
        // being written, and read again (another chat is opened)
        const slow = gate(); held.writeLater = slow.wait
        const third = kept.chooseStatus('a', { fold: true })
        await kept.loadStatusChoices()
        expect(kept.statusChoiceOf('a')).toEqual({ fold: true })
        slow.open(); await third
        expect(kept.statusChoiceOf('a')).toEqual({ fold: true }); expect(held.file).toEqual({ x: { off: true }, a: { fold: true } })
    })
    it('what could not be written down goes back at once, and does not come along with the next choice (g55)', async () => {
        held.file = { x: { off: true } }; held.etag = 1
        const kept = await import('./statusChoices.svelte')
        await kept.loadStatusChoices()
        // (a screen that may not write any more: the app says this for every write)
        held.fails = 'setItem Error'
        const failed = kept.chooseStatus('a', { fold: true })
        expect(kept.statusChoiceOf('a')).toEqual({ fold: true })
        await expect(failed).rejects.toBe('setItem Error')
        expect(held.tried).toBe(1)
        expect(kept.statusChoiceOf('a')).toEqual({}); expect(kept.statusChoiceOf('x')).toEqual({ off: true })
        held.fails = null
        await kept.chooseStatus('a', { pick })
        expect(kept.statusChoiceOf('a')).toEqual({ pick }); expect(held.file).toEqual({ x: { off: true }, a: { pick } })
        // another device writes in between each time: it is given up after a few
        held.refuse = 99; held.tried = 0
        await expect(kept.chooseStatus('a', { off: true })).rejects.toThrow('409')
        expect(held.tried).toBe(5); expect(kept.statusChoiceOf('a')).toEqual({ pick }); expect(kept.statusChoiceOf('other')).toEqual({ off: true })
    })
    it('written down although the answer never came: it stays; it is not sent twice (g55)', async () => {
        vi.useFakeTimers()
        try {
            held.file = { x: { off: true } }; held.etag = 1
            const kept = await import('./statusChoices.svelte')
            await kept.loadStatusChoices()
            const gone = new TypeError('Failed to fetch')
            Object.assign(held, { fails: gone, lost: true })
            await kept.chooseStatus('a', { fold: true, folds: { ...pick, title: '상태창' } })
            expect(held.tried).toBe(1); expect(kept.statusChoiceOf('a')).toEqual({ fold: true, folds: { ...pick, title: '상태창' } })
            // not written: it is looked at again for a few seconds, and stays on the screen until then
            Object.assign(held, { lost: false, tried: 0, reads: 0 })
            let failed: unknown = null
            const run = kept.chooseStatus('a', { fold: undefined }).catch((error) => { failed = error })
            await vi.advanceTimersByTimeAsync(3000)
            expect(failed).toBeNull(); expect(kept.statusChoiceOf('a')).toEqual({})
            await vi.advanceTimersByTimeAsync(3000); await run
            expect(failed).toBe(gone); expect(held.tried).toBe(1); expect(held.reads).toBe(4)
            expect(kept.statusChoiceOf('a')).toEqual({ fold: true, folds: { ...pick, title: '상태창' } })
            // the server writes it a little later than the connection broke
            const late = kept.chooseStatus('x', { off: undefined })
            await vi.advanceTimersByTimeAsync(500)
            held.file = { a: held.file && (held.file as Record<string, unknown>).a }; held.etag++
            await vi.advanceTimersByTimeAsync(600); await late
            expect(kept.statusChoiceOf('x')).toEqual({})
        } finally { vi.useRealTimers() }
    })
})
