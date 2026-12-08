import { describe, expect, test, vi } from 'vitest'

// The app's converter needs only an empty bot from this file; the real one pulls the whole app in.
vi.mock('src/ts/characters', () => ({
    createBlankChar: () => ({ name: '', firstMessage: '', desc: '', notes: '', creatorNotes: '', chats: [], chatPage: 0, globalLore: [], customscript: [], triggerscript: [], alternateGreetings: [], additionalAssets: [], chaId: 'new-bot-id' }),
}))

import {
    botToModuleQuestion, countBotToModule, countModuleToBot, deleteModulesQuestion, deletePluginsQuestion, matchesQuery, moduleToBotQuestion,
    moduleWays, rangeBetween, splitIds, toggleId, waysText, withIds,
    apiLabel, matchesUse, pluginUse, reconcileSeen, shortDate,
    archivePluginsQuestion, sameRecord, sizeText, orderRows,
} from './addons'
import { convertCharacterToModule, convertModuleToCharacter } from 'src/ts/interchangeability'
import { clampHandleY, parseEasyPrefs } from './state.svelte'

describe('through which ways a module is on', () => {
    const module = { id: 'm1', namespace: 'space' }

    test('each list that names the module is a way, in the order they are shown', () => {
        expect(moduleWays(module, {})).toEqual([])
        expect(moduleWays(module, { globalIds: ['m1'] })).toEqual(['global'])
        expect(moduleWays(module, { presetIds: ['m1'], botIds: ['x', 'm1'], globalIds: ['m1'], chatIds: ['m1'], personaIds: ['m1'] }))
            .toEqual(['global', 'bot', 'chat', 'persona', 'preset'])
        expect(waysText(['global', 'bot'])).toBe('전체 · 이 봇')
        expect(waysText([])).toBe('')
    })

    test('a list can name the module by its namespace, as RisuBard does', () => {
        expect(moduleWays(module, { presetIds: ['space'] })).toEqual(['preset'])
        expect(moduleWays({ id: 'm2' }, { presetIds: ['space'] })).toEqual([])
    })

    test('lists that are missing or hold broken entries are no way', () => {
        expect(moduleWays(module, { globalIds: null, botIds: undefined, personaIds: [null, undefined, ''] })).toEqual([])
        expect(moduleWays({ id: '' }, { globalIds: [''] })).toEqual([])
    })

    test('the preset link is one text with commas', () => {
        expect(splitIds(' a, b ,,c ')).toEqual(['a', 'b', 'c'])
        expect(splitIds('')).toEqual([])
        expect(splitIds(undefined)).toEqual([])
    })
})

describe('switching an id in a list', () => {
    test('puts it in, takes it out, and leaves the given list alone', () => {
        const before = ['a', 'b']
        expect(toggleId(before, 'c')).toEqual(['a', 'b', 'c'])
        expect(toggleId(before, 'a')).toEqual(['b'])
        expect(before).toEqual(['a', 'b'])
        expect(toggleId(undefined, 'a')).toEqual(['a'])
        expect(toggleId(null, '')).toEqual([])
    })
})

describe('searching the list', () => {
    test('every word must be found somewhere, capital letters do not matter', () => {
        expect(matchesQuery(['Dark World', '세계관 모듈'], 'dark 세계')).toBe(true)
        expect(matchesQuery(['Dark World', undefined], 'dark 세계')).toBe(false)
        expect(matchesQuery(['anything'], '   ')).toBe(true)
    })
})

