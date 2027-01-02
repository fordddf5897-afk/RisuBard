// 열린 화면의 장부(server/node/bangju/open-pages.cjs, g52): RisuBard의 저장 잠금을 싼 것이 낡은 화면만 막는지.
// 실제 서버와 실제 앱에서는 test/bangju-proto의 t39.cjs와 page-stale.cjs가 본다.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

interface Lock {
    register: (id: unknown) => void
    checkWrite: (id: unknown, userActive?: boolean) => { ok: boolean; tookOver?: boolean; passive?: boolean }
    peek: (id: unknown) => string
    revokeAll: (options?: { strict?: boolean }) => void
    activeId: () => string | null
}
const require = createRequire(import.meta.url)
const { createSessionLock } = require('../../../server/node/session-lock.cjs') as { createSessionLock: (options: { now: () => number }) => Lock }
const { guardOpenPages, MAX_PAGES } = require('../../../server/node/bangju/open-pages.cjs') as {
    guardOpenPages: (lock: Lock, options: { dataRoot: string; now: () => number }) => Lock & { asking: () => number; loaded: (id: unknown, askedAt?: number) => void }
    MAX_PAGES: number
}

let root = ''
let time = 1000
const now = () => ++time
const file = () => join(root, 'bangju', 'open-pages.json')
// Starting the server: the lock forgets, the record does not.
const start = () => guardOpenPages(createSessionLock({ now }), { dataRoot: root, now })
const open = (server: ReturnType<typeof start>, id: string) => { server.register(id); server.loaded(id, server.asking()) }
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'open-pages-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

