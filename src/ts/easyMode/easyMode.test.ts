import { describe, expect, test } from 'vitest'
import {
    parseEasyPrefs, urlModeOverride, defaultEasyPrefs, registerArchiveEntry, ARCHIVE_PATH,
    addonsDockWidth, CHAT_MIN, SIDE_MIN, SIDE_MOST, chooseSideTab, closeSide, easyAddons, easyPrefs, easyView, openChatBeside, openEasyAddons, openSide, sideShown, sideTabNow,
} from './state.svelte'
import { additionalHamburgerMenu, additionalSettingsMenu } from '../stores.svelte'
import { LIST_PAGE, nextLimit } from './visible'
import { shouldIllustrate, wholeMessageAnchor } from './autoIllustrate'
import { saveSlotModeFrom } from './events'
import { validateAppSkin } from '../gui/appSkin'
import gardenSkin from './gardenSkin.json'

describe('easy-mode preferences', () => {
    test('falls back to defaults for missing or broken values', () => {
        expect(parseEasyPrefs(null)).toEqual(defaultEasyPrefs)
        expect(parseEasyPrefs('{not json')).toEqual(defaultEasyPrefs)
        expect(parseEasyPrefs(JSON.stringify({ enabled: false, autoIllustrate: true, illustrateEvery: 0, homeSort: 'odd' })))
            .toEqual({ ...defaultEasyPrefs, enabled: false, autoIllustrate: true })
        expect(parseEasyPrefs(JSON.stringify({ illustrateEvery: 5, homeSort: 'name' })))
            .toEqual({ ...defaultEasyPrefs, illustrateEvery: 5, homeSort: 'name' })
        // 방주: the flip is off unless it was saved as on
        expect(defaultEasyPrefs.homeFlip).toBe(false)
        expect(parseEasyPrefs(JSON.stringify({ homeFlip: true })).homeFlip).toBe(true)
        expect(parseEasyPrefs(JSON.stringify({ homeFlip: 'yes' })).homeFlip).toBe(false)
        // (g57) the list of characters in the 이미지 tab
        expect(parseEasyPrefs(JSON.stringify({ peopleSort: 'name', peopleFlip: true }))).toMatchObject({ peopleSort: 'name', peopleFlip: true })
        expect(parseEasyPrefs(JSON.stringify({ peopleSort: 'x', peopleFlip: 1 }))).toMatchObject({ peopleSort: 'base', peopleFlip: false })
        // 방주: the size of the home's cards and which of its four boxes is unfolded
        expect(defaultEasyPrefs.homeCardSize).toBe('m')
        expect(defaultEasyPrefs.homePanel).toBe('')
        expect(parseEasyPrefs(JSON.stringify({ homeCardSize: 's', homePanel: 'sort' }))).toEqual({ ...defaultEasyPrefs, homeCardSize: 's', homePanel: 'sort' })
        expect(parseEasyPrefs(JSON.stringify({ homeCardSize: 'huge', homePanel: 'everything' }))).toEqual(defaultEasyPrefs)
        expect(parseEasyPrefs(JSON.stringify({ homePanel: 'all' })).homePanel).toBe('all')
    })

    test('URL switches override the saved mode', () => {
        expect(urlModeOverride('?classic')).toBe(false)
        expect(urlModeOverride('?easy=1')).toBe(true)
        expect(urlModeOverride('?other=1')).toBeNull()
    })
})

describe('auto illustration', () => {
    const reply = (id: string, data = '본문') => ({ role: 'char', chatId: id, data })
    const user = { role: 'user', chatId: 'u', data: '...' }

    test('fires on every Nth AI reply only', () => {
        const base = { enabled: true, alreadyDone: new Set<string>() }
        expect(shouldIllustrate({ ...base, every: 2, messages: [reply('a'), user, reply('b')] })).toBe(true)
        expect(shouldIllustrate({ ...base, every: 2, messages: [reply('a'), user, reply('b'), user, reply('c')] })).toBe(false)
        expect(shouldIllustrate({ ...base, every: 1, messages: [reply('a')] })).toBe(true)
    })

    test('skips when off, after a user turn, twice for one reply, or when an image is already there', () => {
        expect(shouldIllustrate({ enabled: false, every: 1, messages: [reply('a')], alreadyDone: new Set() })).toBe(false)
        expect(shouldIllustrate({ enabled: true, every: 1, messages: [reply('a'), user], alreadyDone: new Set() })).toBe(false)
        expect(shouldIllustrate({ enabled: true, every: 1, messages: [reply('a')], alreadyDone: new Set(['a']) })).toBe(false)
        expect(shouldIllustrate({ enabled: true, every: 1, messages: [reply('a', '글\n\n{{inlay::x}}')], alreadyDone: new Set() })).toBe(false)
        expect(shouldIllustrate({ enabled: true, every: 1, messages: [reply('a', '   ')], alreadyDone: new Set() })).toBe(false)
    })

    test('anchors the whole message so the picture goes after the reply', () => {
        const source = '<p>{{char}}가 웃었다.</p>'
        const anchor = wholeMessageAnchor({ characterId: 'c', chatId: 'h', messageId: 'm' }, source, { user: '나', char: '루카' })
        expect(anchor).toEqual({ characterId: 'c', chatId: 'h', messageId: 'm', start: 0, end: source.length, text: '루카가 웃었다.' })
    })
})

test('save-slot events default to load', () => {
    expect(saveSlotModeFrom(new CustomEvent('x', { detail: { mode: 'save' } }))).toBe('save')
    expect(saveSlotModeFrom(new CustomEvent('x'))).toBe('load')
})

