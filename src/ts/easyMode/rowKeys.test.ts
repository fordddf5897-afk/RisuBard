import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rowKeys } from './rowKeys'

describe('one key for each line of a list', () => {
    it('keeps the line\'s own key, and numbers the ones that come again', () => {
        expect(rowKeys(['a', 'b', 'a', 'a'], (row) => row)).toEqual(['a', 'b', 'a\n2', 'a\n3'])
        expect(rowKeys([{ id: 1 }, {}, { id: null }, {}] as { id?: unknown }[], (row) => row.id)).toEqual(['1', '', '\n2', '\n3'])
        expect(rowKeys([], (row) => row)).toEqual([])
    })
    it('never the same twice, whatever the keys look like', () => {
        const odd = ['a\n2', 'a', 'a', 'a\n2', 'a', '\n2', '', '']
        expect(new Set(rowKeys(odd, (row) => row)).size).toBe(odd.length)
    })
    it('lists whose keys come from saved data or a plugin use it', () => {
        // (these were found to be able to hold the same key twice; a plain key there stops the whole screen)
        const plain = [/\{#each [^\n]* \((row\.module\.id|row\.plugin\.name|row\.item\.id|menu\.id|persona\.id|work\.chaId|row\.chaId|item\.id|line\.key|line\.text|note|script\.comment|entry\.skin\.id|option\.value)\)\}/]
        for (const file of readdirSync('src/lib/EasyMode').filter((name) => name.endsWith('.svelte'))) {
            const source = readFileSync(`src/lib/EasyMode/${file}`, 'utf8')
            for (const pattern of plain) expect(`${file}: ${pattern.exec(source)?.[0] ?? ''}`).toBe(`${file}: `)
        }
    })
})
