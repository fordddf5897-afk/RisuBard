import { describe, expect, test, vi } from 'vitest'

// The app's converter needs only an empty bot from this file; the real one pulls the whole app in.
vi.mock('src/ts/characters', () => ({
    createBlankChar: () => ({ name: '', firstMessage: '', desc: '', notes: '', creatorNotes: '', chats: [], chatPage: 0, globalLore: [], customscript: [], triggerscript: [], alternateGreetings: [], additionalAssets: [], chaId: 'new-bot-id' }),
}))

import {
    botToModuleQuestion, countBotToModule, countModuleToBot, matchesQuery, moduleToBotQuestion, moduleWays, splitIds, toggleId, waysText,
} from './addons'
import { convertCharacterToModule, convertModuleToCharacter } from 'src/ts/interchangeability'
import { parseEasyPrefs } from './state.svelte'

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
