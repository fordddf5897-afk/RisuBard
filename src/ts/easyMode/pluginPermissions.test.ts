import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { afterYes, allowAllQuestion, carriedChoices, choiceAt, cleanChoices, kindsUsed, NO_END, PERIOD_MS, PERMISSION_KINDS, sharedPermissions, standing, verdict, whoLine, withChoice, type KeptChoices } from './pluginPermissions'

const held = vi.hoisted(() => ({ file: null as unknown, etag: 0, answers: [] as string[], asked: [] as string[], refuse: 0, broken: false }))
vi.mock('../storage/persistentKv', () => ({
    readPersistentJsonWithVersion: async () => { if (held.broken) throw new Error('offline'); return { value: held.file === null ? null : structuredClone(held.file), etag: held.file === null ? null : String(held.etag) } },
    writePersistentJson: async (_key: string, value: unknown) => { held.file = JSON.parse(JSON.stringify(value)); held.etag++ },
    writePersistentJsonConditional: async (_key: string, value: unknown, etag: string) => {
        if (held.refuse > 0) { held.refuse--; held.file = { ...(held.file as object), other: { db: { choice: 'block' } } }; held.etag++ }
        if (etag !== String(held.etag)) throw new Error('409')
        held.file = JSON.parse(JSON.stringify(value)); held.etag++; return String(held.etag)
    },
}))
vi.mock('../alert', () => ({ alertSelect: async (options: string[], words: string) => { held.asked.push(`${words.split('\n')[0]} [${options.join(' / ')}]`); return held.answers.shift() ?? '' } }))

const NOW = 1_790_000_000_000

