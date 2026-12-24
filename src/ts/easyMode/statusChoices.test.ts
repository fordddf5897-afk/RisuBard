import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanStatusChoices, withStatusChoice } from './statusChoices.svelte'

const held = vi.hoisted(() => ({ file: null as unknown, etag: 0, refuse: 0 }))
vi.mock('../storage/persistentKv', () => ({
    readPersistentJsonWithVersion: async () => ({ value: held.file === null ? null : structuredClone(held.file), etag: held.file === null ? null : String(held.etag) }),
    writePersistentJson: async (_key: string, value: unknown) => { held.file = JSON.parse(JSON.stringify(value)); held.etag++ },
    writePersistentJsonConditional: async (_key: string, value: unknown, etag: string) => {
        if (held.refuse > 0) { held.refuse--; held.file = { ...(held.file as object), other: { off: true } }; held.etag++ }
        if (etag !== String(held.etag)) throw new Error('409')
        held.file = JSON.parse(JSON.stringify(value)); held.etag++; return String(held.etag)
    },
}))
const pick = { kind: 'box' as const, look: 'DIV.x|', keys: ['장소'] }

describe('what is chosen for a work\'s status window (g50)', () => {
    beforeEach(() => { vi.resetModules(); held.file = null; held.etag = 0; held.refuse = 0 })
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
    })
})