describe('what goes over when a bot becomes a module (the app\'s own converter)', () => {
    const bot = {
        name: '숲의 마녀', creatorNotes: '노트', desc: '설명 글', firstMessage: '안녕', alternateGreetings: ['둘째', '셋째'],
        globalLore: [{ key: 'a', content: '로어' }], customscript: [{ in: 'x' }, { in: 'y' }], triggerscript: [], additionalAssets: [['a', 'b', 'png']],
        replaceGlobalNote: '', personality: '성격', scenario: '시나리오', image: 'cover',
    }

    test('the count shown before making it matches what the converter really makes', () => {
        const count = countBotToModule(bot)
        expect(count).toEqual({ lore: 1, regex: 2, trigger: 0, assets: 1, hasDesc: true, firstMessages: 3, hasGlobalNote: false })
        const made = convertCharacterToModule(bot as never)
        expect(made.name).toBe('숲의 마녀')
        expect(made.regex).toHaveLength(2)
        expect(made.assets).toHaveLength(1)
        // the bot's own lore, then the description (always on) and the first messages (marked)
        expect(made.lorebook).toHaveLength(3)
        expect(made.lorebook?.[1].content.startsWith('@@indicator character_desc')).toBe(true)
        expect(made.lorebook?.[1].alwaysActive).toBe(true)
        expect(made.lorebook?.[2].content.startsWith('@@indicator character_first_message')).toBe(true)
        // the bot itself is not touched
        expect(bot.globalLore).toHaveLength(1)
        // what the question says stays behind really stays behind
        expect(JSON.stringify(made)).not.toContain('성격')
        expect(JSON.stringify(made)).not.toContain('시나리오')
    })

    test('the question names the counts and says what stays behind', () => {
        const text = botToModuleQuestion('숲의 마녀', countBotToModule(bot))
        expect(text).toContain('로어북 1개, 정규식 2개, 트리거 0개, 추가 그림 1개')
        expect(text).toContain('항상 켜지는 로어북 항목')
        expect(text).toContain('첫 메시지 3개')
        expect(text).toContain('성격·시나리오·예시 대화')
        expect(text).toContain('이 작품은 그대로 둡니다')
        expect(text).not.toContain('글로벌 노트')
    })

    test('a bot without a description or first message says nothing about them', () => {
        const count = countBotToModule({ globalLore: null, alternateGreetings: null })
        expect(count).toEqual({ lore: 0, regex: 0, trigger: 0, assets: 0, hasDesc: false, firstMessages: 0, hasGlobalNote: false })
        const text = botToModuleQuestion('빈 봇', count)
        expect(text).not.toContain('항상 켜지는')
        expect(text).not.toContain('첫 메시지')
    })
})

describe('what a module becomes as a bot (the app\'s own converter)', () => {
    test('a module made from a bot goes back with its description and first messages in their own boxes', () => {
        const made = convertCharacterToModule({
            name: '숲의 마녀', creatorNotes: '노트', desc: '설명 글', firstMessage: '안녕', alternateGreetings: ['둘째'],
            globalLore: [{ key: 'a', content: '로어' }], customscript: [], triggerscript: [], additionalAssets: [], image: 'cover',
        } as never)
        const count = countModuleToBot(made)
        expect(count).toEqual({ lore: 1, regex: 0, trigger: 0, assets: 0, hasDesc: true, hasFirstMessage: true })
        const bot = convertModuleToCharacter(made)
        expect(bot.name).toBe('숲의 마녀')
        expect(bot.desc).toBe('설명 글')
        expect(bot.firstMessage).toBe('안녕')
        expect(bot.alternateGreetings).toEqual(['둘째'])
        expect(bot.globalLore).toHaveLength(1)
        expect(bot.chaId).toBeTruthy()
        // the module is not touched (its marked entries are still there)
        expect(made.lorebook).toHaveLength(3)
    })

    test('a plain module leaves the description and the first message empty: nothing is made up', () => {
        const module = { id: 'm', name: '세계관', description: '모듈 설명', lorebook: [{ key: 'k', content: '내용' }], regex: [{}], trigger: [], assets: [] }
        const count = countModuleToBot(module)
        expect(count).toEqual({ lore: 1, regex: 1, trigger: 0, assets: 0, hasDesc: false, hasFirstMessage: false })
        const bot = convertModuleToCharacter(module as never)
        expect(bot.desc).toBe('')
        expect(bot.firstMessage).toBe('')
        expect(bot.creatorNotes).toBe('모듈 설명')
        const text = moduleToBotQuestion('세계관', count)
        expect(text).toContain('설명: 모듈에 표시된 항목이 없어 비워 둡니다')
        expect(text).toContain('첫 메시지: 모듈에 표시된 항목이 없어 비워 둡니다')
        expect(text).toContain('모듈은 그대로 둡니다')
    })
})

describe('the top row buttons setting', () => {
    test('is on the right unless the left was chosen', () => {
        expect(parseEasyPrefs('{}').topButtons).toBe('right')
        expect(parseEasyPrefs('{"topButtons":"left"}').topButtons).toBe('left')
        expect(parseEasyPrefs('{"topButtons":"up"}').topButtons).toBe('right')
        expect(parseEasyPrefs(null).topButtons).toBe('right')
    })
})