describe('plugin permissions: the rules (g47)', () => {
    it('nothing chosen: the app\'s own way. 허용 holds for that code only, 막기 for any', () => {
        expect(verdict(undefined, 'a', NOW)).toBe('ask')
        expect(verdict({ choice: 'allow', code: 'a' }, 'a', NOW)).toBe(true)
        expect(verdict({ choice: 'allow', code: 'a' }, 'b', NOW)).toBe('ask-anew')
        expect(verdict({ choice: 'block' }, 'b', NOW)).toBe(false)
        expect(verdict({ choice: 'ask' }, 'a', NOW)).toBe('ask-anew')
        expect(verdict({ choice: 'ask', code: 'a', until: NOW + 1 }, 'a', NOW)).toBe(true)
        expect(verdict({ choice: 'ask', code: 'a', until: NOW }, 'a', NOW)).toBe('ask-anew')
        expect(verdict({ choice: 'ask', code: 'a', until: NOW + 1 }, 'b', NOW)).toBe('ask-anew')
    })

    it('a yes: nothing of ours when nothing was chosen, three days or no end when it was 묻기, for good when it was 허용 before', () => {
        expect(afterYes(undefined, 'db', 'a', NOW, false)).toBeUndefined()
        expect(afterYes(undefined, 'db', 'a', NOW, true)).toEqual({ choice: 'allow', code: 'a' })
        expect(afterYes({ choice: 'allow', code: 'old' }, 'db', 'a', NOW, false)).toEqual({ choice: 'allow', code: 'a' })
        expect(afterYes({ choice: 'ask' }, 'db', 'a', NOW, false)).toEqual({ choice: 'ask', code: 'a', until: NOW + PERIOD_MS })
        expect(afterYes({ choice: 'ask' }, 'mainDom', 'a', NOW, false)).toEqual({ choice: 'ask', code: 'a', until: NO_END })
    })

    it('what is read is held against its form: anything broken is as if never chosen', () => {
        const kept = cleanChoices({ pm: { db: { choice: 'allow', code: 'a' }, provider: { choice: 'allow' }, inlay: { choice: 'yes' }, made: { choice: 'allow', code: 'a' }, sendChat: { choice: 'block', until: 'x' } }, none: 3, empty: {} })
        expect(kept).toEqual({ pm: { db: { choice: 'allow', code: 'a' }, sendChat: { choice: 'block' } } })
        for (const nothing of [null, undefined, 'x', [], 3]) expect(cleanChoices(nothing)).toEqual({})
        // a plugin may call itself anything
        const odd = cleanChoices(JSON.parse('{"__proto__":{"db":{"choice":"allow","code":"a"}}}'))
        expect(choiceAt(odd, '__proto__', 'db')).toEqual({ choice: 'allow', code: 'a' })
        expect(choiceAt(odd, 'pm', 'db')).toBeUndefined()
        expect(choiceAt({}, 'constructor', 'db')).toBeUndefined()
    })

    it('puts one in and takes it out without touching the others', () => {
        const kept: KeptChoices = { a: { db: { choice: 'block' } }, b: { db: { choice: 'block' } } }
        expect(withChoice(kept, 'a', 'inlay', { choice: 'ask' })).toEqual({ a: { db: { choice: 'block' }, inlay: { choice: 'ask' } }, b: { db: { choice: 'block' } } })
        expect(withChoice(kept, 'a', 'db', undefined)).toEqual({ b: { db: { choice: 'block' } } })
        expect(kept.a).toEqual({ db: { choice: 'block' } })
    })

    it('finds what a plugin uses in its code, and what was chosen for it before', () => {
        const names = (script: string, known: Parameters<typeof kindsUsed>[1] = []) => kindsUsed(script, known).used.map((item) => item.kind).join()
        expect(names('await risuai.addProvider("x", f); const d = await risuai.getDatabase()')).toBe('provider,db')
        expect(names('const doc = await Risuai.getRootDocument()')).toBe('mainDom')
        expect(names('risuai.requestPluginPermission("fetchLogs")')).toBe('fetchLogs')
        expect(names('"db"')).toBe('')
        expect(names('', ['inlay'])).toBe('inlay')
        expect(kindsUsed('', []).others.length).toBe(PERMISSION_KINDS.length)
    })

    it('tells how a permission stands', () => {
        const at = new Date(2026, 11, 27, 9, 5).getTime()
        expect(standing(undefined, 'a', at - 1, undefined, false)).toBe('다음에 쓸 때 묻습니다.')
        expect(standing(undefined, 'a', at - 1, { granted: true, until: at }, false)).toBe('허용해 두었습니다. 12월 27일 09:05에 다시 묻습니다.')
        expect(standing(undefined, 'a', at + 1, { granted: true, until: at }, false)).toBe('다음에 쓸 때 묻습니다.')
        expect(standing(undefined, 'a', at, { granted: true }, false)).toBe('허용해 두었습니다. 파일로 새로 넣으면 다시 물을 수 있습니다.')
        expect(standing(undefined, 'a', at, { granted: false }, false)).toBe('거부해 두었습니다. 다시 묻지 않습니다.')
        expect(standing({ choice: 'ask' }, 'a', at, { granted: true }, false)).toBe('다음에 쓸 때 묻습니다.')
        expect(standing({ choice: 'ask' }, 'a', at, undefined, true)).toContain('앱을 다시 열 때까지')
        expect(standing({ choice: 'allow', code: 'old' }, 'a', at, undefined, false)).toContain('코드가 바뀌어서')
        expect(standing({ choice: 'block' }, 'a', at, { granted: true }, false)).toBe('묻지 않고 막습니다.')
    })

    it('carried over by the code alone, and only when there is something to carry', () => {
        const kept: KeptChoices = { pm: { db: { choice: 'allow', code: 'a' }, provider: { choice: 'ask', code: 'a', until: NOW }, mainDom: { choice: 'block' }, inlay: { choice: 'allow', code: 'older' } } }
        expect(carriedChoices(kept, 'a', 'b')).toEqual({ pm: { db: { choice: 'allow', code: 'b' }, provider: { choice: 'ask', code: 'b', until: NOW }, mainDom: { choice: 'block' }, inlay: { choice: 'allow', code: 'older' } } })
        expect(carriedChoices(kept, 'x', 'b')).toBeNull()
        expect(carriedChoices(kept, 'a', 'a')).toBeNull()
        expect(kept.pm.db?.code).toBe('a')
    })

    it('the permissions RisuBard added in 1.2: found in a plugin\'s code by what it calls', () => {
        const used = (script: string) => kindsUsed(script, []).used.map((item) => item.kind).join()
        for (const call of ['setDatabase(db)', 'setDatabaseLite(db)', 'patchDatabase([])', 'setChar(c)', 'setCharacter(c)', 'setCharacterToIndex(0, c)', 'setChatToIndex(0, 0, c)']) expect(used(`risuai.${call}`), call).toBe('dbWrite')
        for (const call of ['similaritySearchScored("a", [])', 'createEmbeddingIndex()']) expect(used(`risuai.${call}`), call).toBe('embedding')
        expect(used('risuai.getDatabase(); risuai.getChar()')).toBe('db')
    })

    it('the list of permissions is the app\'s own list', async () => {
        const { pluginPermissions } = await import('../plugins/apiV3/pluginPermissionCache')
        expect(PERMISSION_KINDS.map((item) => item.kind).sort()).toEqual([...pluginPermissions].sort())
    })
})

