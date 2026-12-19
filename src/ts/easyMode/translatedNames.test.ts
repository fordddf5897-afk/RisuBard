import { createHash } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/globalApi.svelte', () => ({ forageStorage: { createAuth: async () => 'auth' } }))

import { botIdOf, readTranslatedNames } from './translatedNames'

// The id the server gives the same bot (server/node/user-data-repository.cjs, stableId): "character-" and the first 24 hex digits of the sha256 of the chaId.
const serverId = (chaId: string) => 'character-' + createHash('sha256').update(chaId).digest('hex').slice(0, 24)

describe('the id of a bot as the archive knows it', () => {
    afterEach(() => { vi.unstubAllGlobals() })
    test('a plain chaId is the id itself; nothing is hashed', async () => {
        expect(await botIdOf('abc-123_x.y')).toBe('abc-123_x.y')
        expect(await botIdOf('  abc  ')).toBe('abc')
        expect(await botIdOf('')).toBe('')
    })
    test('any other chaId becomes "character-" and 24 hex digits of its sha256', async () => {
        const id = await botIdOf('이상한 id / 값')
        expect(id).toMatch(/^character-[0-9a-f]{24}$/)
        expect(id).toBe(serverId('이상한 id / 값'))
    })
    test('(g36) on an http address the browser has no crypto.subtle: the same id still comes out, and nothing throws', async () => {
        const withSubtle = await botIdOf('이상한 id / 값')
        vi.stubGlobal('crypto', { getRandomValues: (array: Uint8Array) => array })
        expect((globalThis.crypto as Crypto).subtle).toBeUndefined()
        const without = await botIdOf('이상한 id / 값')
        expect(without).toBe(withSubtle)
        expect(without).toBe(serverId('이상한 id / 값'))
        expect(await botIdOf('다른 값!')).toMatch(/^character-[0-9a-f]{24}$/)
        expect(await botIdOf('다른 값!')).not.toBe(without)
    })
    test('only text names are kept from what the server sends', () => {
        expect(readTranslatedNames({ names: { a: ' 가 ', b: 5, c: '', d: '라' } })).toEqual({ a: '가', d: '라' })
        expect(readTranslatedNames(null)).toEqual({})
    })
})
