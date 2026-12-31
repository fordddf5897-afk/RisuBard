// Easy-mode switches and screen state. Preferences are per device (local storage),
// so nothing is added to the RisuAI database and backups stay upstream-compatible.
import type { PeopleSort } from './assetPeople'
import { openUpdatePopup } from './updatePopup'
import { writable } from 'svelte/store'
import { additionalHamburgerMenu, additionalSettingsMenu, settingsOpen, loadedStore, type MenuDef } from '../stores.svelte'
import { isNodeServer } from '../platform'
import { startStartupWatch } from './startupWatch'
import { cleanHelperId, cleanHelperPlaces, type HelperPlace } from './helperModel'
import { applyLightMode } from './lightMode'

// 방주: 들어갈 때 얼마나 받았는지 보여 준다(지켜보기만 한다: startupWatch.ts). 이 파일은 앱의 코드가 처음 실행될 때
// 함께 실행되므로(App.svelte가 불러온다), 앱이 저장 자료를 읽기 시작하기 전에 켜진다.
if (isNodeServer) {
    try {
        startStartupWatch({
            onLoaded: (done) => {
                let off = () => {}
                off = loadedStore.subscribe((loaded) => { if (loaded) { done(); setTimeout(() => off(), 0) } })
            },
            // (g40) the line goes to the server as well, a little later so that nothing about the start waits for it
            onOpening: (run) => { void import('./startupSend').then((send) => send.sendOpening(run)).catch(() => {}) },
            onRecorded: () => { setTimeout(() => { void import('./startupSend').then((send) => send.sendStartupRuns()).catch(() => {}) }, 4000) },
        })
    } catch { /* the app starts all the same, without the numbers */ }
}

const PREFS_KEY = 'risu-easy-mode:prefs:v1'

/** 방주: the tabs of the side panel. 'chat' (대화 목록 · 모델 · 토글), 'work' (갤러리 · 배경음악 · 작품 설정, g42) 'images' (추가 에셋, g45) and 'status' (상태창, g50) are there in a chat only. */
export type ChatTab = 'chat' | 'status' | 'work' | 'images'
export type SideTab = ChatTab | 'modules' | 'plugins'
export type AddonTab = 'modules' | 'plugins'
export const isChatTab = (tab: SideTab): tab is ChatTab => tab === 'chat' || tab === 'status' || tab === 'work' || tab === 'images'

/** 방주(g42): the narrowest and the widest the side panel can be dragged, and what the screen beside it always keeps. */
export const SIDE_MIN = 300
export const SIDE_MOST = 1000
export const CHAT_MIN = 380

export interface EasyPrefs {
    /** Show the easy shell instead of the classic RisuAI layout. */
    enabled: boolean
    /** Illustrate new AI replies with BardPainter + NovelAI. */
    autoIllustrate: boolean
    /** Illustrate every Nth AI reply (1 = every reply). */
    illustrateEvery: number
    /** Home grid sort. */
    homeSort: 'recent' | 'new' | 'name' | 'realm' | 'community'
    /** 방주: the home grid in the opposite order of the chosen sort. */
    homeFlip: boolean
    /** 방주: how many cards go in a row of the home (on a wide screen: small 10, middle 5, large 3). */
    homeCardSize: 's' | 'm' | 'l'
    /**
     * 방주: which of the four boxes of the home (폴더 · 태그 · 정렬 · 작품 관리) is unfolded; '' when all are folded.
     * 'all' unfolds them all at once: it cannot be chosen on the screen (the automatic tests use it).
     */
    homePanel: '' | 'folder' | 'tag' | 'sort' | 'tools' | 'all'
    /**
     * 방주: which end of the top row the buttons of the easy screens sit at (home: 작품 추가 · 설정,
     * work page: 작품 설정, chat: 세이브 · 메뉴). 'left' moves them out of the top right corner, where
     * some plugins float a badge of their own. The side panel opens from the same side.
     */
    topButtons: 'right' | 'left'
    /** 방주: how far down the screen edge the handle of the modules · plugins panel sits (0 top … 1 bottom). */
    handleY: number
    /**
     * 방주(g41): the side panel was left open beside the screen, and on which tab: the app starts with it that way again.
     * Only a window wide enough for both writes this (on a phone the panel lies over the screen, so it never opens by itself).
     */
    sideOpen: boolean
    sideTab: SideTab
    /** 방주(g42): how wide the panel stands beside the screen, in pixels, as it was dragged. 0: by the window's width. */
    sideWidth: number
    /** 방주(g44): 저사양 모드 — no blur, no soft movements, no shadows on this device. See lightMode.ts. */
    light: boolean
    /** 방주(g50): on a narrow window (a phone) the status window stands over the chat as one thin line. See EasyStatusStrip.svelte. */
    statusLine: boolean
    /** 방주(g57): how the characters stand in the list of the "이미지" tab, and whether that is turned over. */
    peopleSort: PeopleSort
    peopleFlip: boolean
    /** 방주: the model the AI helper uses by default (a model preset's id, '@legacy', or '' = not chosen). See helperModel.ts. */
    helperModel: string
    /**
     * 방주(g37): the model chosen on each of RisuBard's own screens that ask a model for something
     * (페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오의 번역 · 로어 분석). '' = follow the AI helper default. See helperModel.ts.
     */
    helperAt: Record<HelperPlace, string>
}

