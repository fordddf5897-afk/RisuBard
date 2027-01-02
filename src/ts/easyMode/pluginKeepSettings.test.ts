import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { keepPluginSettings, settingsLeftOut } from './pluginKeepSettings'

const made = (args: Record<string, unknown>) => ({ name: 'p', arguments: args, realArg: Object.fromEntries(Object.entries(args).map(([key, kind]) => [key, kind === 'int' ? 0 : ''])), enabled: true })

describe('the settings of a plugin whose code is replaced', () => {
    it('keeps what was written in the settings the new code still has, and that it was off', () => {
        const before = { name: 'p', arguments: { api_key: 'string', turns: 'int' }, realArg: { api_key: 'MY-KEY', turns: 7 }, enabled: false }
        const next = keepPluginSettings(made({ api_key: 'string', turns: 'int', fresh: 'string' }), before)
        expect(next.realArg).toEqual({ api_key: 'MY-KEY', turns: 7, fresh: '' })
        expect(next.enabled).toBe(false)
        expect(settingsLeftOut(next, before)).toEqual([])
        // what was there is not changed
        expect(before.realArg).toEqual({ api_key: 'MY-KEY', turns: 7 })
    })

    it('stays on when it was on, and a record with no such mark counts as off (as the app reads it)', () => {
        expect(keepPluginSettings(made({}), { enabled: true }).enabled).toBe(true)
        expect(keepPluginSettings(made({}), {}).enabled).toBe(false)
    })

    it('a setting that is gone, or is of another kind now, is not put in; the ones with something in them are named', () => {
        const before = { arguments: { gone: 'string', turns: 'string', empty: 'string', list: ['a', 'b'] }, realArg: { gone: 'x', turns: '7', empty: '', list: 'b', stray: 1 }, enabled: true }
        const next = keepPluginSettings(made({ turns: 'int', list: ['a', 'b'] }), before)
        expect(next.realArg).toEqual({ turns: 0, list: 'b' })
        expect(settingsLeftOut(next, before)).toEqual(['gone', 'turns', 'stray'])
    })

    it('a plugin that was not there is left as it was made: on, with its first values', () => {
        expect(keepPluginSettings(made({ api_key: 'string' }), undefined)).toEqual(made({ api_key: 'string' }))
    })

    it('a zero or an empty text the user wrote stays as well, and names like __proto__ do no harm', () => {
        const before = { arguments: { a: 'int', b: 'string' }, realArg: { a: 0, b: '', constructor: 'x' } as Record<string, unknown>, enabled: true }
        expect(keepPluginSettings(made({ a: 'int', b: 'string' }), before).realArg).toEqual({ a: 0, b: '' })
    })

    it('is called where RisuBard puts the new record in, before it is saved and started', () => {
        const source = readFileSync('src/ts/plugins/plugins.svelte.ts', 'utf8')
        const importer = source.slice(source.indexOf('export async function importPlugin'), source.indexOf('export async function loadPlugins'))
        const at = importer.indexOf('keepPluginSettings(pluginData, previousPlugin)')
        expect(at).toBeGreaterThan(importer.indexOf('const previousPlugin ='))
        expect(at).toBeLessThan(importer.indexOf('db.plugins[oldPluginIndex] = pluginData'))
        expect(at).toBeLessThan(importer.indexOf('await loadPlugins()'))
    })
})