describe('the pages that may save', () => {
    test('a page that was open when the list changed cannot save, whatever it does; one that took the new list can', () => {
        let server = start()
        open(server, 'old')
        expect(server.checkWrite('old', true).ok).toBe(true)
        server.revokeAll({ strict: true })
        open(server, 'new')
        for (let round = 0; round < 2; round++) {
            server.register('old')
            expect(server.checkWrite('old', true)).toEqual({ ok: false })
            expect(server.peek('old')).toBe('stale')
            expect(server.checkWrite('new', true).ok).toBe(true)
            expect(server.peek('new')).toBe('active')
            server = start()
        }
        // the same tab, loaded again
        open(server, 'old')
        expect(server.checkWrite('old', true).ok).toBe(true)
    })

    test('a page does not count as up to date when another one saved while it waited for the list', () => {
        const server = start()
        server.revokeAll()
        open(server, 'pc')
        server.checkWrite('pc', true)
        server.register('phone')
        const askedAt = server.asking()
        expect(server.checkWrite('pc', true).ok).toBe(true)
        server.loaded('phone', askedAt)
        expect(server.peek('phone')).toBe('stale')
        expect(server.checkWrite('phone', true).ok).toBe(false)
        open(server, 'phone')
        expect(server.checkWrite('phone', true)).toMatchObject({ ok: true, tookOver: true })
        // its own saves do not count against a page (it reads the list again after some conflicts), an earlier one by another does not either
        const again = server.asking()
        server.checkWrite('phone', true)
        server.loaded('phone', again)
        expect(server.checkWrite('phone', true).ok).toBe(true)
    })

    test('registering does not hand the lock to a stale page after a restart', () => {
        const before = start()
        before.revokeAll()
        before.loaded('new', before.asking())
        const server = start()
        server.register('old')
        expect(server.activeId()).toBe(null)
        expect(server.checkWrite('new', true).ok).toBe(true)
        expect(server.activeId()).toBe('new')
    })

    test('it is written down before revokeAll answers, and when that fails nothing changes', () => {
        const server = start()
        server.revokeAll({ strict: true })
        open(server, 'page')
        expect(JSON.parse(readFileSync(file(), 'utf8'))).toMatchObject({ schemaVersion: 1, pages: ['page'] })
        server.revokeAll({ strict: true })
        expect(JSON.parse(readFileSync(file(), 'utf8')).pages).toEqual([])
        open(server, 'page')
        rmSync(file())
        mkdirSync(join(file(), 'in the way'), { recursive: true })
        expect(() => server.revokeAll({ strict: true })).toThrow('open-pages.json')
        expect(server.checkWrite('page', true).ok).toBe(true)
        // RisuBard's own use of it (an account import) goes on, and the page is refused
        server.revokeAll()
        expect(server.checkWrite('page', true).ok).toBe(false)
    })

    test('a missing or damaged record means that every page has to load once', () => {
        const first = start()
        first.revokeAll()
        first.loaded('page', first.asking())
        for (const spoil of [() => rmSync(file()), () => writeFileSync(file(), '{"schemaVersion":1,"chan'), () => writeFileSync(file(), '{"schemaVersion":2,"changedAt":1,"holder":"","pages":["page"]}'), () => writeFileSync(file(), '{"schemaVersion":1,"changedAt":-1,"holder":"","pages":["page"]}'), () => writeFileSync(file(), '{"schemaVersion":1,"changedAt":1,"pages":["page"]}')]) {
            spoil()
            const server = start()
            expect(server.peek('page')).toBe('stale')
            expect(server.checkWrite('page', true).ok).toBe(false)
            // it stays that way at the next start, until the page has loaded
            expect(start().checkWrite('page', true).ok).toBe(false)
            open(server, 'page')
            expect(server.checkWrite('page', true).ok).toBe(true)
            expect(start().checkWrite('page', true).ok).toBe(true)
        }
    })

    test('a data folder that never held anything of ours works as RisuBard alone does, also after a restart', () => {
        const server = start()
        server.register('a')
        expect(server.checkWrite('a', true).ok).toBe(true)
        expect(existsSync(file())).toBe(true)
        expect(start().checkWrite('b', true).ok).toBe(true)
        // one that holds the archive does not count as new
        rmSync(join(root, 'bangju'), { recursive: true })
        mkdirSync(join(root, 'risubard', 'bangju-archive'), { recursive: true })
        expect(start().checkWrite('b', true).ok).toBe(false)
    })

    test('the rules of the lock itself stay: the device in use is not pushed aside by a page that only opens', () => {
        const server = start()
        server.revokeAll()
        open(server, 'pc')
        expect(server.checkWrite('pc', true)).toMatchObject({ ok: true })
        open(server, 'phone')
        expect(server.peek('phone')).toBe('fresh')
        expect(server.checkWrite('phone', false)).toEqual({ ok: true, passive: true })
        expect(server.activeId()).toBe('pc')
        expect(server.checkWrite('phone', true)).toEqual({ ok: true, tookOver: true })
        expect(server.checkWrite('pc', true)).toEqual({ ok: false })
        expect(server.checkWrite('', true)).toEqual({ ok: true })
        expect(server.checkWrite(undefined, true)).toEqual({ ok: true })
    })

    test('a page that was open while another one saved cannot save, also after it registers again or the server starts again', () => {
        let server = start()
        open(server, 'pc')
        expect(server.checkWrite('pc', true).ok).toBe(true)
        open(server, 'phone')
        expect(server.checkWrite('phone', true).ok).toBe(true)
        for (let round = 0; round < 2; round++) {
            server.register('pc')
            expect(server.peek('pc')).toBe('stale')
            expect(server.checkWrite('pc', true)).toEqual({ ok: false })
            expect(server.checkWrite('phone', true).ok).toBe(true)
            server = start()
        }
        open(server, 'pc')
        expect(server.checkWrite('pc', true).ok).toBe(true)
        expect(server.checkWrite('phone', true).ok).toBe(false)
    })

    test('after a restart, a page that is only opened does not push the page in use aside', () => {
        const before = start()
        open(before, 'pc')
        before.checkWrite('pc', true)
        const server = start()
        open(server, 'phone')
        // what the app does by itself when it opens
        expect(server.checkWrite('phone', false)).toEqual({ ok: true, passive: true })
        expect(server.peek('pc')).toBe('active')
        expect(server.checkWrite('pc', false).ok).toBe(true)
        expect(server.checkWrite('phone', true).ok).toBe(false)
    })

    // The whole of it in one sentence: with the record, the lock answers as if the server had never been restarted
    // and as if a page that only registers again had not said anything.
    test('it answers like a lock that never forgets', () => {
        let seed = 7
        const pick = (count: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * count) }
        const seen = { ok: 0, refused: 0, passive: 0, tookOver: 0, restarts: 0 }
        for (let round = 0; round < 60; round++) {
            rmSync(join(root, 'bangju'), { recursive: true, force: true })
            let server = start()
            const never = createSessionLock({ now })
            const ids = ['a', 'b', 'c', 'd', 'e'].map((name) => `${name}${round}`)
            // (the app has been opened once: before that there is nothing to remember)
            open(server, ids[0]); never.register(ids[0])
            server.checkWrite(ids[0], true); never.checkWrite(ids[0], true)
            for (let step = 0; step < 60; step++) {
                const id = ids[pick(ids.length)]
                const what = pick(12)
                if (what < 3) { open(server, id); never.register(id) }
                else if (what === 3) server.register(id)
                else if (what === 4) { server = start(); seen.restarts++ }
                else if (what === 5 && pick(4) === 0) { server.revokeAll(); never.revokeAll() }
                else {
                    const active = pick(3) > 0
                    const answer = server.checkWrite(id, active)
                    expect([round, step, id, active, answer]).toEqual([round, step, id, active, never.checkWrite(id, active)])
                    seen[!answer.ok ? 'refused' : answer.passive ? 'passive' : answer.tookOver ? 'tookOver' : 'ok']++
                }
                for (const each of ids) expect([round, step, each, server.peek(each)]).toEqual([round, step, each, never.peek(each)])
            }
        }
        for (const count of Object.values(seen)) expect(count).toBeGreaterThan(50)
    // (a few seconds of pure reckoning: a busy computer needs more than the usual five)
    }, 60000)

    test('only so many pages are remembered; the ones that loaded first are forgotten first', () => {
        const server = start()
        server.revokeAll()
        for (let at = 0; at <= MAX_PAGES; at++) server.loaded(`page-${at}`, server.asking())
        const { pages } = JSON.parse(readFileSync(file(), 'utf8')) as { pages: string[] }
        expect(pages).toHaveLength(MAX_PAGES)
        expect([pages[0], pages.at(-1)]).toEqual(['page-1', `page-${MAX_PAGES}`])
        expect(start().checkWrite('page-0', true).ok).toBe(false)
        expect(start().checkWrite('page-1', true).ok).toBe(true)
    })
})