export const defaultEasyPrefs: EasyPrefs = {
    enabled: true,
    autoIllustrate: false,
    illustrateEvery: 3,
    homeSort: 'recent',
    homeFlip: false,
    homeCardSize: 'm',
    homePanel: '',
    topButtons: 'right',
    handleY: 0.5,
    sideOpen: false,
    sideTab: 'modules',
    sideWidth: 0,
    light: false,
    statusLine: true,
    peopleSort: 'base',
    peopleFlip: false,
    helperModel: '',
    helperAt: { persona: '', lore: '', firstMessage: '', loreAnalysis: '' },
}
/** The defaults as a value of its own (the settings are changed in place: the defaults themselves must not be). */
const freshDefaults = (): EasyPrefs => ({ ...defaultEasyPrefs, helperAt: { ...defaultEasyPrefs.helperAt } })

/** The handle stays on the screen: between 12% and 88% of its height (the middle when the kept value is broken). */
export function clampHandleY(value: unknown): number {
    const number = typeof value === 'number' ? value : Number.NaN
    if (!Number.isFinite(number)) return 0.5
    return Math.min(0.88, Math.max(0.12, number))
}

export function parseEasyPrefs(raw: string | null | undefined): EasyPrefs {
    if (!raw) return freshDefaults()
    try {
        const value = JSON.parse(raw) as Partial<EasyPrefs>
        const every = Number(value.illustrateEvery)
        return {
            enabled: typeof value.enabled === 'boolean' ? value.enabled : defaultEasyPrefs.enabled,
            autoIllustrate: value.autoIllustrate === true,
            illustrateEvery: Number.isInteger(every) && every >= 1 && every <= 50 ? every : defaultEasyPrefs.illustrateEvery,
            homeSort: value.homeSort === 'new' || value.homeSort === 'name' || value.homeSort === 'realm' || value.homeSort === 'community' ? value.homeSort : 'recent',
            homeFlip: value.homeFlip === true,
            homeCardSize: value.homeCardSize === 's' || value.homeCardSize === 'l' ? value.homeCardSize : 'm',
            homePanel: value.homePanel === 'folder' || value.homePanel === 'tag' || value.homePanel === 'sort' || value.homePanel === 'tools' || value.homePanel === 'all' ? value.homePanel : '',
            topButtons: value.topButtons === 'left' ? 'left' : 'right',
            handleY: clampHandleY(value.handleY),
            sideOpen: value.sideOpen === true,
            sideTab: value.sideTab === 'chat' || value.sideTab === 'status' || value.sideTab === 'work' || value.sideTab === 'images' || value.sideTab === 'plugins' ? value.sideTab : 'modules',
            sideWidth: typeof value.sideWidth === 'number' && value.sideWidth >= SIDE_MIN && value.sideWidth <= SIDE_MOST ? Math.round(value.sideWidth) : 0,
            light: value.light === true,
            statusLine: value.statusLine !== false,
            peopleSort: value.peopleSort === 'name' || value.peopleSort === 'count' ? value.peopleSort : 'base',
            peopleFlip: value.peopleFlip === true,
            helperModel: cleanHelperId(value.helperModel),
            helperAt: cleanHelperPlaces(value.helperAt),
        }
    } catch {
        return freshDefaults()
    }
}