describe('several at once', () => {
    test('a list takes all of the ids, or loses all of them, and keeps its order', () => {
        const before = ['a', 'b']
        expect(withIds(before, ['c', 'a', 'd'], true)).toEqual(['a', 'b', 'c', 'd'])
        expect(withIds(before, ['a', 'x'], false)).toEqual(['b'])
        expect(before).toEqual(['a', 'b'])
        expect(withIds(null, ['a', '', 'a'], true)).toEqual(['a'])
        expect(withIds(undefined, [], false)).toEqual([])
    })

    test('a Shift press takes everything between two places, whichever came first', () => {
        const keys = ['a', 'b', 'c', 'd', 'e']
        expect(rangeBetween(keys, 1, 3)).toEqual(['b', 'c', 'd'])
        expect(rangeBetween(keys, 3, 1)).toEqual(['b', 'c', 'd'])
        expect(rangeBetween(keys, 2, 2)).toEqual(['c'])
        expect(rangeBetween(keys, -4, 99)).toEqual(keys)
        expect(rangeBetween([], 0, 3)).toEqual([])
    })

    test('the question before modules are deleted names them and says what leans on them', () => {
        const plain = deleteModulesQuestion(['세계관'], { on: 0, tiedBots: 0 })
        expect(plain).toContain('모듈 1개를 지웁니다: "세계관"')
        expect(plain).toContain('되돌릴 수 없습니다')
        expect(plain).not.toContain('켜져 있습니다')
        expect(plain).not.toContain('묶어 둔')
        const used = deleteModulesQuestion(['a', 'b', 'c', 'd', 'e', 'f', ''], { on: 2, tiedBots: 3 })
        expect(used).toContain('모듈 7개를 지웁니다: "a", "b", "c", "d", "e" 외 2개')
        expect(used).toContain('2개는 지금 "전체"로 켜져 있습니다')
        expect(used).toContain('묶어 둔 작품이 3개')
    })

    test('the question before plugins are deleted says their saved values stay', () => {
        const text = deletePluginsQuestion(['번역 도우미', ''], 1)
        expect(text).toContain('플러그인 2개를 지웁니다: "번역 도우미", "(이름 없음)"')
        expect(text).toContain('자기 설정값은 앱에 남습니다')
        expect(text).toContain('1개는 지금 켜져 있습니다')
        expect(deletePluginsQuestion(['a'], 0)).not.toContain('켜져 있습니다')
    })
})

describe('where the handle sits', () => {
    test('stays on the screen, and a broken value means the middle', () => {
        expect(clampHandleY(0.3)).toBe(0.3)
        expect(clampHandleY(0)).toBe(0.12)
        expect(clampHandleY(5)).toBe(0.88)
        expect(clampHandleY('x')).toBe(0.5)
        expect(clampHandleY(undefined)).toBe(0.5)
        expect(parseEasyPrefs('{"handleY":0.7}').handleY).toBe(0.7)
        expect(parseEasyPrefs('{}').handleY).toBe(0.5)
    })
})

describe('what a plugin row says', () => {
    test('the API version is named as the app names it', () => {
        expect(apiLabel('3.0')).toBe('API V3.0')
        expect(apiLabel('2.1')).toBe('API V2.1')
        expect(apiLabel(2)).toBe('API V2')
        expect(apiLabel(1)).toBe('API V1')
        expect(apiLabel(undefined)).toBe('')
    })

    test('on the first look no plugin gets a date: nothing is made up', () => {
        const seen = reconcileSeen(null, [{ name: 'a', versionOfPlugin: '1.0' }, { name: 'b' }], 1000)
        expect(seen).toEqual({ a: { v: '1.0', at: null }, b: { v: '', at: null } })
    })

    test('a version that changed since the last look gets today; one that did not keeps what it had', () => {
        const before = { a: { v: '1.0', at: null }, b: { v: '2.0', at: 500 } }
        const seen = reconcileSeen(before, [{ name: 'a', versionOfPlugin: '1.1' }, { name: 'b', versionOfPlugin: '2.0' }], 1000)
        expect(seen).toEqual({ a: { v: '1.1', at: 1000 }, b: { v: '2.0', at: 500 } })
    })

    test('a plugin that is new since the last look gets today, one that is gone is forgotten, broken entries are replaced', () => {
        const before = { gone: { v: '1', at: 5 }, odd: 'x' as never }
        const seen = reconcileSeen(before, [{ name: 'new', versionOfPlugin: '0.1' }, { name: 'odd', versionOfPlugin: '3' }, { name: '' }], 1000)
        expect(seen).toEqual({ new: { v: '0.1', at: 1000 }, odd: { v: '3', at: 1000 } })
        expect(reconcileSeen({}, [{ name: 'a', versionOfPlugin: '1' }], 7)).toEqual({ a: { v: '1', at: 7 } })
    })

    test('a date is written short', () => {
        expect(shortDate(new Date(2026, 11, 9, 3, 0).getTime())).toBe('26. 12. 9.')
    })

    test('where a plugin put its buttons says where it is used', () => {
        expect(pluginUse({ home: 2, chat: 0 })).toBe('home')
        expect(pluginUse({ home: 0, chat: 1 })).toBe('chat')
        expect(pluginUse({ home: 1, chat: 1 })).toBe('both')
        expect(pluginUse({ home: 0, chat: 0 })).toBe('none')
        expect(pluginUse(undefined)).toBe('unknown')
        expect(matchesUse('both', 'home')).toBe(true)
        expect(matchesUse('both', 'chat')).toBe(true)
        expect(matchesUse('home', 'chat')).toBe(false)
        expect(matchesUse('unknown', 'other')).toBe(true)
        expect(matchesUse('none', 'other')).toBe(true)
        expect(matchesUse('chat', '')).toBe(true)
    })
})