// 합치다가 이 줄들이 빠지면 말없이 전처럼 된다.
describe("the lines in RisuBard's server.cjs", () => {
    const server = readFileSync(join(__dirname, '../../../server/node/server.cjs'), 'utf8')
    test('the lock is the guarded one, and the list is noted where it is read, inside the storage queue', () => {
        expect(server).toContain("const sessionLock = require('./bangju/open-pages.cjs').guardOpenPages(createSessionLock(), { dataRoot: savePath, logger });")
        expect(server).toMatch(/const askedAt = sessionLock\.asking\(\);.*\n\s+prepared = await queueStorageOperation\(async \(\) => \{\s+const read = await prepareDatabaseRead\(filePath, key, \{ flush: true \}\);\s+sessionLock\.loaded\(req\.headers\['x-session-id'\], askedAt\);.*\n\s+return read;/)
        // (whoever gives the app the whole list has to note it: there is one such place)
        expect(server.match(/await prepareDatabaseRead\(/g)).toHaveLength(1)
        expect(server).toContain('revokeSessions: options => sessionLock.revokeAll(options),')
    })
    test('every cleanup of pictures on the server leaves out those of archived bots', () => {
        const calls = server.split('reclaimDeletedCharacterAssets({').slice(1).map((rest) => rest.slice(0, rest.indexOf('database')))
        expect(calls).toHaveLength(2)
        for (const call of calls) expect(call).toContain('candidates: bangjuArchive.unneededAssets(')
        expect(server).toContain('for (const name of bangjuArchive.referencedAssets()) referencedAssets.add(name);')
        // one picture at a time (the app's own cleanup when it starts): after the check of what is in use, before anything is deleted
        const remove = server.slice(server.indexOf("app.get('/api/remove'"))
        const line = remove.indexOf('if (!bangjuArchive.unneededAssets([basename]).length) return void res.send({ success: true });')
        expect(line).toBeGreaterThan(remove.indexOf("code: 'ASSET_REFERENCED'"))
        expect(line).toBeLessThan(remove.indexOf('kvDel('))
        // while the server starts, `bangjuArchive` does not exist yet: asking it throws, and the pictures stay
        expect(server).toMatch(/try \{\s+const cleanup = reclaimDeletedCharacterAssets\(\{\s+candidates: bangjuArchive\.unneededAssets\(result\.deletedAssetCandidates\)[\s\S]{0,700}?\} catch \{\s+logger\.warn/)
    })
})
