import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// 방주(g44): the update screen tells which of RisuBard's own files 방주 changed (server/node/bangju/touched.json).
// Every such place carries a mark in a comment ("easy-mode:" or "bangju"), so the list is held against the marks.
const ROOT = join(__dirname, '../../..')
const OURS = [/^src\/lib\/EasyMode\//, /^src\/ts\/easyMode\//, /^server\/node\/bangju\//]
const MARK = /(\/\/|\/\*|<!--) ?(easy-mode|bangju)\b/

function marked(folder: string): string[] {
    return readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
        const path = `${folder}/${entry.name}`
        if (entry.isDirectory()) return entry.name === 'node_modules' || OURS.some((ours) => ours.test(`${path}/`)) ? [] : marked(path)
        if (!/\.(svelte|ts|cjs|js|css)$/.test(entry.name) || /\.test\.[cm]?[jt]s$/.test(entry.name)) return []
        return MARK.test(readFileSync(join(ROOT, path), 'utf8')) ? [relative(ROOT, join(ROOT, path)).replaceAll('\\', '/')] : []
    })
}

describe('the list of RisuBard files that 방주 changed', () => {
    const { places } = JSON.parse(readFileSync(join(ROOT, 'server/node/bangju/touched.json'), 'utf8')) as { places: { file: string; group: string; where: string; what: string }[] }

    it('names exactly the files that carry a mark', () => {
        expect(places.map((place) => place.file).sort()).toEqual([...marked('src'), ...marked('server/node')].sort())
    })

    it('says of each where it is and what was changed', () => {
        for (const place of places) {
            expect(['screen', 'model', 'server'], place.file).toContain(place.group)
            expect(place.where.length, place.file).toBeGreaterThan(1)
            expect(place.what.length, place.file).toBeGreaterThan(9)
        }
        expect(new Set(places.map((place) => place.file)).size).toBe(places.length)
    })
})