test('the bundled garden skin passes the app skin validator', () => {
    const result = validateAppSkin(gardenSkin)
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
})

describe('archive entry on the classic screen', () => {
    test('is added once to the sidebar menu and the settings navigation, only where the archive page exists', () => {
        const count = () => [additionalHamburgerMenu, additionalSettingsMenu].map((menu) => menu.filter((item) => item.name === '보관함 관리' || item.name === '업데이트 확인').length)
        const before = count()
        registerArchiveEntry(false)
        expect(count()).toEqual(before)
        registerArchiveEntry(true)
        registerArchiveEntry(true)
        expect(count()).toEqual([2, 2])
        expect(additionalSettingsMenu.map((item) => item.name).filter((name) => name !== '간편 모드로 전환')).toEqual(['보관함 관리', '업데이트 확인'])
        expect(ARCHIVE_PATH).toBe('/bangju/archive')
        const entry = additionalHamburgerMenu.find((item) => item.name === '보관함 관리')
        expect(entry?.pluginName).toBe('easy-mode')
        expect(entry?.layoutKey).toBe('sidebar')
    })
})

describe('drawing a long list a page at a time', () => {
    test('adds one page and never goes past the end', () => {
        expect(nextLimit(LIST_PAGE, 1000)).toBe(LIST_PAGE * 2)
        expect(nextLimit(LIST_PAGE, LIST_PAGE + 5)).toBe(LIST_PAGE + 5)
        expect(nextLimit(0, 10, 4)).toBe(4)
        expect(nextLimit(8, 10, 4)).toBe(10)
        expect(nextLimit(10, 0)).toBe(0)
    })
})

describe('the side panel (대화 · 모듈 · 플러그인)', () => {
    const wide = (width: number) => { Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true }) }
    const state = () => `${sideShown() ? sideTabNow() : 'shut'} / kept ${easyPrefs.sideOpen ? easyPrefs.sideTab : 'shut'}`

    test('reads the kept choice, and anything odd as shut on the modules', () => {
        expect(parseEasyPrefs(JSON.stringify({ sideOpen: true, sideTab: 'chat' }))).toEqual({ ...defaultEasyPrefs, sideOpen: true, sideTab: 'chat' })
        expect(parseEasyPrefs(JSON.stringify({ sideOpen: 'yes', sideTab: 'home' }))).toEqual(defaultEasyPrefs)
        expect(parseEasyPrefs(JSON.stringify({ sideTab: 'work', sideWidth: 512.4 }))).toEqual({ ...defaultEasyPrefs, sideTab: 'work', sideWidth: 512 })
        expect(parseEasyPrefs(JSON.stringify({ light: true }))).toEqual({ ...defaultEasyPrefs, light: true })
        expect(parseEasyPrefs(JSON.stringify({ light: 'yes' }))).toEqual(defaultEasyPrefs)
        for (const sideWidth of ['600', 12, -5, 99999, null]) expect(parseEasyPrefs(JSON.stringify({ sideWidth }))).toEqual(defaultEasyPrefs)
    })

    test('stands beside the screen as wide as it was dragged, and always leaves the chat its room', () => {
        expect(addonsDockWidth(700, 500)).toBe(0)
        expect(addonsDockWidth(1280)).toBe(432)
        expect(addonsDockWidth(1280, 600)).toBe(600)
        expect(addonsDockWidth(1280, 5000)).toBe(1280 - CHAT_MIN)
        expect(addonsDockWidth(4000, 5000)).toBe(SIDE_MOST)
        expect(addonsDockWidth(1280, 10)).toBe(SIDE_MIN)
        expect(addonsDockWidth(720, 600)).toBe(720 - CHAT_MIN)
    })

    test('작품 waits for the next chat just as 대화 does', () => {
        wide(1280)
        easyView.page = 'chat'
        openSide()
        chooseSideTab('work')
        expect(state()).toBe('work / kept work')
        easyView.page = 'home'
        expect(state()).toBe('shut / kept work')
        openSide()
        expect(state()).toBe('modules / kept work')
        closeSide()
        easyView.page = 'chat'
        expect(state()).toBe('work / kept work')
        closeSide()
        easyView.page = 'home'
    })

    test('left open on 대화 it waits for the next chat, and a list opened elsewhere does not undo that', () => {
        wide(1280)
        easyView.page = 'chat'
        expect(openChatBeside()).toBe(true)
        expect(state()).toBe('chat / kept chat')
        easyView.page = 'home'
        expect(state()).toBe('shut / kept chat')
        openSide()
        expect(state()).toBe('modules / kept chat')
        chooseSideTab('plugins')
        expect(state()).toBe('plugins / kept chat')
        closeSide()
        expect(state()).toBe('shut / kept chat')
        easyView.page = 'detail'
        openEasyAddons('modules', true)
        expect(state()).toBe('modules / kept chat')
        easyAddons.kept = false
        closeSide()
        easyView.page = 'chat'
        expect(state()).toBe('chat / kept chat')
        closeSide()
        expect(state()).toBe('shut / kept shut')
        // shut on 대화: the handle on the home opens a list, not an empty tab
        easyView.page = 'home'
        openSide()
        expect(state()).toBe('modules / kept modules')
        closeSide()
    })

    test('on a phone nothing is kept, and the chat\'s settings keep their own window', () => {
        wide(1280)
        easyView.page = 'chat'
        openChatBeside()
        wide(390)
        closeSide()
        expect(easyPrefs.sideOpen).toBe(true)
        expect(openChatBeside()).toBe(false)
        openSide()
        chooseSideTab('plugins')
        expect(easyPrefs.sideTab).toBe('chat')
        wide(1280)
        closeSide()
        easyView.page = 'home'
    })
})