describe('plugin permissions: asking and keeping (g47)', () => {
    beforeEach(() => { vi.resetModules(); held.file = null; held.etag = 0; held.answers = []; held.asked = []; held.refuse = 0; held.broken = false })
    const start = async () => await import('./pluginPermissionsKept.svelte')
    // the app's own gate, as far as it matters here: it remembers a yes, and asks when it is told to or does not know
    function gate(kept: typeof import('./pluginPermissionsKept.svelte')) {
        const known = new Map<string, boolean>()
        return (plugin: string, kind: 'db' | 'mainDom' | 'provider') => async (anew: boolean) => {
            if (!anew && known.get(`${plugin}/${kind}`)) return true
            const yes = await kept.askPermission(plugin, kind, `${plugin} ${kind}?`)
            known.set(`${plugin}/${kind}`, yes)
            return yes
        }
    }
    const settle = () => new Promise((done) => setTimeout(done, 20))

    it('계속 허용 is asked once, kept, and holds after the app is opened again', async () => {
        const kept = await start(); const ask = gate(kept)
        held.answers = ['0']
        expect(await kept.permitted('pm', 'c1', 'db', ask('pm', 'db'))).toBe(true)
        await settle()
        expect(held.file).toEqual({ pm: { db: { choice: 'allow', code: 'c1' } } })
        expect(held.asked).toEqual(['pm db? [계속 허용 (다시 묻지 않기) / 3일 동안 허용 / 아니오]'])
        vi.resetModules()
        const later = await start()
        expect(await later.permitted('pm', 'c1', 'db', gate(later)('pm', 'db'))).toBe(true)
        expect(held.asked.length).toBe(1)
        // the plugin was updated: once more, and the plain yes is enough to go on for good
        held.answers = ['1']
        expect(await later.permitted('pm', 'c2', 'db', gate(later)('pm', 'db'))).toBe(true)
        await settle()
        expect(held.file).toEqual({ pm: { db: { choice: 'allow', code: 'c2' } } })
    })

    it('a no is not asked again while the app is open, however often it is wanted at once', async () => {
        const kept = await start(); const ask = gate(kept)
        held.answers = ['2']
        const all = await Promise.all([1, 2, 3, 4].map(() => kept.permitted('pm', 'c1', 'provider', ask('pm', 'provider'))))
        expect(all).toEqual([false, false, false, false])
        expect(await kept.permitted('pm', 'c1', 'provider', ask('pm', 'provider'))).toBe(false)
        expect(held.asked.length).toBe(1)
        expect(held.file).toBeNull()
        // chosen by hand afterwards, it may at once
        await kept.choosePermission('pm', 'provider', 'allow', 'c1')
        expect(await kept.permitted('pm', 'c1', 'provider', ask('pm', 'provider'))).toBe(true)
    })

    it('막기 takes away what was given, without a question; 묻기 asks again although the app remembers a yes', async () => {
        const kept = await start(); const ask = gate(kept)
        held.answers = ['1', '1']
        expect(await kept.permitted('pm', 'c1', 'db', ask('pm', 'db'))).toBe(true)
        expect(await kept.permitted('pm', 'c1', 'db', ask('pm', 'db'))).toBe(true)
        expect(held.asked.length).toBe(1)
        await kept.choosePermission('pm', 'db', 'block', 'c1')
        expect(await kept.permitted('pm', 'c1', 'db', ask('pm', 'db'))).toBe(false)
        expect(held.asked.length).toBe(1)
        await kept.choosePermission('pm', 'db', 'ask', 'c1')
        expect(await kept.permitted('pm', 'c1', 'db', ask('pm', 'db'))).toBe(true)
        expect(held.asked.length).toBe(2)
        await settle()
        expect(await kept.permitted('pm', 'c1', 'db', ask('pm', 'db'))).toBe(true)
        expect(held.asked.length).toBe(2)
        expect((held.file as KeptChoices).pm.db).toMatchObject({ choice: 'ask', code: 'c1' })
    })

    it('two devices writing at the same time do not wipe out each other', async () => {
        const kept = await start()
        await kept.choosePermission('pm', 'db', 'allow', 'c1')
        held.refuse = 1
        await kept.choosePermission('pm', 'provider', 'allow', 'c1')
        expect(held.file).toEqual({ pm: { db: { choice: 'allow', code: 'c1' }, provider: { choice: 'allow', code: 'c1' } }, other: { db: { choice: 'block' } } })
    })

    it('several at once are put down in one write, and a no given before is forgotten for each', async () => {
        const kept = await start(); const ask = gate(kept)
        held.answers = ['2']
        expect(await kept.permitted('b', 'c2', 'provider', ask('b', 'provider'))).toBe(false)
        const before = held.etag
        await kept.choosePermissions([{ plugin: 'pm', kind: 'db', code: 'c1' }, { plugin: 'pm', kind: 'provider', code: 'c1' }, { plugin: 'b', kind: 'provider', code: 'c2' }], 'allow')
        expect(held.etag - before).toBe(1)
        expect(held.file).toMatchObject({ pm: { db: { choice: 'allow', code: 'c1' }, provider: { choice: 'allow', code: 'c1' } }, b: { provider: { choice: 'allow', code: 'c2' } } })
        expect(await kept.permitted('b', 'c2', 'provider', ask('b', 'provider'))).toBe(true)
        await kept.choosePermissions([{ plugin: 'pm', kind: 'db', code: 'c1' }, { plugin: 'b', kind: 'provider', code: 'c2' }], 'block')
        expect(await kept.permitted('pm', 'c1', 'db', ask('pm', 'db'))).toBe(false)
        expect(await kept.permitted('pm', 'c1', 'provider', ask('pm', 'provider'))).toBe(true)
        await kept.choosePermissions([], 'allow')
        expect(held.etag - before).toBe(2)
    })

    it('updated in the app (g56): what was allowed goes on for the new code without a question, a three-day yes keeps its day, and 막기 and other plugins stay as they are', async () => {
        const kept = await start(); const ask = gate(kept)
        await kept.choosePermission('pm', 'db', 'allow', 'c1'); await kept.choosePermission('pm', 'mainDom', 'block', 'c1'); await kept.choosePermission('b', 'db', 'allow', 'other')
        await kept.choosePermission('pm', 'provider', 'ask', 'c1')
        held.answers = ['1']
        expect(await kept.permitted('pm', 'c1', 'provider', ask('pm', 'provider'))).toBe(true)
        await settle()
        const until = (held.file as KeptChoices).pm.provider?.until
        await kept.carryChoices('c1', 'c2')
        expect(held.file).toEqual({ pm: { db: { choice: 'allow', code: 'c2' }, mainDom: { choice: 'block' }, provider: { choice: 'ask', code: 'c2', until } }, b: { db: { choice: 'allow', code: 'other' } } })
        expect(await kept.permitted('pm', 'c2', 'db', ask('pm', 'db'))).toBe(true)
        expect(await kept.permitted('pm', 'c2', 'provider', ask('pm', 'provider'))).toBe(true)
        expect(await kept.permitted('pm', 'c2', 'mainDom', ask('pm', 'mainDom'))).toBe(false)
        expect(held.asked.length).toBe(1)
        // nothing was allowed for that code: nothing is written
        const before = held.etag
        await kept.carryChoices('unknown', 'c9')
        expect(held.etag).toBe(before)
        // it cannot be written down: the update goes on, and there is only one more question another time
        held.broken = true
        await expect(kept.carryChoices('c2', 'c3')).resolves.toBeUndefined()
    })

    it('the app\'s own reset clears them too, and when nothing can be read the app asks', async () => {
        const kept = await start(); const ask = gate(kept)
        await kept.choosePermission('pm', 'db', 'allow', 'c1'); await kept.choosePermission('b', 'db', 'allow', 'c1')
        await kept.forgetChoices('pm')
        expect(held.file).toEqual({ b: { db: { choice: 'allow', code: 'c1' } } })
        await kept.forgetChoices()
        expect(held.file).toEqual({})
        vi.resetModules(); held.broken = true
        const offline = await start(); held.answers = ['2']
        expect(await offline.permitted('pm', 'c1', 'db', gate(offline)('pm', 'db'))).toBe(false)
        expect(held.asked.length).toBe(1)
        void ask
    })
})