function readPrefs(): EasyPrefs {
    try {
        return parseEasyPrefs(localStorage.getItem(PREFS_KEY))
    } catch {
        return freshDefaults()
    }
}

/** `?classic` opens the classic layout once; `?easy` forces easy mode. */
export function urlModeOverride(search: string): boolean | null {
    try {
        const params = new URLSearchParams(search)
        if (params.has('classic')) return false
        if (params.has('easy')) return true
    } catch {
        // Ignore malformed URLs.
    }
    return null
}

export const easyPrefs = $state<EasyPrefs>(readPrefs())
// (g44) before anything is drawn, on the classic screens too
applyLightMode(easyPrefs.light)
export function setLightMode(on: boolean): void {
    easyPrefs.light = on
    saveEasyPrefs()
    applyLightMode(on)
}

/** 방주: the model chosen on the spot for the AI helper ('' = follow the default). Lasts until the app is opened anew. */
export const easyHelper = $state({ here: '' })

export function saveEasyPrefs(): void {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(easyPrefs))
    } catch {
        // Storage may be unavailable (private mode); the setting then lasts for this visit.
    }
}

const override = typeof location !== 'undefined' ? urlModeOverride(location.search) : null

/** Whether App.svelte renders the easy shell. */
export const easyModeEnabled = writable<boolean>(override ?? easyPrefs.enabled)

export function setEasyModeEnabled(enabled: boolean): void {
    easyPrefs.enabled = enabled
    saveEasyPrefs()
    easyModeEnabled.set(enabled)
}

export type EasyPage = 'home' | 'detail' | 'chat'

export const easyView = $state({
    page: 'home' as EasyPage,
    /** chaId of the work shown on the detail or chat page. */
    chaId: '' as string,
    /** Folder shown on the home: null is every work, '' the works outside folders, otherwise a folder id. Kept while the app is open, so coming back from a work returns to the same folder. */
    homeFolder: null as string | null,
})

/**
 * Beside the screen when the window has room for both; over the screen on a narrow one (a phone).
 * `wanted`: the width it was dragged to (0: none). It keeps to what this window can give: the chat never gets narrower than CHAT_MIN.
 */
export function addonsDockWidth(windowWidth: number, wanted = 0): number {
    if (!Number.isFinite(windowWidth) || windowWidth < 720) return 0
    if (wanted > 0) return Math.round(Math.min(windowWidth - CHAT_MIN, SIDE_MOST, Math.max(SIDE_MIN, wanted)))
    return Math.round(Math.min(432, Math.max(320, windowWidth * 0.4)))
}
const roomBeside = () => typeof window !== 'undefined' && addonsDockWidth(window.innerWidth) > 0

/**
 * 방주: the side panel (대화 · 작품 · 모듈 · 플러그인). There is one for the whole easy shell: the handle at the
 * screen edge opens it, and so do the work page's "모듈 묶기" and, on a wide window, the chat's "대화 목록 · 모델 · 채팅 설정".
 *
 * (g41) "대화" (and "작품", g42) belongs to the chat page. Left open on it, the panel is out of sight on the home and on a work's page, and is
 * there again in the next chat. The handle on those pages then opens the lists only for there (`outside`).
 */
