import { describe, expect, test, vi } from 'vitest'

// The app's converter needs only an empty bot from this file; the real one pulls the whole app in.
vi.mock('src/ts/characters', () => ({
    createBlankChar: () => ({ name: '', firstMessage: '', desc: '', notes: '', creatorNotes: '', chats: [], chatPage: 0, globalLore: [], customscript: [], triggerscript: [], alternateGreetings: [], additionalAssets: [], chaId: 'new-bot-id' }),
}))

import {
    botToModuleQuestion, countBotToModule, countModuleToBot, deleteModulesQuestion, deletePluginsQuestion, matchesQuery, moduleToBotQuestion,
    moduleWays, rangeBetween, splitIds, toggleId, waysText, withIds,
    apiLabel, matchesUse, pluginUse, reconcileSeen, shortDate,
    archivePluginsQuestion, sameRecord, sizeText, orderRows, orderLabel,
    storedOf, withoutStored, storedAgainst, withStored, restoreStoredQuestion, keptStoredLine, STORED_CHOICES,
    KEPT_NOTICE, shellOf, isKeptShell, shellChanged, keptModuleState, archiveModulesQuestion, restoreModuleQuestion, purgeModuleQuestion,
    goneTies, pictureNamesOf, picturesOf, rollbackPluginQuestion,
    inChunks, progressText,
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

describe('the models chosen for RisuBard\'s own screens (g37)', () => {
    const none = { persona: '', lore: '', firstMessage: '', loreAnalysis: '' }
    test('nothing is chosen until something is; what is kept is read back for the four screens only', () => {
        expect(parseEasyPrefs(null).helperAt).toEqual(none)
        expect(parseEasyPrefs('{}').helperAt).toEqual(none)
        expect(parseEasyPrefs('not json').helperAt).toEqual(none)
        expect(parseEasyPrefs('{"helperAt":{"persona":"p-1","lore":"@legacy","firstMessage":"@as-before","loreAnalysis":7,"other":"x"}}').helperAt)
            .toEqual({ persona: 'p-1', lore: '@legacy', firstMessage: '@as-before', loreAnalysis: '' })
        expect(parseEasyPrefs('{"helperAt":"x","helperModel":"p-9"}')).toMatchObject({ helperModel: 'p-9', helperAt: none })
    })
    test('each reading gives a value of its own: changing one does not change the defaults or another reading', () => {
        const first = parseEasyPrefs(null)
        first.helperAt.persona = 'p-1'
        expect(parseEasyPrefs(null).helperAt.persona).toBe('')
        expect(parseEasyPrefs('broken').helperAt.persona).toBe('')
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

    test('the order of an object\'s fields does not matter (the server puts records together in its own order); the order of a list does', () => {
        expect(sameRecord({ name: 'a', id: '1', lorebook: [{ key: 'x', content: 'y' }] }, { lorebook: [{ content: 'y', key: 'x' }], id: '1', name: 'a' })).toBe(true)
        expect(sameRecord({ list: [1, 2] }, { list: [2, 1] })).toBe(false)
        expect(sameRecord({ a: 1 }, { a: 1, b: 2 })).toBe(false)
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

    test('each order can be turned round; the app\'s own order has no other way and stays', () => {
        expect(orderRows(rows, 'size', nameOf, sizeOf, true).map(nameOf)).toEqual(['zeta 2', '나무', '가람', 'Zeta 10'])
        expect(orderRows(rows, 'new', nameOf, sizeOf, true).map(nameOf)).toEqual(rows.map(nameOf))
        expect(orderRows(rows, 'name', nameOf, sizeOf, true).map(nameOf)).toEqual(orderRows(rows, 'name', nameOf, sizeOf).map(nameOf).reverse())
        expect(orderRows(rows, '', nameOf, sizeOf, true).map(nameOf)).toEqual(rows.map(nameOf))
    })

    test('the chooser names each order the way it is shown', () => {
        expect(['', 'name', 'new', 'size'].map((order) => orderLabel(order as never, false))).toEqual(['정렬: 기본', '이름', '최근 추가', '용량 큰 것'])
        expect(['', 'name', 'new', 'size'].map((order) => orderLabel(order as never, true))).toEqual(['정렬: 기본', '이름 거꾸로', '오래된 추가', '용량 작은 것'])
    })
})

describe('a module kept in the archive leaves a shell in the app', () => {
    const record = {
        name: '세계관', description: '원래 설명', id: 'm-1', namespace: 'world',
        lorebook: [{ key: '숲', content: '깊은 숲 assets/in-text.png' }], regex: [{ in: 'a', out: 'b' }], trigger: [{ effect: [] }],
        assets: [['숲 그림', 'assets/forest.png', 'png'], ['탑 그림', 'assets/tower.webp', 'webp']], icon: 'assets/icon.png', hideIcon: true,
        lowLevelAccess: true, backgroundEmbedding: '<style></style>', customModuleToggle: '토글', updateLineage: 'line', updateBase: 'assets/base.bin',
    }

    test('the shell keeps who the module is and which pictures are its own, and nothing of its inside', () => {
        const shell = shellOf(record, 1700000000000, ['assets/in-text.png', 'assets/base.bin'])
        expect(Object.keys(shell).sort()).toEqual(['assets', 'bangjuKept', 'description', 'hideIcon', 'icon', 'id', 'name', 'namespace'])
        expect(shell.id).toBe('m-1')
        expect(shell.name).toBe('세계관')
        expect(shell.namespace).toBe('world')   // bots tie a module by its id or by this
        expect(shell.assets).toEqual(record.assets)
        expect(shell.icon).toBe('assets/icon.png')
        expect(shell.description).toBe(KEPT_NOTICE)
        expect(shell.bangjuKept).toEqual({ at: 1700000000000, refs: ['assets/in-text.png', 'assets/base.bin'] })
    })

    test('the shell is a copy: changing it later does not reach the record that was kept', () => {
        const shell = shellOf(record, 1)
        ;(shell.assets as string[][])[0][1] = 'assets/other.png'
        expect(record.assets[0][1]).toBe('assets/forest.png')
    })

    test('a module without pictures, icon or namespace gets a shell without them (nothing is made up)', () => {
        const shell = shellOf({ name: '', description: '', id: 'm-2', lorebook: [] }, 5)
        expect(Object.keys(shell).sort()).toEqual(['bangjuKept', 'description', 'id', 'name'])
        expect(shell.name).toBe('')
    })

    test('the words of the shell are the ones that were agreed', () => {
        expect(KEPT_NOTICE).toBe('[방주 보관 중] 이 모듈의 내용(로어북·정규식·트리거)은 방주 보관함에 맡겨져 있어 지금은 작동하지 않습니다. 간편 모드 → 옆 창 → 모듈 → 보관함에서 불러오면 그대로 돌아옵니다. 불러오기 전에는 이 모듈을 고치거나 지우지 마세요.')
    })

    test('a shell is told from a module, and a shell something was put into from an untouched one', () => {
        const shell = shellOf(record, 1)
        expect(isKeptShell(shell)).toBe(true)
        expect(isKeptShell(record)).toBe(false)
        expect(isKeptShell(undefined)).toBe(false)
        expect(shellChanged(shell)).toBe(false)
        expect(shellChanged({ ...shell, lorebook: [], regex: [], cjs: '', lowLevelAccess: false })).toBe(false)   // empty things are nothing
        expect(shellChanged({ ...shell, lorebook: [{ key: 'x' }] })).toBe(true)
        expect(shellChanged({ ...shell, mcp: { url: 'https://example.invalid' } })).toBe(true)
        expect(shellChanged({ ...shell, description: '내가 고친 설명' })).toBe(false)   // its own fields may be reworded
    })

    test('where a kept module stands in the app', () => {
        const shell = shellOf(record, 1)
        expect(keptModuleState(shell)).toBe('shell')
        expect(keptModuleState({ ...shell, regex: [{ in: 'a' }] })).toBe('changed')
        expect(keptModuleState(record)).toBe('whole')
        expect(keptModuleState(undefined)).toBe('gone')
    })

    test('the questions say what happens, and name what leans on the module', () => {
        const ask = archiveModulesQuestion(['세계관', '문체'], { on: 1, tiedBots: 2 })
        expect(ask).toContain('모듈 2개를 보관함으로 옮깁니다')
        expect(ask).toContain('빈 모듈')
        expect(ask).toContain('그림 파일은 그 자리에 그대로')
        expect(ask).toContain('1개는 지금 "전체"로 켜져 있습니다')
        expect(ask).toContain('작품이 2개')
        expect(archiveModulesQuestion(['세계관'], { on: 0, tiedBots: 0 })).not.toContain('켜져 있습니다')

        expect(restoreModuleQuestion('세계관', 'changed')).toContain('덮어씁니다')
        expect(restoreModuleQuestion('세계관', 'gone')).toContain('빈 모듈이 없습니다')
        expect(restoreModuleQuestion('', 'gone')).toContain('(이름 없음)')

        expect(purgeModuleQuestion('세계관', 'shell', { on: 1, tiedBots: 3 })).toContain('빈 모듈도 같이 지웁니다')
        expect(purgeModuleQuestion('세계관', 'shell', { on: 1, tiedBots: 3 })).toContain('작품이 3개')
        expect(purgeModuleQuestion('세계관', 'changed', { on: 1, tiedBots: 3 })).toContain('그대로 둡니다')
        expect(purgeModuleQuestion('세계관', 'changed', { on: 1, tiedBots: 3 })).not.toContain('작품이 3개')
        expect(purgeModuleQuestion('세계관', 'gone', { on: 0, tiedBots: 0 })).toContain('되돌릴 수 없습니다')
    })
})

describe('ties to modules that are gone', () => {
    test('a tie counts as gone only when no module answers to it by id or by namespace (a shell still answers)', () => {
        const modules = [{ id: 'm-1', namespace: 'world' }, { id: 'm-2' }]
        expect(goneTies(['m-1', 'world', 'm-2', 'dead', 'dead-ns'], modules)).toEqual(['dead', 'dead-ns'])
        expect(goneTies(['m-1'], modules)).toEqual([])
        expect(goneTies(undefined, modules)).toEqual([])
        expect(goneTies(['x'], undefined)).toEqual(['x'])
    })
})

describe('the picture files of a module', () => {
    const module = { assets: [['a', 'assets/one.png', 'png'], ['b', 'assets/two.webp', 'webp'], ['again', 'assets/one.png', 'png'], ['bad'], 7], icon: 'assets/icon.png' }

    test('each file is named once, by its file name', () => {
        expect(pictureNamesOf(module)).toEqual(['one.png', 'two.webp', 'icon.png'])
        expect(pictureNamesOf({})).toEqual([])
        expect(pictureNamesOf(null)).toEqual([])
    })

    test('their room is the sum of the sizes that are known (a file the server does not have counts as nothing)', () => {
        expect(picturesOf(module, { 'one.png': 1000, 'icon.png': 50 })).toEqual({ count: 3, bytes: 1050 })
        expect(picturesOf({ assets: [] }, {})).toEqual({ count: 0, bytes: 0 })
    })
})

describe('going back to the version before an update', () => {
    test('the question names both versions and says the present one is not kept', () => {
        const ask = rollbackPluginQuestion('모듈 매니저', '2.2.3', '2.2.2')
        expect(ask).toContain('v2.2.3 → v2.2.2')
        expect(ask).toContain('지금 버전은 남지 않습니다')
        expect(rollbackPluginQuestion('x', '', '')).toContain('지금 버전 → 이전 버전')
    })
})

describe('many at once', () => {
    test('a long list is cut into pieces of at most the size, in order, with nothing lost', () => {
        expect(inChunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
        expect(inChunks([1, 2], 5)).toEqual([[1, 2]])
        expect(inChunks([], 3)).toEqual([])
        expect(inChunks([1, 2, 3], 0)).toEqual([[1], [2], [3]])
    })

    test('how far a move is: the count, then the speed and the time left once something was handled', () => {
        expect(progressText(0, 150, 0)).toBe('0 / 150')
        expect(progressText(0, 150, 4000)).toBe('0 / 150')
        expect(progressText(12, 150, 3750)).toBe('12 / 150 · 1초에 3.2개 · 약 44초 남음')
        expect(progressText(100, 1000, 5000)).toBe('100 / 1000 · 1초에 20개 · 약 45초 남음')
        expect(progressText(2, 50, 10000)).toBe('2 / 50 · 1개에 5초 · 약 4분 남음')
        expect(progressText(150, 150, 30000)).toBe('150 / 150 · 1초에 5개')
    })
})

describe('what a plugin stored in the app (pluginCustomStorage)', () => {
    const storage = { 'halo:save': 'big', 'halo:opt': { b: 2, a: 1 }, 'other:x': 'x', 'old-key': 'no owner', 'halo:zero': 0 }
    const meta = {
        'halo:save': { plugin: 'halo', updatedAt: 10 }, 'halo:opt': { plugin: 'halo', updatedAt: 20 }, 'halo:zero': { plugin: 'halo', updatedAt: 30 },
        'other:x': { plugin: 'other', updatedAt: 40 }, 'halo:never': { plugin: 'halo', updatedAt: 50 },
    }

    test('only the keys recorded as written by that plugin, and only those that are in the store', () => {
        const mine = storedOf(storage, meta, 'halo')
        expect(mine.count).toBe(3)
        expect(mine.stored).toEqual({ 'halo:save': 'big', 'halo:opt': { b: 2, a: 1 }, 'halo:zero': 0 })
        expect(mine.owners).toEqual({ 'halo:save': { plugin: 'halo', updatedAt: 10 }, 'halo:opt': { plugin: 'halo', updatedAt: 20 }, 'halo:zero': { plugin: 'halo', updatedAt: 30 } })
        // a key with no owner record belongs to nobody: it is never taken
        expect(Object.keys(storedOf(storage, meta, 'nobody').stored)).toEqual([])
        expect(storedOf(storage, meta, '').count).toBe(0)
        expect(storedOf(undefined, undefined, 'halo').count).toBe(0)
        expect(storedOf([], 'x', 'halo').count).toBe(0)
    })

    test('taking keys out leaves the others and changes nothing that was given', () => {
        const before = JSON.stringify([storage, meta])
        const next = withoutStored(storage, meta, ['halo:save', 'halo:opt', 'halo:zero'])
        expect(next.storage).toEqual({ 'other:x': 'x', 'old-key': 'no owner' })
        expect(next.meta).toEqual({ 'other:x': { plugin: 'other', updatedAt: 40 }, 'halo:never': { plugin: 'halo', updatedAt: 50 } })
        expect(JSON.stringify([storage, meta])).toBe(before)
    })

    test('kept data against the store: not there, the same, another value', () => {
        const kept = { 'halo:save': 'big', 'halo:opt': { a: 1, b: 2 }, 'halo:zero': 1, 'halo:back': 'gone from the app' }
        expect(storedAgainst(storage, kept)).toEqual({ missing: ['halo:back'], same: ['halo:save', 'halo:opt'], differ: ['halo:zero'] })
        expect(storedAgainst(undefined, kept).missing).toHaveLength(4)
        expect(storedAgainst(storage, null)).toEqual({ missing: [], same: [], differ: [] })
    })

    test('putting kept data back: missing keys always go in; a key with another value follows the choice', () => {
        const app = { 'other:x': 'x', 'halo:zero': 0 }
        const appMeta = { 'other:x': { plugin: 'other', updatedAt: 40 }, 'halo:zero': { plugin: 'halo', updatedAt: 99 } }
        const kept = { stored: { 'halo:save': 'big', 'halo:zero': 7 }, owners: { 'halo:save': { plugin: 'halo', updatedAt: 10 }, 'halo:zero': { plugin: 'halo', updatedAt: 30 } } }
        const before = JSON.stringify([app, appMeta])
        const keepCurrent = withStored(app, appMeta, kept, 'current')
        expect(keepCurrent.storage).toEqual({ 'other:x': 'x', 'halo:zero': 0, 'halo:save': 'big' })
        expect(keepCurrent.meta['halo:zero']).toEqual({ plugin: 'halo', updatedAt: 99 })
        expect([keepCurrent.put, keepCurrent.left]).toEqual([1, 1])
        const takeKept = withStored(app, appMeta, kept, 'kept')
        expect(takeKept.storage).toEqual({ 'other:x': 'x', 'halo:zero': 7, 'halo:save': 'big' })
        expect(takeKept.meta['halo:zero']).toEqual({ plugin: 'halo', updatedAt: 30 })
        expect([takeKept.put, takeKept.left]).toEqual([2, 0])
        expect(JSON.stringify([app, appMeta])).toBe(before)
        // nothing kept: nothing changes
        expect(withStored(app, appMeta, {}, 'kept')).toEqual({ storage: app, meta: appMeta, put: 0, left: 0 })
    })

    test('the words', () => {
        expect(archivePluginsQuestion(['A'], 0, { count: 3, bytes: 2048 })).toContain('저장해 둔 자료 3개(2KB)도 같이 보관함으로 옮깁니다')
        expect(archivePluginsQuestion(['A'], 0, { count: 3, bytes: 2048 })).toContain('주인이 기록되지 않은 자료는 옮기지 않고 앱에 그대로 둡니다')
        expect(archivePluginsQuestion(['A'], 0, { count: 0, bytes: 0 })).not.toContain('저장해 둔 자료')
        expect(archivePluginsQuestion(['A'], 0)).not.toContain('저장해 둔 자료')
        expect(restoreStoredQuestion('HALO', 5, 2)).toBe('"HALO"와(과) 같이 보관해 둔 저장 자료 5개 가운데 2개는, 앱에 지금 다른 값이 들어 있습니다(보관한 뒤에 다시 쓰인 값입니다). 어느 쪽을 남길까요? 고르지 않은 쪽의 2개 값은 사라집니다.')
        expect(STORED_CHOICES).toEqual(['보관해 둔 값으로 바꾸고 불러오기', '앱에 지금 있는 값을 두고 불러오기', '불러오지 않기'])
        expect(keptStoredLine(4, 3 * 1024 * 1024)).toBe('저장 자료 4개 · 3.0MB도 같이 보관됨')
        expect(keptStoredLine(0, 0)).toBe('')
    })
})
