import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { aliveEdit, endLife, newLife, pluginsBusy, whileAlive } from './pluginLife'

const never = () => new Promise<string>(() => {})
describe('a plugin that is stopped leaves nobody waiting (g49)', () => {
    it('an answer that comes is given on; one that does not come is over when the plugin is stopped', async () => {
        const life = newLife('pm')
        expect(await whileAlive(life, async () => 'answer', () => 'stopped')).toBe('answer')
        expect(pluginsBusy()).toBe(false)
        const waiting = whileAlive(life, never, () => 'stopped')
        expect(pluginsBusy()).toBe(true)
        endLife('pm')
        expect(await waiting).toBe('stopped')
        expect(pluginsBusy()).toBe(false)
        // whoever still holds its function gets an end at once, and the plugin started anew is another life
        const later = newLife('pm')
        expect(await whileAlive(life, never, () => 'stopped')).toBe('stopped')
        expect(await whileAlive(later, async () => 'new', () => 'stopped')).toBe('new')
    })
    it('an error of the plugin goes on as it was, and nobody is counted as waiting afterwards', async () => {
        const life = newLife('bad')
        await expect(whileAlive(life, async () => { throw new Error('its own') }, () => 'stopped')).rejects.toThrow('its own')
        await expect(whileAlive(life, () => { throw new Error('at once') }, () => 'stopped')).rejects.toThrow('at once')
        expect(pluginsBusy()).toBe(false)
        endLife('bad'); endLife('bad'); endLife('unknown')
    })
    it('what changes a text gives it back as it was once stopped, and the same function always has the same stand-in (so that it can be taken out)', async () => {
        const life = newLife('edit')
        const loud = async (text: string, mark: string) => text.toUpperCase() + mark
        expect(aliveEdit(life, loud)).toBe(aliveEdit(life, loud))
        expect(await aliveEdit(life, loud)('hi', '!')).toBe('HI!')
        const slow = aliveEdit(life, never as unknown as (text: string) => Promise<string>)('hi')
        endLife('edit')
        expect(await slow).toBe('hi')
        expect(await aliveEdit(life, loud)('hi', '!')).toBe('hi')
    })
    it('RisuBard\'s file uses it for everything a plugin hands to the app and the app waits for', () => {
        const source = readFileSync('src/ts/plugins/apiV3/v3.svelte.ts', 'utf8')
        expect(source).toContain('const life = newLife(plugin.name)')
        expect(source.match(/endLife\(pluginName\)/g)?.length).toBe(1)
        expect(source).toContain('whileAlive(life, () => func(arg, abortSignal)')
        expect(source).not.toMatch(/(add|remove)Risu(Replacer|ScriptHandler): oldApis\./)
        expect(source).toContain('addPluginUnloadCallback(plugin.name, () => oldApis.removeRisuReplacer(name, aliveEdit(life, func as any)))')
    })
    it('방주 starts plugins again in one place only', () => {
        for (const file of ['src/ts/easyMode/addonArchive.ts', 'src/lib/EasyMode/EasyAddons.svelte', 'src/lib/EasyMode/EasyPluginEdit.svelte', 'src/lib/EasyMode/EasyPluginPermissions.svelte']) expect(readFileSync(file, 'utf8')).not.toContain('loadPlugins')
        expect(readFileSync('src/ts/easyMode/addonsApply.ts', 'utf8').match(/loadPlugins\(\)/g)?.length).toBe(1)
    })
})