describe('several plugins at once', () => {
    const plugins = [
        { name: 'pm', label: 'PM', script: 'risuai.addProvider(); risuai.getDatabase()' },
        { name: 'b', label: '둘째', script: 'risuai.getDatabase()' },
        { name: 'quiet', label: '조용한 것', script: 'console.log(1)' },
    ]
    it('a permission is offered only for those whose code uses it, and says whether they all stand the same', () => {
        const none = sharedPermissions(plugins, {})
        expect(none.map((one) => [one.item.kind, one.now, one.who.map((who) => who.name).join()])).toEqual([['provider', 'ask', 'pm'], ['db', 'ask', 'pm,b']])
        const mixed = sharedPermissions(plugins, { pm: { db: { choice: 'allow', code: 'x' } } })
        expect(mixed[1].now).toBe('mixed')
        expect(whoLine(mixed[1])).toBe('PM(허용), 둘째(묻기)')
        expect(whoLine(mixed[0])).toBe('PM')
        expect(sharedPermissions(plugins, { pm: { db: { choice: 'block' } }, b: { db: { choice: 'block' } } })[1].now).toBe('block')
        expect(sharedPermissions([plugins[2]], {})).toEqual([])
        // (a name that is also the name of something every object has)
        expect(sharedPermissions([{ name: 'constructor', label: 'c', script: 'getDatabase()' }], {})[0].now).toBe('ask')
    })
    it('before everything is allowed, all of it is named, and money is mentioned when it can cost any', () => {
        const words = allowAllQuestion(sharedPermissions(plugins, {}), 2)
        expect(words).toContain('· 모델 부르기: PM\n· 저장 자료 읽기: PM, 둘째')
        expect(words).toContain('요금이 나갈 수 있는 권한')
        expect(allowAllQuestion(sharedPermissions([plugins[1]], {}), 1)).not.toContain('요금')
        expect(allowAllQuestion(sharedPermissions([{ name: 'e', label: 'e', script: 'risuai.createEmbeddingIndex()' }], {}), 1)).toContain('요금')
    })
})