export const easyAddons = $state({
    open: easyPrefs.sideOpen && roomBeside(),
    tab: easyPrefs.sideTab as SideTab,
    /** The list seen last: what the panel shows outside a chat while its tab is one of the chat's. */
    list: (easyPrefs.sideTab === 'plugins' ? 'plugins' : 'modules') as AddonTab,
    outside: false,
    /** "작품": the part of the work's settings that is open (CharConfig's sub-menu number). */
    work: 0,
    /** Counts the presses on the tabs: a press on the tab that is already open brings its list back to the start. */
    turn: 0,
    /** Asked for by the opener: show the kept (archived) list of the tab. The panel takes it and sets it back. */
    kept: false,
    /**
     * How wide the panel stands beside the screen, in pixels; 0 when it is shut, or when the window is too narrow
     * for both and the panel lies over the screen instead. The easy shell gives up this much of its width.
     */
    dockWidth: 0,
})
/** The panel is left open on the chat's tab, and this page is not a chat. */
const awayFromChat = () => easyAddons.open && isChatTab(easyAddons.tab) && easyView.page !== 'chat'
export const sideShown = () => easyAddons.open && (!awayFromChat() || easyAddons.outside)
export const sideTabNow = (): SideTab => (isChatTab(easyAddons.tab) && easyView.page !== 'chat' ? easyAddons.list : easyAddons.tab)

/** Written down only while the panel stands beside the screen: what a phone does leaves the kept choice as it was. */
function rememberSide(): void {
    if (!roomBeside()) return
    if (easyPrefs.sideOpen === easyAddons.open && easyPrefs.sideTab === easyAddons.tab) return
    easyPrefs.sideOpen = easyAddons.open
    easyPrefs.sideTab = easyAddons.tab
    saveEasyPrefs()
}
export function chooseSideTab(tab: SideTab): void {
    if (!isChatTab(tab)) easyAddons.list = tab
    if (!awayFromChat()) easyAddons.tab = tab
    easyAddons.turn++
    rememberSide()
}
export function openSide(): void {
    if (awayFromChat()) { easyAddons.outside = true; return }
    // (shut, with "대화" seen last, on a page that has no chat: it opens on a list)
    if (isChatTab(easyAddons.tab) && easyView.page !== 'chat') easyAddons.tab = easyAddons.list
    easyAddons.open = true
    rememberSide()
}
export function closeSide(): void {
    const away = awayFromChat()
    easyAddons.outside = false
    if (away) return
    easyAddons.open = false
    rememberSide()
}
export function openEasyAddons(tab: AddonTab = 'modules', kept = false): void {
    easyAddons.kept = kept
    openSide()
    chooseSideTab(tab)
}
/** The chat's own tab, when there is room for the panel beside the chat. False: the caller opens its window instead. */
export function openChatBeside(): boolean {
    if (!roomBeside()) return false
    easyAddons.open = true
    chooseSideTab('chat')
    return true
}

/** The module being edited ('' = none): in the side panel, or (`wide`, g47) in the big window over the screen. */
export const easyModuleEdit = $state({ id: '', wide: false })
export function openEasyModuleEdit(id: string): void {
    easyPluginEdit.name = ''
    easyPluginEdit.many = []
    easyModuleEdit.wide = false
    easyModuleEdit.id = id
}
/** 방주(g47): the plugin whose settings and permissions are open in the side panel ('' = none). */
export const easyPluginEdit = $state({ name: '', many: [] as string[] })
export function openEasyPluginEdit(name: string): void {
    easyModuleEdit.id = ''
    easyPluginEdit.many = []
    easyPluginEdit.name = name
}
/** (g48) The permissions of several plugins at once. */
export function openEasyPluginPermissions(names: readonly string[]): void {
    easyModuleEdit.id = ''
    easyPluginEdit.name = ''
    easyPluginEdit.many = [...names]
}

// The classic layout gets a way back through the same extension points plugins
// use (sidebar hamburger and settings navigation), so no classic component changes.
const ENTRY_ID = 'risu-easy-mode-entry'
const ENTRY_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20v-8"/><path d="M12 12c0-4 3-7 8-7 0 5-3 8-8 7Z"/><path d="M12 14c0-3-2.5-5.5-7-5.5 0 4 2.5 6 7 5.5Z"/></svg>'

