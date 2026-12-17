import { describe, expect, it } from 'vitest'
import { REALM_RETRY_AFTER, readTried, realmCandidates, realmNameOf, realmNumberOf, isRefusal } from './realmFill'

const now = 1_800_000_000_000
const bot = (chaId: string, more: Record<string, unknown> = {}) => ({ chaId, type: 'character', ...more })

describe('Realm 아이디 자동 채우기', () => {
    it('reads the Realm number a bot was downloaded with', () => {
        expect(realmNumberOf(bot('a', { realmId: ' abc ' }))).toBe('abc')
        expect(realmNumberOf(bot('a', { extentions: { risuRealmImportId: 'xyz' } }))).toBe('xyz')
        expect(realmNumberOf(bot('a', { realmId: 'first', extentions: { risuRealmImportId: 'second' } }))).toBe('first')
        expect(realmNumberOf(bot('a'))).toBe('')
        expect(realmNumberOf(bot('a', { extentions: { risuRealmImportId: 5 } }))).toBe('')
        expect(realmNumberOf(null)).toBe('')
    })

    it('asks only about bots with a Realm number and an empty Realm id', () => {
        const characters = [
            bot('wanted', { realmId: 'r1' }),
            bot('has-one', { realmId: 'r2', extentions: { bangjuMakers: { realm: '적어 둔 값' } } }),
            bot('community-only', { extentions: { risuRealmImportId: 'r3', bangjuMakers: { community: '커뮤' } } }),
            bot('no-number'),
            bot('group', { type: 'group', realmId: 'r4' }),
            bot('trashed', { realmId: 'r5', trashTime: 1 }),
            null,
        ]
        expect(realmCandidates(characters, {}, now)).toEqual([{ chaId: 'wanted', realmId: 'r1' }, { chaId: 'community-only', realmId: 'r3' }])
    })

    it('does not ask again for a while about a bot Realm had no name for', () => {
        const characters = [bot('missed', { realmId: 'r1' }), bot('old-miss', { realmId: 'r2' })]
        const tried = { missed: now - 1000, 'old-miss': now - REALM_RETRY_AFTER - 1 }
        expect(realmCandidates(characters, tried, now).map((item) => item.chaId)).toEqual(['old-miss'])
    })

    it('takes the name shown after "by", or the account name when there is none', () => {
        expect(realmNameOf({ authorname: '  by   kim ', creatorName: 'account' })).toBe('by kim')
        expect(realmNameOf({ creatorName: 'account' })).toBe('account')
        expect(realmNameOf({ authorname: '', creatorName: '' })).toBe('')
        expect(realmNameOf({ authorname: 'x'.repeat(61) })).toBe('')
        expect(realmNameOf({ authorname: 5 })).toBe('')
        expect(realmNameOf(null)).toBe('')
        expect(realmNameOf('text')).toBe('')
    })

    it('reads what was remembered, dropping old or unreadable entries', () => {
        expect(readTried(JSON.stringify({ a: now - 5, b: now - REALM_RETRY_AFTER - 5, c: 'x' }), now)).toEqual({ a: now - 5 })
        expect(readTried('not json', now)).toEqual({})
        expect(readTried('[1,2]', now)).toEqual({})
        expect(readTried(null, now)).toEqual({})
    })

    it('this server turning a question away (401, 403) is told apart from Realm not knowing the entry (404) and from errors', () => {
        expect([401, 403].map(isRefusal)).toEqual([true, true])
        expect([200, 404, 429, 500, 502].map(isRefusal)).toEqual([false, false, false, false, false])
    })
})