describe('the lines in RisuBard\'s file', () => {
    const source = readFileSync('src/ts/plugins/apiV3/v3.svelte.ts', 'utf8')
    it('every permission goes past what was chosen, and a plugin that may not call models does not', () => {
        expect(source).toContain('return permitted(plugin.name, scriptHash, permissionDesc,')
        expect(source.match(/pluginPermissionGate\.request\(/g)?.length).toBe(1)
        expect(source).toContain("if (!await getPermission('provider', 'periodically')) return { success: false")
        expect(source).toContain('askPermission(pluginName, permission,')
        // the app's own question (all at once, "항상 신뢰") would come instead, were it handed to the gate
        const gate = source.slice(source.indexOf('createPluginPermissionGate({'), source.indexOf('export async function resetAllPluginPermissions'))
        expect(gate).not.toContain('confirmBatch')
        expect(gate).toContain('periodicReconfirmMs: PERIOD_MS')
        // carried over before the app starts the new code (importPlugin waits for this, and loads the plugins after it)
        expect(source).toMatch(/await carryChoices\(prevHash, nextHash\).*\n\s+return pluginPermissionGate\.inheritScriptPermissions\(prevHash, nextHash\)/)
        expect(source.match(/await forgetChoices\(/g)?.length).toBe(2)
    })
    it('all running plugins are stopped before they are started again (each takes itself out of the list while it is gone through)', () => {
        expect(source).toContain('await Promise.all([...v3PluginInstances].map(async (instance) => {')
        expect(source).not.toContain('await Promise.all(v3PluginInstances.map(')
    })
})