export function registerClassicEntry(): void {
    const entry = (layoutKey: string): MenuDef => ({
        name: '간편 모드로 전환',
        icon: ENTRY_ICON,
        iconType: 'html',
        id: `${ENTRY_ID}-${layoutKey}`,
        pluginName: 'easy-mode',
        layoutKey,
        callback: () => {
            settingsOpen.set(false)
            setEasyModeEnabled(true)
        },
    })
    if (!additionalHamburgerMenu.some((item) => item.id === `${ENTRY_ID}-sidebar`)) additionalHamburgerMenu.push(entry('sidebar'))
    if (!additionalSettingsMenu.some((item) => item.id === `${ENTRY_ID}-settings`)) additionalSettingsMenu.push(entry('settings'))
}

// The archive page (server/node/bangju) moves unused bots out of the app. Only the
// node server serves it. It opens in its own tab: the app tab keeps saving, and the
// page works even when the app itself is too heavy to open.
export const ARCHIVE_PATH = '/bangju/archive'
// The update screen shows whether a newer version exists and what to press; it changes nothing itself.
export const UPDATE_PATH = '/bangju/update'
export const archiveAvailable: boolean = isNodeServer

export function openArchive(): void {
    window.open(ARCHIVE_PATH, '_blank', 'noopener')
}

/** The update screen, in a popup over the app (it used to open in a tab of its own; the address still works by itself). */
export function openUpdateCheck(): void {
    openUpdatePopup(UPDATE_PATH)
}

const ARCHIVE_ENTRY_ID = 'bangju-archive-entry'
const UPDATE_ENTRY_ID = 'bangju-update-entry'
const UPDATE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>'
const ARCHIVE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>'

/** '보관함 관리' and '업데이트 확인' in the classic sidebar menu and settings navigation, beside the easy-mode entry. */
export function registerArchiveEntry(available: boolean = archiveAvailable): void {
    if (!available) return
    const entries: { id: string; name: string; icon: string; open: () => void }[] = [
        { id: ARCHIVE_ENTRY_ID, name: '보관함 관리', icon: ARCHIVE_ICON, open: openArchive },
        { id: UPDATE_ENTRY_ID, name: '업데이트 확인', icon: UPDATE_ICON, open: openUpdateCheck },
    ]
    for (const item of entries) {
        const entry = (layoutKey: string): MenuDef => ({
            name: item.name,
            icon: item.icon,
            iconType: 'html',
            id: `${item.id}-${layoutKey}`,
            pluginName: 'easy-mode',
            layoutKey,
            callback: () => item.open(),
        })
        if (!additionalHamburgerMenu.some((menu) => menu.id === `${item.id}-sidebar`)) additionalHamburgerMenu.push(entry('sidebar'))
        if (!additionalSettingsMenu.some((menu) => menu.id === `${item.id}-settings`)) additionalSettingsMenu.push(entry('settings'))
    }
}

if (typeof window !== 'undefined') {
    registerClassicEntry()
    registerArchiveEntry()
    // 방주: 보관함 화면이 부탁하는 이름 번역을 이 앱이 보조 모델로 해 준다(앱이 열려 있는 동안, 어느 화면에서든).
    if (archiveAvailable) void import('./nameTranslateBridge').then((bridge) => bridge.startNameTranslateBridge()).catch(() => {})
}

// 방주: AI 소개글·등장인물을 부탁할 때, 로어북 항목의 내용은 빼고 이름만 보낼지. 이 브라우저에 기억한다(모듈과 작품이 같이 쓴다).
const INTRO_NAMES_ONLY_KEY = 'bangju.easy.introNamesOnly'
function readIntroNamesOnly(): boolean {
    try { return localStorage.getItem(INTRO_NAMES_ONLY_KEY) === '1' } catch { return false }
}
export const easyIntro = $state({ namesOnly: readIntroNamesOnly() })
export function setIntroNamesOnly(on: boolean) {
    easyIntro.namesOnly = on
    try { localStorage.setItem(INTRO_NAMES_ONLY_KEY, on ? '1' : '0') } catch { /* it is kept for this visit only */ }
}