describe('the plugin archive', () => {
    test('what came back is trusted only when it is the same letter for letter', () => {
        const record = { name: 'a', script: '//x\n한글', realArg: { level: 3 }, enabled: true }
        expect(sameRecord(JSON.parse(JSON.stringify(record)), record)).toBe(true)
        expect(sameRecord({ ...record, script: '//x\n한글 ' }, record)).toBe(false)
        expect(sameRecord({ ...record, enabled: false }, record)).toBe(false)
        expect(sameRecord(undefined, record)).toBe(false)
        expect(sameRecord(null, null)).toBe(false)
    })

    test('the question says the plugins leave the app and can come back as they were', () => {
        const text = archivePluginsQuestion(['번역 도우미', '모듈 매니저'], 1)
        expect(text).toContain('플러그인 2개를 보관함으로 옮깁니다: "번역 도우미", "모듈 매니저"')
        expect(text).toContain('앱에서는 빠집니다')
        expect(text).toContain('다시 불러올 수 있습니다')
        expect(text).toContain('1개는 지금 켜져 있습니다')
        expect(archivePluginsQuestion(['a'], 0)).not.toContain('켜져 있습니다')
    })

    test('a size is written short', () => {
        expect(sizeText(512)).toBe('512B')
        expect(sizeText(12 * 1024)).toBe('12KB')
        expect(sizeText(1.4 * 1024 * 1024)).toBe('1.4MB')
        expect(sizeText(-1)).toBe('')
    })
})

describe('the order of the list', () => {
    const rows = [{ name: '나무', size: 5 }, { name: 'Zeta 10', size: 50 }, { name: '가람', size: 50 }, { name: 'zeta 2', size: 1 }]
    type Row = { name: string; size: number }
    const nameOf = (row: Row) => row.name
    const sizeOf = (row: Row) => row.size

    test('the app\'s own order is kept unless another is chosen, and the given list is never changed', () => {
        const before = rows.map(nameOf).join()
        expect(orderRows(rows, '', nameOf, sizeOf).map(nameOf).join()).toBe(before)
        orderRows(rows, 'name', nameOf, sizeOf)
        orderRows(rows, 'size', nameOf, sizeOf)
        expect(rows.map(nameOf).join()).toBe(before)
    })

    test('by name: capital letters do not matter and numbers count as numbers', () => {
        const names = orderRows(rows, 'name', nameOf, sizeOf).map(nameOf)
        expect(names.indexOf('zeta 2')).toBeLessThan(names.indexOf('Zeta 10'))
        expect(names.indexOf('가람')).toBeLessThan(names.indexOf('나무'))
    })

    test('the newest first is the app\'s list backwards (the app puts a new one at the end)', () => {
        expect(orderRows(rows, 'new', nameOf, sizeOf).map(nameOf)).toEqual(['zeta 2', '가람', 'Zeta 10', '나무'])
    })

    test('the biggest first; of the same size, the one that came first in the app stays first', () => {
        expect(orderRows(rows, 'size', nameOf, sizeOf).map(nameOf)).toEqual(['Zeta 10', '가람', '나무', 'zeta 2'])
    })
})
