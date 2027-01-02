<script module lang="ts">
    /** What was measured for "용량" (m:<module id>, p:<plugin name> → bytes), while the app is open. */
    const sizes = new Map<string, number>()
</script>

<script lang="ts">
    // 방주: 옆 창 안의 모듈·플러그인 목록. 켜고 끄기, 봇에 묶기, 폴더로 나누기, 모듈로 작품 만들기, 지우기, 보관함으로 보내고 불러오기,
    //   플러그인의 API·버전·날짜·쓰는 곳(홈/채팅) 보기와 업데이트, 홈에서 쓰는 플러그인 버튼 누르기.
    //   여러 개를 한꺼번에: 줄 앞의 네모를 눌러 고른다. Shift를 누른 채 누르면 그 사이가 다 골라지고,
    //   마우스로 네모를 누른 채 다른 줄로 끌면 지나간 줄이 골라진다(고른 줄에서 시작하면 풀린다).
    //   목록이 아닌 곳을 누르거나 Esc를 누르면 고른 것이 풀린다. 고른 것은 아래 줄의 버튼으로 다룬다.
    // 새로 넣기·내용 고치기·플러그인 설정값은 RisuBard의 원래 관리 화면이 한다(아래의 "자세한 관리 열기").
    // 여기서 읽고 쓰는 값은 전부 RisuBard의 것이다. 방주가 따로 적는 것은 이 브라우저에만 두는 두 가지뿐이다:
    //   플러그인의 버전을 처음 본 날(앱은 날짜를 적어 두지 않는다), 플러그인이 지난번에 버튼을 어디에 넣었는지(꺼져 있을 때 보여 주려고).
    import { untrack } from 'svelte'
    import { ArchiveIcon, ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronDownIcon, ExternalLinkIcon, FolderIcon, PencilIcon, PlusIcon, RefreshCwIcon, SearchIcon, Trash2Icon } from '@lucide/svelte'
    import { additionalChatMenu, additionalFloatingActionButtons, additionalHamburgerMenu, additionalSettingsMenu, DBState, type MenuDef } from 'src/ts/stores.svelte'
    import type { character } from 'src/ts/storage/database.svelte'
    import { alertConfirm, alertSelect, notifyError, notifySuccess } from 'src/ts/alert'
    import { askName } from 'src/ts/easyMode/askName'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { checkPersonaBinded } from 'src/ts/util'
    import { getCollectionFolderCounts } from 'src/ts/collectionOrganizer'
    import { checkPluginUpdate, updatePlugin } from 'src/ts/plugins/plugins.svelte'
    import {
        apiLabel, countModuleToBot, deleteModulesQuestion, deletePluginsQuestion, matchesQuery, matchesUse, moduleToBotQuestion, moduleWays,
        PLUGIN_USE_LABELS, pluginUse, rangeBetween, reconcileSeen, shortDate, splitIds, waysText, type PluginPlaces, type SeenEntry,
        archivePluginsQuestion, sizeText, orderLabel, orderRows, type AddonOrder,
        archiveModulesQuestion, isKeptShell, keptModuleState, pictureNamesOf, picturesOf, progressText, purgeModuleQuestion, restoreModuleQuestion, rollbackPluginQuestion,
        keptStoredLine, restoreStoredQuestion, STORED_CHOICES,
        type KeptModuleState,
    } from 'src/ts/easyMode/addons'
    import {
        addFromFile, deleteModules, deletePlugins, folderState, makeBotFromModule, makeEmptyModule, makeFolder, moduleUse, moveToFolder, setModulesEverywhere, setModulesForBot, setPlugins,
        toggleModuleEverywhere, toggleModuleForBot, togglePlugin,
    } from 'src/ts/easyMode/addonsApply'
    import {
        archiveModules, archivePlugins, dropPreviousPlugin, keepPreviousPlugin, listKeptModules, listKeptPlugins, listPreviousPlugins, pictureSizes,
        purgeKeptModule, purgeKeptPlugin, putPluginBack, restoreModule, restorePlugin, rollbackPlugin, storedOfPlugins,
        type KeptModule, type KeptPlugin, type PreviousPlugin,
    } from 'src/ts/easyMode/addonArchive'
    import { archiveAvailable, easyAddons, easyIntro, openEasyModuleEdit, openEasyPluginEdit, openEasyPluginPermissions, setIntroNamesOnly } from 'src/ts/easyMode/state.svelte'
    import { askModuleIntro } from 'src/ts/easyMode/moduleIntroAsk'
    import EasyHelperModel from './EasyHelperModel.svelte'
    import { helperNow } from 'src/ts/easyMode/helperModelNow'
    import { rowKeys } from 'src/ts/easyMode/rowKeys'
    import { settingsLeftOut } from 'src/ts/easyMode/pluginKeepSettings'
    import { formatBytes, utf8Length } from 'src/ts/easyMode/workSize'
    import ShSwitch from '../UI/GUI/ShSwitch.svelte'

    interface Props {
        tab?: 'modules' | 'plugins'
        /** Goes up with every press on the tabs (they are in the panel's head, EasyAddonsDock): the list starts over. */
        turn?: number
        /** The bot a module can be tied to. None on the home: then only "전체" is offered. */
        chaId?: string
        /** In the chat page the chat's own list and the persona tied to the chat count too. */
        inChat?: boolean
        onClose: () => void
        /** Every row of the list is on the screen's page now. */
        onFilled?: () => void
    }

    let { tab = 'modules', turn = 0, chaId = '', inChat = false, onClose, onFilled }: Props = $props()

    // The rows are made a few at a time: a handful for the first picture, then (g42) only as far as a little below what is on the
    // screen, and more while the list is scrolled. Before, sixty rows were made whenever the panel opened, seen or not.
    const FIRST_ROWS = 10
    const MORE_ROWS = 6
    let rowsMade = $state(FIRST_ROWS)
    let query = $state('')
    let onlyOn = $state(false)
    let opened = $state('')
    /** '' = every folder, '-' = in no folder, otherwise a folder's id. */
    let folder = $state('')
    /** Plugins only: where the plugin is used. */
    let use = $state<'' | 'home' | 'chat' | 'other'>('')
    /** '' = the app's own order. The order chosen is remembered in this browser. */
    const ORDER_KEY = 'bangju.easy.addonOrder'
    function keptOrder(): AddonOrder {
        try {
            const kept = localStorage.getItem(ORDER_KEY)
            return kept === 'name' || kept === 'new' || kept === 'size' ? kept : ''
        } catch {
            return ''
        }
    }
    let order = $state<AddonOrder>(keptOrder())
    $effect(() => {
        const chosen = order
        try {
            if (chosen) localStorage.setItem(ORDER_KEY, chosen)
            else localStorage.removeItem(ORDER_KEY)
        } catch { /* 기억하지 못해도 정렬은 된다 */ }
    })
    /** The chosen order turned round (Z→A, the oldest first, the smallest first). Remembered in this browser, like the order. */
    const BACKWARDS_KEY = 'bangju.easy.addonOrderBackwards'
    let backwards = $state((() => { try { return localStorage.getItem(BACKWARDS_KEY) === '1' } catch { return false } })())
    $effect(() => {
        const turned = backwards
        try {
            if (turned) localStorage.setItem(BACKWARDS_KEY, '1')
            else localStorage.removeItem(BACKWARDS_KEY)
        } catch { /* 기억하지 못해도 정렬은 된다 */ }
    })
    // The size of a module (its text: lore, scripts; not its picture files) or a plugin (its code), as it takes room in the app's save file.
    // Measured only when the list is put in order of size. (g41) Many big modules take a moment, and all of them used to be measured
    // in one go every time the panel opened: now a few at a time, between the pictures, and what was measured is remembered while the
    // app is open. The remembered order is shown at once, and is put right afterwards where something has changed since.
    let sizesSeen = $state(0)
    const sizeKnown = (key: string): number | undefined => { void sizesSeen; return sizes.get(key) }
    const sizeWords = (key: string): string => { const bytes = sizeKnown(key); return bytes === undefined ? '크기 계산 중' : formatBytes(bytes) }
    // A module's picture files are stored apart from the save file. Their sizes are asked of the server once, when the modules
    // are put in order of size, and written next to the size of the text (null: not known — not asked yet, or no server to ask).
    let pictureBytes = $state<Record<string, number> | null>(null)
    /** 'asking' while the server is asked; otherwise why the sizes could not be read ('' = no trouble). */
    let pictureTrouble = $state('')
    let picturesAsked = false
    $effect(() => {
        if (order !== 'size' || tab !== 'modules' || !archiveAvailable || picturesAsked) return
        picturesAsked = true
        const names = new Set<string>()
        for (const module of untrack(() => DBState.db.modules ?? [])) for (const name of pictureNamesOf(module)) names.add(name)
        if (!names.size) { pictureBytes = {}; return }
        pictureTrouble = 'asking'
        void pictureSizes([...names]).then((got) => {
            pictureBytes = got.sizes
            pictureTrouble = got.sizes ? '' : (got.error || '이유를 알 수 없습니다')
        })
    })

    const bot = $derived(chaId ? DBState.db.characters.find((item) => item?.chaId === chaId) as character | undefined : undefined)
    const persona = $derived((inChat ? checkPersonaBinded() : null) ?? DBState.db.personas?.[DBState.db.selectedPersona ?? 0])
    const scopes = $derived({
        globalIds: DBState.db.enabledModules,
        botIds: bot?.modules,
        chatIds: inChat ? bot?.chats?.[bot.chatPage]?.modules : undefined,
        personaIds: persona ? [...(persona.id ? DBState.db.personaEnabledModules?.[persona.id] ?? [] : []), persona.embeddedModule?.id] : undefined,
        presetIds: splitIds(DBState.db.moduleIntergration),
    })

    // ---- 폴더: RisuBard의 관리 화면이 쓰는 폴더 그대로 ----
    const folders = $derived(folderState(tab))
    const folderCounts = $derived(getCollectionFolderCounts(folders))
    const folderOf = (key: string) => folders.folders.find((item) => item.id === folders.folderByItemId[key])
    const inFolder = (key: string) => folder === '' || (folder === '-' ? !folderOf(key) : folders.folderByItemId[key] === folder)

    // ---- 플러그인이 버튼을 어디에 넣었는지: 돌고 있는 플러그인만 안다 ----
    const PLACES_KEY = 'bangju.easy.pluginPlaces'
    const SEEN_KEY = 'bangju.easy.pluginSeen'
    function readKept<T>(key: string): T | null {
        try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : null } catch { return null }
    }
    function keep(key: string, value: unknown) {
        try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* it is only a convenience */ }
    }
    const buttons = $derived.by(() => {
        const map = new Map<string, { home: MenuDef[]; settings: MenuDef[]; chat: MenuDef[] }>()
        const put = (list: MenuDef[], where: 'home' | 'settings' | 'chat') => {
            for (const menu of list) {
                const at = map.get(menu.pluginName) ?? { home: [], settings: [], chat: [] }
                at[where].push(menu)
                map.set(menu.pluginName, at)
            }
        }
        put(additionalHamburgerMenu, 'home')
        put(additionalSettingsMenu, 'settings')
        put(additionalChatMenu, 'chat')
        put(additionalFloatingActionButtons, 'chat')
        return map
    })
    let keptPlaces = $state<Record<string, PluginPlaces>>(readKept<Record<string, PluginPlaces>>(PLACES_KEY) ?? {})
    /** Only plugins of the newest API tell the app where their buttons are; older ones draw on the screen by themselves. */
    function placesOf(plugin: { name: string; enabled?: boolean; version?: unknown }): PluginPlaces | undefined {
        if (plugin.version !== '3.0') return undefined
        if (!plugin.enabled) return keptPlaces[plugin.name]
        const at = buttons.get(plugin.name)
        return { home: (at?.home.length ?? 0) + (at?.settings.length ?? 0), chat: at?.chat.length ?? 0 }
    }
    $effect(() => {
        // what the running plugins show now is remembered for when they are off
        const next = { ...untrack(() => keptPlaces) }
        let changed = false
        for (const plugin of DBState.db.plugins ?? []) {
            if (!plugin.enabled || plugin.version !== '3.0') continue
            const now = placesOf(plugin)
            if (!now || (now.home === 0 && now.chat === 0 && !next[plugin.name])) continue
            if (next[plugin.name]?.home !== now.home || next[plugin.name]?.chat !== now.chat) { next[plugin.name] = now; changed = true }
        }
        if (changed) { keptPlaces = next; keep(PLACES_KEY, next) }
    })

    // ---- 플러그인의 버전을 이 브라우저가 처음 본 날 ----
    let seen = $state<Record<string, SeenEntry>>({})
    $effect(() => {
        const list = (DBState.db.plugins ?? []).map((plugin) => ({ name: plugin.name, versionOfPlugin: plugin.versionOfPlugin }))
        const next = reconcileSeen(readKept<Record<string, SeenEntry>>(SEEN_KEY), list, Date.now())
        seen = next
        keep(SEEN_KEY, next)
    })

    // a module whose inside is in the archive (a shell) is not in this list: it is in the kept list ("보관함")
    const moduleRows = $derived((DBState.db.modules ?? []).filter((module) => !isKeptShell(module)).map((module) => ({
        module,
        ways: moduleWays(module, scopes),
        everywhere: (DBState.db.enabledModules ?? []).includes(module.id),
        forBot: (bot?.modules ?? []).includes(module.id),
    })))
    const shownModules = $derived(moduleRows.filter((row) => (!onlyOn || row.ways.length > 0) && inFolder(row.module.id) && matchesQuery([row.module.name, row.module.description], query)))
    const pluginRows = $derived((DBState.db.plugins ?? []).map((plugin, index) => {
        const places = placesOf(plugin)
        const known = pluginUse(places)
        return {
            plugin,
            index,
            use: known,
            useLabel: known === 'unknown' ? (plugin.version !== '3.0' ? '구형이라 쓰는 곳 모름' : PLUGIN_USE_LABELS.unknown) : PLUGIN_USE_LABELS[known] + (plugin.enabled ? '' : ' (지난번 기준)'),
        }
    }))
    const shownPlugins = $derived(pluginRows.filter((row) => (!onlyOn || row.plugin.enabled) && inFolder(row.plugin.name) && matchesUse(row.use, use) && matchesQuery([row.plugin.displayName, row.plugin.name], query)))
    // (g45) what was just added with the + button stands at the top until the panel is opened anew
    let added = $state<string[]>([])
    function addedFirst<T>(rows: T[], keyOf: (row: T) => string): T[] {
        return added.length ? [...added.flatMap((key) => rows.filter((row) => keyOf(row) === key)), ...rows.filter((row) => !added.includes(keyOf(row)))] : rows
    }
    const listModules = $derived.by(() => {
        const rows = shownModules
        const chosen = order
        const turned = backwards
        // (not all measured yet: the app's own order until they are)
        if (chosen === 'size' && rows.some((row) => sizeKnown(`m:${row.module.id}`) === undefined)) return addedFirst(rows, (row) => row.module.id)
        return addedFirst(untrack(() => orderRows(rows, chosen, (row) => row.module.name ?? '', (row) => sizeKnown(`m:${row.module.id}`) ?? 0, turned)), (row) => row.module.id)
    })
    const listPlugins = $derived.by(() => {
        const rows = shownPlugins
        const chosen = order
        const turned = backwards
        if (chosen === 'size' && rows.some((row) => sizeKnown(`p:${row.plugin.name}`) === undefined)) return addedFirst(rows, (row) => row.plugin.name)
        return addedFirst(untrack(() => orderRows(rows, chosen, (row) => row.plugin.displayName || row.plugin.name || '', (row) => sizeKnown(`p:${row.plugin.name}`) ?? 0, turned)), (row) => row.plugin.name)
    })
    const moduleKeys = $derived(rowKeys(listModules, (row) => row.module.id))
    const pluginKeys = $derived(rowKeys(listPlugins, (row) => row.plugin.name))
    const sizeKeys = $derived(order !== 'size' ? '' : (tab === 'modules' ? moduleRows.map((row) => row.module.id) : pluginRows.map((row) => row.plugin.name)).join('\n'))
    $effect(() => {
        if (!sizeKeys) return
        const items: [string, object][] = untrack(() => tab === 'modules' ? moduleRows.map((row) => [`m:${row.module.id}`, row.module]) : pluginRows.map((row) => [`p:${row.plugin.name}`, row.plugin]))
        let on = true
        let settled = false
        void (async () => {
            const rest = () => new Promise((resolve) => setTimeout(resolve, 0))
            let changed = false
            await rest()
            let began = performance.now()
            for (const [key, item] of items) {
                if (!on) return
                let bytes = 0
                try { bytes = utf8Length(JSON.stringify(item) ?? '') } catch { bytes = 0 }
                if (sizes.get(key) !== bytes) { sizes.set(key, bytes); changed = true }
                if (performance.now() - began > 8) { await rest(); began = performance.now() }
            }
            if (on && (changed || !settled)) { settled = true; sizesSeen++ }
        })()
        return () => { on = false }
    })
    const total = $derived(tab === 'modules' ? moduleRows.length : pluginRows.length)
    const shown = $derived(tab === 'modules' ? shownModules.length : shownPlugins.length)

    // ---- 여러 개 고르기. 모듈은 아이디로, 플러그인은 이름으로 기억한다(앱이 플러그인을 이름으로 가린다). ----
    let picked = $state<string[]>([])
    const shownKeys = $derived(tab === 'modules' ? listModules.map((row) => row.module.id) : listPlugins.map((row) => row.plugin.name))
    const allKeys = $derived(tab === 'modules' ? moduleRows.map((row) => row.module.id) : pluginRows.map((row) => row.plugin.name))
    // what was picked and is gone since (deleted here or elsewhere) no longer counts
    const pickedNow = $derived(picked.filter((key) => allKeys.includes(key)))
    const isPicked = (key: string) => pickedNow.includes(key)
    let lastKey = ''
    // While the mouse button is held after a press on a box, every row under the pointer takes the same state.
    let paint: { on: boolean; moved: boolean } | null = null
    // When a drag ends on another row than it began on, the browser sends a click to what the two rows share (the list):
    // that click is the end of the drag, not a press somewhere else.
    let dragJustEnded = false
    function paintEnd() {
        if (paint?.moved) {
            dragJustEnded = true
            setTimeout(() => { dragJustEnded = false }, 60)
        }
        paint = null
    }

    function setPicked(keys: readonly string[], on: boolean) {
        const wanted = new Set(keys)
        picked = on ? [...pickedNow, ...keys.filter((key) => !pickedNow.includes(key))] : pickedNow.filter((key) => !wanted.has(key))
    }
    function boxDown(event: PointerEvent, key: string) {
        if (event.pointerType === 'mouse' && event.button !== 0) return
        if (event.shiftKey && lastKey && shownKeys.includes(lastKey)) {
            setPicked(rangeBetween(shownKeys, shownKeys.indexOf(lastKey), shownKeys.indexOf(key)), true)
            lastKey = key
            return
        }
        const on = !isPicked(key)
        setPicked([key], on)
        lastKey = key
        if (event.pointerType === 'mouse') {
            paint = { on, moved: false }
            event.preventDefault()   // no text gets selected while the pointer is dragged over the rows
        }
    }
    // The row under the pointer is looked up from the pointer's place (not from "enter" events): it works the same
    // in every browser, also when the thing first pressed is redrawn under the pointer.
    function paintMove(event: PointerEvent) {
        if (!paint) return
        if (event.buttons === 0) { paintEnd(); return }
        const row = (document.elementFromPoint(event.clientX, event.clientY) as Element | null)?.closest?.('[data-easy-addon-key]') as HTMLElement | null
        const key = row?.dataset.easyAddonKey
        if (!key) return
        if (key !== lastKey) paint.moved = true
        if (isPicked(key) === paint.on) return
        setPicked([key], paint.on)
        lastKey = key
    }
    // A box pressed with the keyboard (Space, Enter) arrives as a click that no pointer made.
    function boxClick(event: MouseEvent, key: string) {
        if (event.detail !== 0) return
        setPicked([key], !isPicked(key))
        lastKey = key
    }
    function pickAllShown() {
        const every = shownKeys.length > 0 && shownKeys.every((key) => pickedNow.includes(key))
        setPicked(shownKeys, !every)
    }
    function unpick() {
        picked = []
        lastKey = ''
    }
    // Pressing anywhere that is not a row, the bar of actions or one of this panel's own controls lets go of what was picked
    // (like the empty part of a file list). A question the app is asking (delete?) is not "somewhere else".
    function clickAway(event: MouseEvent) {
        if (!pickedNow.length || event.detail === 0 || dragJustEnded) return
        const target = event.target as Element | null
        if (!target?.closest) return
        if (target.closest('[data-easy-addon-key], [data-easy-addons-bulk], [data-easy-panel-page], [data-easy-addon-more], [role="alertdialog"], [role="dialog"], .alert-overlay')) return
        if (target.closest('[data-easy-side]') && target.closest('button, input, select, label, a')) return
        unpick()
    }
    // Esc first lets go of what was picked; the next Esc closes the panel (that one is the panel's own).
    $effect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || !untrack(() => pickedNow.length) || document.querySelector('.risu-modal-overlay, [data-easy-panel-page]')) return
            event.stopPropagation()
            unpick()
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    })

    function bulkEverywhere(on: boolean) { setModulesEverywhere(pickedNow, on) }
    function bulkForBot(on: boolean) { if (bot) setModulesForBot(chaId, pickedNow, on) }
    function bulkPlugins(on: boolean) { setPlugins(pickedNow, on) }
    async function bulkFolder() {
        const keys = [...pickedNow]
        if (!keys.length) return
        const kind = tab
        // (the app's chooser splits its lines at "||")
        const names = folders.folders.map((item) => item.name.replaceAll('||', '│'))
        const answer = await alertSelect([...names, '폴더에서 빼기 (미분류로)', '새 폴더 만들기', '취소'], `고른 ${keys.length}개를 넣을 폴더`)
        // The dialog answers with the number of the chosen line; anything else means it was closed.
        if (!/^\d+$/.test(String(answer))) return
        const at = Number(answer)
        let target: string | null = null
        let targetName = '미분류'
        if (at < names.length) {
            target = folders.folders[at].id
            targetName = names[at]
        } else if (at === names.length + 1) {
            const name = await askName('새 폴더의 이름')
            if (!name) return
            target = makeFolder(kind, name)
            targetName = name
            if (!target) { notifyError('폴더를 만들지 못했습니다.'); return }
        } else if (at !== names.length) return
        if (moveToFolder(kind, keys, target)) {
            notifySuccess(target ? `${keys.length}개를 "${targetName}" 폴더에 넣었습니다.` : `${keys.length}개를 폴더에서 뺐습니다.`)
            unpick()
        } else notifyError('폴더에 넣지 못했습니다.')
    }
    // ---- 새로 넣기 (g45): RisuBard의 가져오기를 그대로 부른다. 폴더를 골라 두었으면 그 폴더에 들어간다. ----
    let listBox = $state<HTMLElement | null>(null)
    const addingTo = () => (folder && folder !== '-' ? folder : null)
    const nameOf = (key: string) => (tab === 'modules' ? DBState.db.modules?.find((item) => item.id === key)?.name : (DBState.db.plugins ?? []).filter((item) => item.name === key).map((item) => item.displayName || item.name)[0]) || '(이름 없음)'
    /** The new ones are seen at once: at the top, with nothing that would keep them out of the list. */
    function showAdded(keys: string[]) {
        added = [...keys, ...added.filter((key) => !keys.includes(key))]
        query = ''
        onlyOn = false
        use = ''
        showKept = false
        unpick()
        listBox?.scrollTo({ top: 0 })
    }
    async function addNew() {
        const kind = tab
        const into = addingTo()
        const where = into ? ` "${folders.folders.find((item) => item.id === into)?.name ?? ''}" 폴더에 있습니다.` : ''
        if (kind === 'modules') {
            const answer = String(await alertSelect(['파일에서 가져오기 (.risum · .charx · .json)', '새로 만들기', '취소'], '모듈 추가'))
            if (answer === '1') {
                const name = await askName('새 모듈의 이름')
                if (!name) return
                const id = makeEmptyModule(name, into)
                showAdded([id])
                openEasyModuleEdit(id)
                return
            }
            if (answer !== '0') return
        }
        const { fresh, renewed } = await addFromFile(kind, into)
        // (called off, or the app has already said why the file could not be read)
        if (!fresh.length && !renewed.length) return
        if (tab !== kind) return
        showAdded([...fresh, ...renewed.map((item) => item.name)])
        for (const item of renewed) await codeReplaced(item.name, item.before, '새 코드로 바꿨습니다')
        const names = fresh.map((key) => `"${nameOf(key)}"`).join(', ')
        if (fresh.length) notifySuccess(kind === 'modules' ? `모듈 ${names}을(를) 넣었습니다. 아직 꺼져 있으니 맨 위의 줄에서 켜 주세요.${where}` : `플러그인 ${names}을(를) 넣고 켰습니다.${where}`)
    }

    let deleting = $state(false)
    async function bulkDelete() {
        if (deleting || !pickedNow.length) return
        const keys = [...pickedNow]
        if (tab === 'modules') {
            const names = keys.map((id) => moduleRows.find((row) => row.module.id === id)?.module.name ?? '')
            if (!await alertConfirm(deleteModulesQuestion(names, moduleUse(keys)))) return
            deleteModules(keys)
            notifySuccess(`모듈 ${keys.length}개를 지웠습니다.`)
        } else {
            const rows = pluginRows.filter((row) => keys.includes(row.plugin.name))
            if (!await alertConfirm(deletePluginsQuestion(rows.map((row) => row.plugin.displayName || row.plugin.name), rows.filter((row) => row.plugin.enabled).length))) return
            deleting = true
            try {
                const count = await deletePlugins(keys)
                // the version kept from before an update belongs to the plugin: it goes with it
                for (const key of keys) if (previous[key] && !(DBState.db.plugins ?? []).some((item) => item.name === key)) void dropPreviousPlugin(previous[key].key)
                notifySuccess(`플러그인 ${count}개를 지웠습니다.`)
            } catch (error) {
                notifyError(`플러그인을 지우다가 멈췄습니다: ${error instanceof Error ? error.message : String(error)}`)
            } finally {
                deleting = false
            }
        }
        unpick()
        opened = ''
    }

    // ---- 플러그인 업데이트: 앱의 확인·업데이트 함수를 그대로 부른다(업데이트 주소가 있는 플러그인만) ----
    /** name → the newer version there is ('' = looked, nothing newer). */
    let updates = $state<Record<string, string>>({})
    let checking = $state(false)
    let updating = $state('')
    const updatable = $derived(pluginRows.filter((row) => row.plugin.updateURL))
    async function lookForUpdate(name: string): Promise<string> {
        const plugin = (DBState.db.plugins ?? []).find((item) => item.name === name)
        if (!plugin?.updateURL) return ''
        let version = ''
        try { version = (await checkPluginUpdate(plugin))?.version ?? '' } catch { version = '' }
        updates = { ...updates, [name]: version }
        return version
    }
    async function checkUpdates() {
        if (checking) return
        checking = true
        let found = 0
        try {
            for (const row of updatable) if (await lookForUpdate(row.plugin.name)) found++
        } finally {
            checking = false
        }
        if (found) notifySuccess(`새 버전이 있는 플러그인 ${found}개. 줄을 펼치면 업데이트 버튼이 있습니다.`)
        else notifySuccess(`업데이트 주소가 있는 플러그인 ${updatable.length}개는 모두 최신입니다.`)
    }
    /**
     * The code of a plugin has been replaced (an update, or a newer file put in with the + button): `before` is the plugin as it was.
     * It is kept as "the version before" (one per plugin), and it is told what became of its settings (they stay, where the new code still has them).
     */
    async function codeReplaced(name: string, before: Record<string, unknown>, did: string) {
        const after = (DBState.db.plugins ?? []).find((item) => item.name === name)
        const shown = after?.displayName || (typeof before.displayName === 'string' && before.displayName) || name
        if (!after) { notifySuccess(`"${shown}"을(를) ${did}. 이름이 바뀐 업데이트라 이전 버전은 보관하지 않았습니다.`); return }
        if (after.script === before.script) { notifySuccess(`"${shown}"을(를) ${did}(코드는 그대로여서 이전 버전을 따로 보관하지 않았습니다).`); return }
        const lost = settingsLeftOut(after, before)
        const settings = [
            Object.keys(after.realArg ?? {}).length ? ' 설정값은 그대로입니다.' : '',
            lost.length ? ` 새 버전에 없는 설정값 ${lost.length}개(${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ' …' : ''})는 빠졌습니다.` : '',
            after.enabled ? '' : ' 꺼 둔 그대로입니다.',
        ].join('')
        // (what fell out is named, so the line stays long enough to be read)
        const longer = lost.length ? { duration: 12000 } : undefined
        if (!archiveAvailable) { notifySuccess(`"${shown}"을(를) ${did}.${settings}`, longer); return }
        const kept = await keepPreviousPlugin(before)
        if (kept.ok) notifySuccess(`"${shown}"을(를) ${did}.${settings} 이전 버전은 보관해 두었습니다(줄을 펼치면 되돌리기 버튼이 있습니다).`, longer)
        else if (await alertConfirm(`"${shown}"을(를) ${did}.${settings}\n\n그런데 이전 버전을 보관하지 못했습니다(${kept.why}).\n\n지금 바로 이전 버전으로 되돌릴까요?\n\n"아니오"를 고르면 새 버전을 그대로 씁니다. 이전 버전은 남지 않습니다.`)) {
            const put = await putPluginBack(before)
            if (put.ok) notifySuccess(put.message)
            else notifyError(put.message)
        }
        await refreshKept()
    }
    async function update(name: string) {
        const plugin = (DBState.db.plugins ?? []).find((item) => item.name === name)
        if (!plugin || updating) return
        updating = name
        // The plugin as it is now. Once the update has gone through, this is kept as "the version before" (one per plugin).
        // It is kept only after the update, so a failed update never writes over the version kept the time before.
        const before = JSON.parse(JSON.stringify(plugin)) as Record<string, unknown>
        try {
            if (await updatePlugin(plugin)) {
                const rest = { ...updates }
                delete rest[name]
                updates = rest
                await codeReplaced(name, before, '업데이트했습니다')
            } else notifyError('업데이트하지 못했습니다.')
        } catch (error) {
            notifyError(`업데이트하다가 멈췄습니다: ${error instanceof Error ? error.message : String(error)}`)
        } finally {
            updating = ''
        }
    }
    // ---- AI 소개글: 고른 모델(AI 도우미 모델)에게 모듈의 소개글을 부탁한다(모델에 가는 글은 moduleIntro.ts의 승인받은 글과 모듈 내용의 일부뿐).
    //      답은 보여 주기만 하고, 사용자가 넣겠다고 할 때만 모듈의 설명 칸에 넣는다. ----
    //      `asked`가 false인 동안은 상자만 열려 있고 아무것도 보내지 않았다: "AI 소개글" 버튼은 상자를 열 뿐이고,
    //      모델로 나가는 것은 상자 안의 "시작"(과 결과 뒤의 "다시 받기")을 눌렀을 때뿐이다.
    let intro = $state<{ id: string; asked: boolean; busy: boolean; text: string; error: string } | null>(null)
    let introStopper: AbortController | null = null
    const noHelper = $derived(helperNow().kind === 'none')
    function openIntro(id: string) {
        if (intro?.busy || intro?.id === id) return
        intro = { id, asked: false, busy: false, text: '', error: '' }
        introEdit = null
    }
    async function writeIntro(id: string) {
        const module = (DBState.db.modules ?? []).find((item) => item.id === id)
        if (!module || intro?.busy) return
        const stopper = new AbortController()
        introStopper = stopper
        intro = { id, asked: true, busy: true, text: '', error: '' }
        introEdit = null
        const outcome = await askModuleIntro($state.snapshot(module) as object, stopper.signal, easyIntro.namesOnly)
        // (stopped, or another one was asked for meanwhile: this answer is not shown)
        if (introStopper !== stopper || intro?.id !== id || !intro.busy) return
        intro = { id, asked: true, busy: false, text: outcome.ok ? outcome.text : '', error: outcome.ok ? '' : outcome.error }
    }
    // 방주(g36): 손으로 고치기(연필 버튼). 모델이 쓴 소개글을 넣기 전에 고치거나, 모듈의 설명을 그 자리에서 고친다.
    // 고친 글은 모델에게 가지 않는다. 모듈의 다른 내용(로어북, 정규식, 에셋)은 건드리지 않는다.
    let introEdit = $state<{ text: string; note: string } | null>(null)
    function keepIntroEdit() {
        if (!introEdit || !intro || intro.busy) return
        const text = introEdit.text.trim()
        if (!text) { introEdit = { ...introEdit, note: '글이 비어 있습니다.' }; return }
        intro = { ...intro, text }
        introEdit = null
    }
    let descriptionEdit = $state<{ id: string; text: string } | null>(null)
    async function saveDescription() {
        const now = descriptionEdit
        if (!now) return
        const module = (DBState.db.modules ?? []).find((item) => item.id === now.id)
        if (!module) { descriptionEdit = null; return }
        const text = now.text.trim()
        const before = module.description?.trim() ?? ''
        if (text === before) { descriptionEdit = null; return }
        if (!text && !await alertConfirm('이 모듈의 설명을 비웁니다. 모듈의 다른 내용은 그대로입니다. 비울까요?')) return
        module.description = text
        descriptionEdit = null
        notifySuccess(text ? '모듈의 설명을 고쳤습니다.' : '모듈의 설명을 비웠습니다.')
    }
    function dropIntro() {
        introStopper?.abort()
        introStopper = null
        intro = null
        introEdit = null
    }
    async function useIntro() {
        const now = intro
        if (!now || now.busy || !now.text) return
        const module = (DBState.db.modules ?? []).find((item) => item.id === now.id)
        if (!module) { intro = null; return }
        const before = module.description?.trim() ?? ''
        if (before && before !== now.text && !await alertConfirm(`지금 설명을 AI가 쓴 소개글로 바꿉니다.\n\n지금 설명:\n${before.length > 300 ? `${before.slice(0, 300)}…` : before}\n\n바꿀까요?`)) return
        module.description = now.text
        intro = null
        notifySuccess('소개글을 설명 칸에 넣었습니다.')
    }

    let rolling = $state('')
    async function rollback(name: string) {
        const kept = previous[name]
        const plugin = (DBState.db.plugins ?? []).find((item) => item.name === name)
        if (!kept || !plugin || rolling || updating) return
        if (!await alertConfirm(rollbackPluginQuestion(plugin.displayName || plugin.name, plugin.versionOfPlugin ?? '', kept.versionOfPlugin))) return
        rolling = name
        try {
            const outcome = await rollbackPlugin(kept.key)
            if (outcome.ok) notifySuccess(outcome.message)
            else notifyError(outcome.message)
        } finally {
            rolling = ''
        }
        await refreshKept()
    }
    // ---- 보관함(addonArchive.ts). 서버로 쓸 때만 있다. ----
    //   플러그인: 앱에서 빼서 서버에 맡겨 두고, 다시 불러온다.
    //   모듈: 속만 서버에 맡기고 앱에는 껍데기를 남긴다(그림 이름표가 앱에 남아 그림이 지워지지 않고, 묶어 둔 것이 끊기지 않는다).
    let kept = $state<KeptPlugin[] | null>([])
    let keptBroken = $state(0)
    let keptModules = $state<KeptModule[] | null>([])
    /** The archive's list of modules has been asked for at least once (before that, nothing may be said about what it holds). */
    let keptModulesAsked = $state(false)
    let keptModulesBroken = $state(0)
    /** name → the version kept from before that plugin's last update. */
    let previous = $state<Record<string, PreviousPlugin>>({})
    let showKept = $state(false)
    let archiving = $state(false)
    /** How far the move to the archive is, while it runs. */
    let moving = $state<{ handled: number; total: number; startedAt: number; now: number } | null>(null)
    let stopAsked = $state(false)
    let restoring = $state('')
    async function refreshKept() {
        if (!archiveAvailable) return
        if (tab === 'modules') {
            const got = await listKeptModules()
            keptModules = got ? got.items : null
            keptModulesBroken = got?.broken ?? 0
            keptModulesAsked = true
            return
        }
        const [got, before] = await Promise.all([listKeptPlugins(), listPreviousPlugins()])
        kept = got ? got.items : null
        keptBroken = got?.broken ?? 0
        previous = Object.fromEntries((before ?? []).map((item) => [item.name, item]))
    }
    $effect(() => { if (archiveAvailable) void refreshKept() })
    // the opener (a work's page: "보관 중인 모듈") can ask for the kept list
    $effect(() => {
        if (!easyAddons.kept) return
        easyAddons.kept = false
        showKept = true
        untrack(() => { unpick(); opened = '' })
    })

    const shells = $derived((DBState.db.modules ?? []).filter((module) => isKeptShell(module)))
    interface KeptModuleRow {
        item: KeptModule
        state: KeptModuleState
        /** The archive lists no record for this shell: '' = it does, 'offline' = there is no archive to ask here, 'loading' = the list is not here yet, 'unread' = the list could not be read, 'lost' = the list has no such record. */
        missing: '' | 'offline' | 'loading' | 'unread' | 'lost'
    }
    const keptModuleRows = $derived.by((): KeptModuleRow[] => {
        const inApp = new Map((DBState.db.modules ?? []).map((module) => [module.id, module]))
        const listed = keptModules ?? []
        const rows: KeptModuleRow[] = listed.map((item) => ({ item, state: keptModuleState(inApp.get(item.id) as unknown as Record<string, unknown> | undefined), missing: '' }))
        const known = new Set(listed.map((item) => item.id))
        // a shell without a listed record is shown too: nothing that is in the app may be hidden
        const missing = !archiveAvailable ? 'offline' : !keptModulesAsked ? 'loading' : keptModules === null ? 'unread' : 'lost'
        for (const shell of shells) {
            if (known.has(shell.id)) continue
            const mark = (shell as unknown as { bangjuKept?: { at?: number } }).bangjuKept
            rows.push({ item: { key: '', id: shell.id, name: shell.name, archivedAt: Number(mark?.at) || 0, bytes: 0, lore: 0, regex: 0, trigger: 0, assets: pictureNamesOf(shell).length }, state: 'shell', missing })
        }
        return rows
    })
    const keptModuleKeys = $derived(rowKeys(keptModuleRows, (row) => row.item.id))
    function keptModuleFacts(item: KeptModule): string {
        const parts: string[] = []
        if (item.lore) parts.push(`로어북 ${item.lore}`)
        if (item.regex) parts.push(`정규식 ${item.regex}`)
        if (item.trigger) parts.push(`트리거 ${item.trigger}`)
        if (item.assets) parts.push(`그림 ${item.assets}개`)
        if (item.archivedAt) parts.push(`보관 ${shortDate(item.archivedAt)}`)
        if (item.bytes) parts.push(sizeText(item.bytes))
        return parts.join(' · ')
    }
    /** What leans on a kept module (its ties stay while it is kept), or what is unusual about it. */
    function keptModuleNote(row: KeptModuleRow): string {
        if (row.missing === 'offline') return '보관함은 NAS(서버)로 쓸 때만 열 수 있습니다. 내용은 보관함에 있습니다.'
        if (row.missing === 'loading') return '보관함을 읽는 중입니다.'
        if (row.missing === 'unread') return '보관함을 읽지 못해서 지금은 불러올 수 없습니다.'
        if (row.missing === 'lost') return '보관함에 이 모듈의 내용이 없습니다(파일이 없습니다). 앱에는 빈 모듈만 남아 있습니다.'
        if (row.state === 'changed') return '앱에 남겨 둔 빈 모듈에 새 내용이 들어 있습니다. 불러올 때 덮어쓸지 묻습니다.'
        if (row.state === 'whole') return '앱에 온전한 모듈이 이미 있습니다. 불러올 때 어떻게 할지 알려 드립니다.'
        if (row.state === 'gone') return '앱에 빈 모듈이 없습니다(지워졌습니다). 불러올 때 묻습니다.'
        const use = moduleUse([row.item.id])
        const leaning = [use.on ? '전체로 켜 둠' : '', use.tiedBots ? `작품 ${use.tiedBots}개에 묶임` : ''].filter(Boolean)
        return leaning.length ? `${leaning.join(' · ')} (불러올 때까지 작동하지 않습니다)` : ''
    }

    async function bulkArchive() {
        if (archiving || !pickedNow.length) return
        const keys = [...pickedNow]
        if (tab === 'modules') {
            const names = keys.map((id) => moduleRows.find((row) => row.module.id === id)?.module.name ?? '')
            if (!await alertConfirm(archiveModulesQuestion(names, moduleUse(keys)))) return
        } else {
            const rows = pluginRows.filter((row) => keys.includes(row.plugin.name))
            if (!await alertConfirm(archivePluginsQuestion(rows.map((row) => row.plugin.displayName || row.plugin.name), rows.filter((row) => row.plugin.enabled).length, storedOfPlugins(keys)))) return
        }
        const what = tab === 'modules' ? '모듈' : '플러그인'
        archiving = true
        stopAsked = false
        const startedAt = Date.now()
        moving = { handled: 0, total: keys.length, startedAt, now: startedAt }
        const watch = {
            onProgress: (handled: number, total: number) => { moving = { handled, total, startedAt, now: Date.now() } },
            shouldStop: () => stopAsked,
        }
        try {
            const outcome = tab === 'modules' ? await archiveModules(keys, watch) : await archivePlugins(keys, watch)
            const stopped = outcome.stopped ? ` 멈춰서 ${outcome.stopped}개는 옮기지 않았습니다.` : ''
            if (outcome.done.length) notifySuccess(`${what} ${outcome.done.length}개를 보관함으로 옮겼습니다.${stopped}${outcome.note ? ` ${outcome.note}` : ''}`)
            else if (outcome.stopped) notifySuccess('멈췄습니다. 옮긴 것은 없습니다.')
            if (outcome.failed.length) notifyError(`옮기지 못한 것 ${outcome.failed.length}개: ${outcome.failed.map((item) => `${item.name} (${item.why})`).join(', ')}`)
        } finally {
            archiving = false
            moving = null
            stopAsked = false
        }
        unpick()
        opened = ''
        await refreshKept()
    }
    async function restoreKeptModule(row: KeptModuleRow) {
        if (restoring || !row.item.key) return
        restoring = row.item.key
        try {
            let outcome = await restoreModule(row.item.key)
            if (outcome.ask) {
                if (!await alertConfirm(restoreModuleQuestion(row.item.name, outcome.ask))) return
                outcome = await restoreModule(row.item.key, true)
            }
            if (outcome.ok) notifySuccess(outcome.message)
            else notifyError(outcome.message || '불러오지 못했습니다.')
        } finally {
            restoring = ''
            await refreshKept()
        }
    }
    async function purgeKeptModuleRow(row: KeptModuleRow) {
        if (restoring) return
        if (!await alertConfirm(purgeModuleQuestion(row.item.name, row.state, moduleUse([row.item.id])))) return
        const outcome = await purgeKeptModule(row.item.key, row.item.id)
        if (outcome.ok) notifySuccess(outcome.message)
        else notifyError(outcome.message)
        await refreshKept()
    }
    async function restore(item: KeptPlugin) {
        if (restoring) return
        restoring = item.key
        try {
            let outcome = await restorePlugin(item.key)
            if (outcome.storedAsk) {
                // stored data kept with it meets other values in the app: the user says which stay (or leaves it)
                const answer = await alertSelect([...STORED_CHOICES], restoreStoredQuestion(item.displayName || item.name, outcome.storedAsk.total, outcome.storedAsk.differ))
                if (String(answer) !== '0' && String(answer) !== '1') return
                outcome = await restorePlugin(item.key, String(answer) === '0' ? 'kept' : 'current')
            }
            if (outcome.ok) notifySuccess(outcome.message)
            else notifyError(outcome.message)
        } finally {
            restoring = ''
        }
        await refreshKept()
    }
    async function purge(item: KeptPlugin) {
        if (!await alertConfirm(`보관함의 플러그인 "${item.displayName || item.name}"을(를) 영구히 지웁니다.${item.stored?.count ? `\n\n같이 보관한 저장 자료 ${item.stored.count}개(${sizeText(item.stored.bytes)})도 지웁니다.` : ''}\n\n되돌릴 수 없습니다. 앱에도 보관함에도 남지 않습니다.\n\n지울까요?`)) return
        if (await purgeKeptPlugin(item.key)) notifySuccess('보관함에서 지웠습니다.')
        else notifyError('보관함에서 지우지 못했습니다.')
        await refreshKept()
    }

    // A button a plugin put into the classic home's side menu or the settings menu: pressed here, since easy mode has no such menu.
    function run(menu: MenuDef) {
        onClose()
        try { menu.callback() } catch (error) { notifyError(`플러그인의 버튼이 멈췄습니다: ${error instanceof Error ? error.message : String(error)}`) }
    }

    // a press on a tab: its list from the start
    let turnSeen = untrack(() => turn)
    $effect.pre(() => {
        if (turn === turnSeen) return
        turnSeen = turn
        untrack(() => {
            opened = ''
            rowsMade = FIRST_ROWS
            folder = ''
            // (the opener that asks for the kept list presses the tab too)
            if (!easyAddons.kept) showKept = false
            unpick()
        })
    })
    /** The end of the rows made so far is on the screen, or a little below it. */
    let nearEnd = $state(true)
    function watchEnd(node: HTMLElement) {
        const watcher = new IntersectionObserver((seen) => { nearEnd = seen.at(-1)?.isIntersecting ?? true }, { root: node.closest('[data-easy-addons-list]'), rootMargin: '400px 0px' })
        watcher.observe(node)
        return () => { watcher.disconnect(); nearEnd = true }
    }
    $effect(() => {
        const rows = tab === 'modules' ? listModules.length : listPlugins.length
        if (rowsMade >= rows || !nearEnd) { untrack(() => onFilled?.()); return }
        const frame = requestAnimationFrame(() => { rowsMade += MORE_ROWS })
        return () => cancelAnimationFrame(frame)
    })

    function manage() {
        const route = tab === 'modules' ? SettingsRoute.Module : SettingsRoute.Plugin
        onClose()
        openSettings(route)
    }

    async function toBot(moduleId: string) {
        const module = (DBState.db.modules ?? []).find((item) => item.id === moduleId)
        if (!module || module.mcp) return
        if (!await alertConfirm(moduleToBotQuestion(module.name, countModuleToBot(module)))) return
        const made = makeBotFromModule(moduleId)
        if (made) notifySuccess(`작품 "${made.name}"을(를) 만들었습니다. 홈에 있습니다.`)
        else notifyError('작품으로 만들지 못했습니다.')
    }
</script>

<svelte:window onpointerup={paintEnd} onpointercancel={paintEnd} onpointermove={paintMove} onclick={clickAway} />

<div class="shrink-0 border-b border-darkborderc p-3" data-easy-addons-head>
    <div class="flex items-center gap-2">
    <label class="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full border border-darkborderc bg-darkbg px-3 focus-within:border-borderc">
        <SearchIcon size={16} class="shrink-0 text-textcolor2" />
        <input class="min-w-0 flex-1 bg-transparent text-sm text-textcolor outline-hidden placeholder:text-textcolor2" type="search" autocomplete="off"
            placeholder={tab === 'modules' ? '모듈 이름 · 설명 검색' : '플러그인 이름 검색'} bind:value={query} data-easy-addons-search />
    </label>
    <button type="button" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-accenttext hover:opacity-90" data-easy-addons-add
        aria-label={tab === 'modules' ? '모듈 추가' : '플러그인 추가'} title={tab === 'modules' ? '모듈 추가: 파일에서 가져오거나 새로 만듭니다' : '플러그인 추가: 파일(.js)에서 가져옵니다'} onclick={() => { void addNew() }}><PlusIcon size={18} /></button>
    </div>
    <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-textcolor2">
        <label class="inline-flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" bind:checked={onlyOn} data-easy-addons-only-on />켜진 것만
        </label>
        <select class="easy-addon-select" bind:value={folder} aria-label="폴더" title="RisuBard의 관리 화면에서 쓰는 폴더와 같습니다" data-easy-addons-folder>
            <option value="">폴더: 전체 ({folderCounts.all})</option>
            <option value="-">미분류 ({folderCounts.uncategorized})</option>
            {#each folders.folders as item}
                <option value={item.id}>{item.name} ({folderCounts.byFolderId[item.id] ?? 0})</option>
            {/each}
        </select>
        <select class="easy-addon-select" bind:value={order} aria-label="정렬" title="최근 추가: 앱 목록에 나중에 들어간 것부터(앱은 넣은 날짜를 적어 두지 않습니다). 용량: 앱을 열 때 받는 글 데이터의 크기 순서입니다. 모듈은 그림 파일의 크기를 옆에 따로 적습니다" data-easy-addons-order>
            <option value="">{orderLabel('', false)}</option>
            <option value="name">{orderLabel('name', backwards)}</option>
            <option value="new">{orderLabel('new', backwards)}</option>
            <option value="size">{orderLabel('size', backwards)}</option>
        </select>
        <button type="button" class="easy-addon-flip" disabled={order === ''} aria-pressed={backwards} aria-label="순서 뒤집기"
            title={order === '' ? '기본 순서는 뒤집을 수 없습니다. 이름, 최근 추가, 용량 가운데 하나를 고르면 뒤집을 수 있습니다' : backwards ? '순서를 뒤집어 놓았습니다. 누르면 원래대로 돌아갑니다' : '누르면 순서를 뒤집습니다'}
            data-easy-addons-flip onclick={() => { backwards = !backwards }}>
            {#if backwards}<ArrowUpIcon size={13} />{:else}<ArrowDownIcon size={13} />{/if}
        </button>
        {#if tab === 'plugins'}
            <select class="easy-addon-select" bind:value={use} aria-label="쓰는 곳" title="플러그인이 버튼을 넣은 곳으로 가립니다(돌고 있는 플러그인만 압니다)" data-easy-addons-use>
                <option value="">쓰는 곳: 전체</option>
                <option value="home">홈에서 쓰는 것</option>
                <option value="chat">채팅에서 쓰는 것</option>
                <option value="other">버튼 없음 · 모름</option>
            </select>
        {/if}
        <button type="button" class="rounded-full border border-darkborderc px-2 py-0.5 hover:border-borderc hover:text-textcolor disabled:opacity-50" disabled={!shownKeys.length || showKept} data-easy-addons-pick-all onclick={pickAllShown}>
            {shownKeys.length > 0 && shownKeys.every((key) => pickedNow.includes(key)) ? '보이는 것 모두 풀기' : '보이는 것 모두 고르기'}
        </button>
        <span class="flex-1"></span>
        <span data-easy-addons-count>{shown === total ? `${total}개` : `${total}개 중 ${shown}개`}</span>
    </div>
    {#if tab === 'modules'}
        <div class="mt-2 flex flex-wrap items-center gap-2 text-xs leading-relaxed text-textcolor2" data-easy-addons-note>
            <span class="min-w-0 flex-1">
                {#if bot}
                    "전체"는 모든 봇에서 켭니다. "이 봇"은 <strong class="font-semibold text-textcolor">{bot.name}</strong>(으)로 대화할 때만 켭니다.
                {:else}
                    "전체"는 모든 봇에서 켭니다. 봇 하나에만 켜려면 그 작품 화면이나 대화 화면에서 여세요.
                {/if}
            </span>
            {#if archiveAvailable || shells.length}
                <button type="button" class="inline-flex shrink-0 items-center gap-1 rounded-full border border-darkborderc px-2 py-0.5 hover:border-borderc hover:text-textcolor" class:is-kept-open={showKept} aria-pressed={showKept}
                    title="속을 NAS에 맡겨 두고 앱에는 빈 모듈만 남긴 것" data-easy-addons-kept-toggle onclick={() => { showKept = !showKept; unpick(); opened = '' }}>
                    <ArchiveIcon size={12} />{showKept ? '목록으로' : `보관함 ${archiveAvailable && keptModulesAsked && keptModules === null ? '?' : keptModuleRows.length}`}
                </button>
            {/if}
        </div>
    {:else}
        <div class="mt-2 flex flex-wrap items-center gap-2 text-xs leading-relaxed text-textcolor2" data-easy-addons-note>
            <span class="min-w-0 flex-1">끄면 그 플러그인을 바로 내리고, 켜면 다시 올립니다. 줄을 누르면 버튼과 업데이트가 펼쳐집니다.</span>
            {#if archiveAvailable}
                <button type="button" class="inline-flex shrink-0 items-center gap-1 rounded-full border border-darkborderc px-2 py-0.5 hover:border-borderc hover:text-textcolor" class:is-kept-open={showKept} aria-pressed={showKept}
                    title="앱에서 빼서 NAS에 맡겨 둔 플러그인" data-easy-addons-kept-toggle onclick={() => { showKept = !showKept; unpick(); opened = '' }}>
                    <ArchiveIcon size={12} />{showKept ? '목록으로' : `보관함 ${kept ? kept.length : '?'}`}
                </button>
            {/if}
            <button type="button" class="inline-flex shrink-0 items-center gap-1 rounded-full border border-darkborderc px-2 py-0.5 hover:border-borderc hover:text-textcolor disabled:opacity-50" disabled={checking || !updatable.length}
                title={updatable.length ? `업데이트 주소가 있는 플러그인 ${updatable.length}개를 확인합니다` : '업데이트 주소가 있는 플러그인이 없습니다'} data-easy-addons-check-updates onclick={checkUpdates}>
                <RefreshCwIcon size={12} class={checking ? 'animate-spin' : ''} />{checking ? '확인하는 중' : '업데이트 확인'}
            </button>
        </div>
    {/if}
</div>

<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-easy-addons-list bind:this={listBox}>
    {#if tab === 'modules' && !showKept && order === 'size' && pictureTrouble && pictureTrouble !== 'asking'}
        <p class="border-b border-darkborderc bg-darkbg px-3 py-2 text-xs leading-relaxed text-textcolor2" data-easy-addons-picture-trouble>그림 크기를 읽지 못했습니다: {pictureTrouble}. 글 크기와 순서는 그대로 맞습니다.</p>
    {/if}
    {#if tab === 'modules' && showKept}
        <p class="border-b border-darkborderc bg-darkbg px-3 py-2 text-xs leading-relaxed text-textcolor2" data-easy-kept-note>
            보관함의 모듈은 내용이 NAS에 있고 앱에는 빈 모듈만 있어서 작동하지 않습니다. 그림 파일은 그 자리에 그대로 있습니다. 불러오면 내용이 그대로 돌아오고, 켜 둔 것과 묶어 둔 것도 그대로입니다.
        </p>
        {#if archiveAvailable && keptModules === null}
            <p class="border-b border-darkborderc px-3 py-2 text-xs text-textcolor2" data-easy-kept-failed>보관함을 읽지 못했습니다. 잠시 뒤에 다시 열어 주세요.</p>
        {/if}
        {#each keptModuleRows as row, at (keptModuleKeys[at])}
            {@const note = keptModuleNote(row)}
            <div class="easy-addon" data-easy-kept-module={row.item.id} data-easy-kept-state={row.missing || row.state}>
                <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm font-semibold">{row.item.name || '(이름 없음)'}</span>
                    <span class="block truncate text-xs text-textcolor2" data-easy-kept-facts>{keptModuleFacts(row.item)}</span>
                    {#if note}<span class="block text-xs text-textcolor2" data-easy-kept-module-note>{note}</span>{/if}
                </span>
                <button type="button" class="easy-addon-action shrink-0" disabled={Boolean(restoring) || !row.item.key} data-easy-kept-restore onclick={() => restoreKeptModule(row)}>{restoring && restoring === row.item.key ? '불러오는 중' : '불러오기'}</button>
                <button type="button" class="easy-addon-action is-danger shrink-0" disabled={Boolean(restoring) || row.missing === 'offline' || row.missing === 'loading' || row.missing === 'unread'} data-easy-kept-purge onclick={() => purgeKeptModuleRow(row)}>영구 삭제</button>
            </div>
        {:else}
            <p class="p-6 text-center text-sm text-textcolor2" data-easy-addons-empty>보관함에 모듈이 없습니다. 목록에서 고른 뒤 아래의 "보관함으로"를 누르면 여기로 옵니다.</p>
        {/each}
        {#if keptModulesBroken}
            <p class="p-3 text-xs text-textcolor2" data-easy-kept-broken>읽을 수 없는 파일 {keptModulesBroken}개가 보관함 폴더에 있습니다. 그대로 두었습니다.</p>
        {/if}
    {:else if tab === 'modules'}
        {#each listModules.slice(0, rowsMade) as row, at (moduleKeys[at])}
            {@const name = row.module.name || '(이름 없음)'}
            {@const inside = folderOf(row.module.id)}
            <div class="easy-addon" class:is-picked={isPicked(row.module.id)} data-easy-addon-key={row.module.id} data-easy-module={row.module.id} data-easy-module-on={row.ways.length > 0} data-easy-addon-picked={isPicked(row.module.id)}>
                <button type="button" role="checkbox" aria-checked={isPicked(row.module.id)} aria-label={`${name} 고르기`} class="easy-addon-box" data-easy-addon-box
                    onpointerdown={(event) => boxDown(event, row.module.id)} onclick={(event) => boxClick(event, row.module.id)}>
                    <CheckIcon size={13} />
                </button>
                <button type="button" class="flex min-w-0 flex-1 items-center gap-1 text-start" aria-expanded={opened === row.module.id} data-easy-module-open onclick={() => { opened = opened === row.module.id ? '' : row.module.id }}>
                    <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-semibold">{#if added.includes(row.module.id)}<span class="easy-addon-new">새로 넣음</span>{/if}{name}</span>
                        <span class="block truncate text-xs" class:text-primary={row.ways.length > 0} class:text-textcolor2={row.ways.length === 0} data-easy-module-ways>
                            {row.ways.length ? `켜짐 · ${waysText(row.ways)}` : '꺼짐'}
                        </span>
                        {#if order === 'size'}
                            <span class="block truncate text-xs text-textcolor2">
                                글 <span data-easy-addon-size>{sizeWords(`m:${row.module.id}`)}</span>{#if pictureBytes}{@const pictures = picturesOf(row.module, pictureBytes)}{' · '}<span data-easy-addon-pictures>{pictures.count ? `그림 ${formatBytes(pictures.bytes)} (${pictures.count}개)` : '그림 없음'}</span>{:else if pictureTrouble === 'asking'}{' · '}<span data-easy-addon-pictures-wait>그림 크기 읽는 중</span>{/if}
                            </span>
                        {/if}
                        {#if inside}
                            <span class="flex items-center gap-1 truncate text-xs text-textcolor2" data-easy-addon-folder><FolderIcon size={11} class="shrink-0" />{inside.name}</span>
                        {/if}
                    </span>
                    <ChevronDownIcon size={14} class={`shrink-0 text-textcolor2 transition-transform ${opened === row.module.id ? 'rotate-180' : ''}`} />
                </button>
                <span class="easy-addon-switch" data-easy-module-everywhere>
                    <span>전체</span>
                    <ShSwitch size="sm" checked={row.everywhere} ariaLabel={`${name}: 모든 봇에서 켜기`} onCheckedChange={() => toggleModuleEverywhere(row.module.id)} />
                </span>
                {#if bot}
                    <span class="easy-addon-switch" data-easy-module-bot>
                        <span>이 봇</span>
                        <ShSwitch size="sm" checked={row.forBot} ariaLabel={`${name}: 이 봇에서만 켜기`} onCheckedChange={() => { toggleModuleForBot(chaId, row.module.id) }} />
                    </span>
                {/if}
            </div>
            {#if opened === row.module.id}
                <div class="easy-addon-more" data-easy-addon-more data-easy-module-more>
                    {#if descriptionEdit?.id === row.module.id}
                        <!-- 방주(g36): 모듈의 설명을 그 자리에서 고치기 -->
                        <textarea class="w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-xs leading-relaxed text-textcolor" rows="6" aria-label="모듈 설명 고치기" data-easy-module-description-box bind:value={descriptionEdit.text}></textarea>
                        <div class="mt-1 flex flex-wrap gap-2">
                            <button type="button" class="easy-addon-action" data-easy-module-description-save onclick={saveDescription}>저장</button>
                            <button type="button" class="easy-addon-action" data-easy-module-description-cancel onclick={() => { descriptionEdit = null }}>취소</button>
                        </div>
                    {:else}
                        <div class="flex items-start gap-1">
                            <p class="min-w-0 flex-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-textcolor2" data-easy-module-description>{row.module.description?.trim() || '설명이 없습니다.'}</p>
                            <button type="button" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-textcolor2 hover:bg-selected hover:text-textcolor" aria-label="{name} 설명 고치기" title="설명 고치기" data-easy-module-description-edit onclick={() => { descriptionEdit = { id: row.module.id, text: row.module.description ?? '' } }}><PencilIcon size={13} /></button>
                        </div>
                    {/if}
                    {#if intro?.id === row.module.id}
                        <div class="mt-2 rounded-md border border-darkborderc bg-darkbg p-2" data-easy-module-intro-box>
                            <!-- 어느 모델에게 부탁할지. 결과가 마음에 안 들면 여기서 바꾸고 "AI 소개글"을 다시 누른다(기본값은 간편 설정에서 정한다). -->
                            <div class="mb-2"><EasyHelperModel here showLine /></div>
                            {#if !intro.asked}
                                <!-- 아직 아무것도 보내지 않았다. "시작"을 눌러야 나간다. -->
                                <p class="break-words text-xs text-textcolor2" data-easy-module-intro-sending>
                                    {#if easyIntro.namesOnly}
                                        보내는 것: 모듈 이름, 로어북 항목의 이름들, 정규식과 트리거의 개수. ("항목 이름만 보내기"가 켜져 있어 항목의 내용은 보내지 않습니다.)
                                    {:else}
                                        보내는 것: 모듈 이름, 로어북 항목의 이름들과 내용의 앞부분(합쳐서 6,000자까지), 정규식과 트리거의 개수.
                                    {/if}
                                </p>
                                <div class="mt-2 flex flex-wrap items-center gap-2">
                                    <button type="button" class="shrink-0 whitespace-nowrap rounded-md bg-selected px-4 py-1.5 text-sm font-medium text-textcolor hover:opacity-90 disabled:opacity-50" disabled={noHelper} data-easy-module-intro-start onclick={() => writeIntro(row.module.id)}>시작</button>
                                    <span class="min-w-[min(10rem,100%)] flex-1 break-words text-xs text-textcolor2" data-easy-module-intro-start-note>{noHelper ? '위에서 모델을 골라야 시작할 수 있습니다.' : '시작을 눌러야 소개글을 부탁합니다. 답은 먼저 보여 드리고, 넣겠다고 하실 때만 설명 칸에 넣습니다.'}</span>
                                    <button type="button" class="easy-addon-action shrink-0" data-easy-module-intro-close onclick={dropIntro}>닫기</button>
                                </div>
                            {:else if intro.busy}
                                <div class="flex flex-wrap items-center gap-2">
                                    <span class="min-w-0 flex-1 text-xs text-textcolor2">고른 모델에 이 모듈 내용의 일부를 보내 소개글을 받는 중입니다.</span>
                                    <button type="button" class="easy-addon-action shrink-0" data-easy-module-intro-stop onclick={dropIntro}>그만</button>
                                </div>
                            {:else if intro.error}
                                <div class="flex flex-wrap items-center gap-2">
                                    <span class="min-w-0 flex-1 break-words text-xs text-textcolor2" data-easy-module-intro-error>소개글을 받지 못했습니다: {intro.error}</span>
                                    <button type="button" class="easy-addon-action shrink-0" disabled={noHelper} data-easy-module-intro-again onclick={() => writeIntro(row.module.id)}>다시 받기</button>
                                    <button type="button" class="easy-addon-action shrink-0" onclick={dropIntro}>닫기</button>
                                </div>
                            {:else}
                                <p class="text-xs text-textcolor2">모델이 쓴 소개글입니다. 아직 어디에도 넣지 않았습니다.</p>
                                {#if introEdit}
                                    <!-- 방주(g36): 넣기 전에 손으로 고치기 -->
                                    <textarea class="mt-1 w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-xs leading-relaxed text-textcolor" rows="6" aria-label="소개글 고치기" data-easy-module-intro-edit-box bind:value={introEdit.text}></textarea>
                                    {#if introEdit.note}<p class="mt-1 text-xs text-draculared" role="status">{introEdit.note}</p>{/if}
                                    <div class="mt-2 flex flex-wrap gap-2">
                                        <button type="button" class="easy-addon-action" data-easy-module-intro-edit-keep onclick={keepIntroEdit}>고친 대로 두기</button>
                                        <button type="button" class="easy-addon-action" data-easy-module-intro-edit-cancel onclick={() => { introEdit = null }}>취소</button>
                                    </div>
                                {:else}
                                <p class="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed" data-easy-module-intro-text>{intro.text}</p>
                                <div class="mt-2 flex flex-wrap gap-2">
                                    <button type="button" class="easy-addon-action" data-easy-module-intro-use onclick={useIntro}>설명 칸에 넣기</button>
                                    <button type="button" class="easy-addon-action" data-easy-module-intro-edit onclick={() => { if (intro) introEdit = { text: intro.text, note: '' } }}><PencilIcon size={12} class="mr-1 inline" />고치기</button>
                                    <!-- 결과가 마음에 안 들 때: 위에서 모델을 바꾸고 다시 받는다(지금 보이는 답은 버려진다. 아직 어디에도 넣지 않은 답이다). -->
                                    <button type="button" class="easy-addon-action" disabled={noHelper} data-easy-module-intro-again onclick={() => writeIntro(row.module.id)}>다시 받기</button>
                                    <button type="button" class="easy-addon-action" data-easy-module-intro-drop onclick={dropIntro}>버리기</button>
                                </div>
                                {/if}
                            {/if}
                        </div>
                    {/if}
                    <div class="mt-2 flex flex-wrap items-center gap-2">
                        <button type="button" class="easy-addon-action" title="이름, 설명, 로어북, 정규식, 트리거, 그림을 이 자리에서 고칩니다" data-easy-module-edit-open onclick={() => openEasyModuleEdit(row.module.id)}>수정</button>
                        <button type="button" class="easy-addon-action" disabled={Boolean(intro?.busy)} aria-expanded={intro?.id === row.module.id}
                            title="AI 소개글 상자를 엽니다. 여기서는 아무것도 보내지 않습니다 — 상자 안에서 모델을 고르고 '시작'을 눌러야 고른 모델(AI 도우미 모델)로 나갑니다. 답은 먼저 보여 드리고, 넣겠다고 하실 때만 설명 칸에 넣습니다"
                            data-easy-module-intro onclick={() => openIntro(row.module.id)}>AI 소개글</button>
                        <label class="inline-flex items-center gap-1 text-xs text-textcolor2" title="켜면 로어북 항목의 내용은 보내지 않고, 모듈 이름과 항목 이름들, 정규식과 트리거의 개수만 보냅니다. 모델이 내용 때문에 거절할 때 씁니다.">
                            <input type="checkbox" checked={easyIntro.namesOnly} data-easy-intro-names-only onchange={(event) => setIntroNamesOnly(event.currentTarget.checked)} />
                            항목 이름만 보내기
                        </label>
                        <button type="button" class="easy-addon-action" disabled={Boolean(row.module.mcp)} data-easy-module-to-bot onclick={() => toBot(row.module.id)}>작품으로 만들기</button>
                        {#if row.module.mcp}
                            <span class="text-xs text-textcolor2">바깥 도구에 연결하는 모듈(MCP)은 작품으로 만들 수 없습니다.</span>
                        {/if}
                    </div>
                </div>
            {/if}
        {:else}
            <p class="p-6 text-center text-sm text-textcolor2" data-easy-addons-empty>
                {moduleRows.length ? '찾는 모듈이 없습니다.' : '모듈이 없습니다. 위의 + 버튼으로 넣을 수 있습니다.'}
            </p>
        {/each}
        {#if listModules.length > rowsMade}<div class="h-px" data-easy-addons-end {@attach watchEnd}></div>{/if}
    {:else if showKept}
        <p class="border-b border-darkborderc bg-darkbg px-3 py-2 text-xs leading-relaxed text-textcolor2" data-easy-kept-note>
            보관함의 플러그인은 앱에 없어서 돌지 않습니다. 불러오면 코드, 설정값, 켜짐 여부가 그대로 돌아옵니다.
        </p>
        {#if kept === null}
            <p class="p-6 text-center text-sm text-textcolor2" data-easy-kept-failed>보관함을 읽지 못했습니다. 잠시 뒤에 다시 열어 주세요.</p>
        {:else}
            {#each kept as item (item.key)}
                {@const api = apiLabel(item.api)}
                <div class="easy-addon" data-easy-kept={item.name}>
                    <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-semibold">{item.displayName || item.name}</span>
                        <span class="block truncate text-xs text-textcolor2" data-easy-kept-facts>
                            {api}{api && item.versionOfPlugin ? ' · ' : ''}{item.versionOfPlugin ? `v${item.versionOfPlugin}` : ''} · 보관 {shortDate(item.archivedAt)} · {sizeText(item.bytes)} · {item.enabled ? '켜져 있던 것' : '꺼져 있던 것'}{item.folder ? ` · 폴더: ${item.folder}` : ''}
                        </span>
                        {#if item.stored?.count}
                            <span class="block truncate text-xs text-textcolor2" data-easy-kept-stored>{keptStoredLine(item.stored.count, item.stored.bytes)}</span>
                        {/if}
                    </span>
                    <button type="button" class="easy-addon-action shrink-0" disabled={Boolean(restoring)} data-easy-kept-restore onclick={() => restore(item)}>{restoring === item.key ? '불러오는 중' : '불러오기'}</button>
                    <button type="button" class="easy-addon-action is-danger shrink-0" disabled={Boolean(restoring)} data-easy-kept-purge onclick={() => purge(item)}>영구 삭제</button>
                </div>
            {:else}
                <p class="p-6 text-center text-sm text-textcolor2" data-easy-addons-empty>보관함에 플러그인이 없습니다. 목록에서 고른 뒤 아래의 "보관함으로"를 누르면 여기로 옵니다.</p>
            {/each}
            {#if keptBroken}
                <p class="p-3 text-xs text-textcolor2" data-easy-kept-broken>읽을 수 없는 파일 {keptBroken}개가 보관함 폴더에 있습니다. 그대로 두었습니다.</p>
            {/if}
        {/if}
    {:else}
        {#each listPlugins.slice(0, rowsMade) as row, at (pluginKeys[at])}
            {@const key = row.plugin.name}
            {@const name = row.plugin.displayName || row.plugin.name || '(이름 없음)'}
            {@const inside = folderOf(key)}
            {@const mine = buttons.get(key)}
            {@const api = apiLabel(row.plugin.version)}
            {@const since = seen[key]?.at}
            <div class="easy-addon" class:is-picked={isPicked(key)} data-easy-addon-key={key} data-easy-plugin={key} data-easy-plugin-on={Boolean(row.plugin.enabled)} data-easy-addon-picked={isPicked(key)}>
                <button type="button" role="checkbox" aria-checked={isPicked(key)} aria-label={`${name} 고르기`} class="easy-addon-box" data-easy-addon-box
                    onpointerdown={(event) => boxDown(event, key)} onclick={(event) => boxClick(event, key)}>
                    <CheckIcon size={13} />
                </button>
                <button type="button" class="flex min-w-0 flex-1 items-center gap-1 text-start" aria-expanded={opened === `plugin:${key}`} data-easy-plugin-open onclick={() => { opened = opened === `plugin:${key}` ? '' : `plugin:${key}` }}>
                    <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-semibold">{#if added.includes(key)}<span class="easy-addon-new">새로 넣음</span>{/if}{name}</span>
                        <span class="block truncate text-xs" class:text-primary={row.plugin.enabled} class:text-textcolor2={!row.plugin.enabled} data-easy-plugin-state
                            title={since ? '날짜는 이 브라우저가 이 버전을 처음 본 날입니다(앱은 날짜를 적어 두지 않습니다)' : '이 버전이 언제 들어왔는지는 모릅니다(앱은 날짜를 적어 두지 않습니다). 버전이 바뀌면 그날부터 적습니다'}>
                            {row.plugin.enabled ? '켜짐' : '꺼짐'}{api ? ` · ${api}` : ''}{row.plugin.versionOfPlugin ? ` · v${row.plugin.versionOfPlugin}` : ''}{since ? ` (${shortDate(since)})` : ''}{order === 'size' ? ` · ${sizeWords(`p:${key}`)}` : ''}
                        </span>
                        <span class="flex items-center gap-1 truncate text-xs text-textcolor2">
                            <span data-easy-plugin-use>{row.useLabel}</span>
                            {#if inside}<span class="flex items-center gap-1" data-easy-addon-folder>· <FolderIcon size={11} class="shrink-0" />{inside.name}</span>{/if}
                            {#if updates[key]}<span class="font-semibold text-primary" data-easy-plugin-newer>· 새 버전 v{updates[key]}</span>{/if}
                        </span>
                    </span>
                    <ChevronDownIcon size={14} class={`shrink-0 text-textcolor2 transition-transform ${opened === `plugin:${key}` ? 'rotate-180' : ''}`} />
                </button>
                <span class="easy-addon-switch" data-easy-plugin-switch>
                    <ShSwitch size="sm" checked={Boolean(row.plugin.enabled)} ariaLabel={`${name}: 켜고 끄기`} onCheckedChange={() => { togglePlugin(row.index) }} />
                </span>
            </div>
            {#if opened === `plugin:${key}`}
                <div class="easy-addon-more" data-easy-addon-more data-easy-plugin-more>
                    <p class="break-words text-xs text-textcolor2">이름: {row.plugin.name}</p>
                    <div class="mt-2"><button type="button" class="easy-addon-action" title="설정값과, 묻지 않고 허용하거나 막을 권한을 이 자리에서 정합니다" data-easy-plugin-edit-open onclick={() => openEasyPluginEdit(key)}>설정 · 권한</button></div>
                    {#if mine && (mine.home.length || mine.settings.length)}
                        <p class="mt-2 text-xs text-textcolor2">홈에서 쓰는 버튼입니다(기존 화면의 옆 메뉴나 설정 메뉴에 들어가는 것). 여기서 누를 수 있습니다.</p>
                        <div class="mt-1 flex flex-wrap gap-2">
                            {#each [...mine.home, ...mine.settings] as menu}
                                <button type="button" class="easy-addon-action" data-easy-plugin-run={menu.id} onclick={() => run(menu)}>{menu.name}</button>
                            {/each}
                        </div>
                    {/if}
                    {#if mine?.chat.length}
                        <p class="mt-2 break-words text-xs text-textcolor2">채팅 화면에 넣은 버튼: {mine.chat.map((menu) => menu.name).join(', ')}</p>
                    {/if}
                    {#if !row.plugin.enabled}
                        <p class="mt-2 text-xs text-textcolor2">꺼져 있어서 버튼이 없습니다. 켜면 여기에 나옵니다.</p>
                    {/if}
                    <div class="mt-2 flex flex-wrap items-center gap-2">
                        {#if !row.plugin.updateURL}
                            <span class="text-xs text-textcolor2">업데이트 주소가 없는 플러그인입니다. 새 판은 "자세한 관리 열기"에서 파일로 넣습니다.</span>
                        {:else if updates[key]}
                            <button type="button" class="easy-addon-action" disabled={updating === key} data-easy-plugin-update onclick={() => update(key)}>
                                <RefreshCwIcon size={13} class={`-mt-0.5 mr-1 inline ${updating === key ? 'animate-spin' : ''}`} />v{updates[key]}(으)로 업데이트
                            </button>
                        {:else}
                            <button type="button" class="easy-addon-action" data-easy-plugin-check onclick={() => lookForUpdate(key)}>업데이트 확인</button>
                            {#if key in updates}<span class="text-xs text-textcolor2" data-easy-plugin-latest>최신입니다.</span>{/if}
                        {/if}
                    </div>
                    {#if previous[key]}
                        <div class="mt-2 flex flex-wrap items-center gap-2" data-easy-plugin-previous>
                            <button type="button" class="easy-addon-action" disabled={Boolean(rolling) || Boolean(updating)} data-easy-plugin-rollback onclick={() => rollback(key)}>
                                {rolling === key ? '되돌리는 중' : `이전 버전${previous[key].versionOfPlugin ? ` v${previous[key].versionOfPlugin}` : ''}(으)로 되돌리기`}
                            </button>
                            <span class="text-xs text-textcolor2">업데이트하기 전 것 하나를 보관해 둔 것입니다({shortDate(previous[key].archivedAt)}, {sizeText(previous[key].bytes)}).</span>
                        </div>
                    {/if}
                </div>
            {/if}
        {:else}
            <p class="p-6 text-center text-sm text-textcolor2" data-easy-addons-empty>
                {pluginRows.length ? '찾는 플러그인이 없습니다.' : '플러그인이 없습니다. 위의 + 버튼으로 넣을 수 있습니다.'}
            </p>
        {/each}
        {#if listPlugins.length > rowsMade}<div class="h-px" data-easy-addons-end {@attach watchEnd}></div>{/if}
    {/if}
</div>

{#if moving}
    <div class="shrink-0 border-t border-darkborderc bg-darkbg px-3 py-2" data-easy-addons-moving>
        <div class="flex items-center gap-2 text-sm">
            <span class="min-w-0 flex-1"><strong class="font-semibold">보관함으로 옮기는 중</strong> <span class="text-textcolor2" data-easy-moving-text>{progressText(moving.handled, moving.total, moving.now - moving.startedAt)}</span></span>
            <button type="button" class="easy-addon-action shrink-0" disabled={stopAsked} title="지금 옮기는 것까지만 하고 멈춥니다. 이미 옮긴 것은 옮겨진 채로 남습니다" data-easy-bulk="stop" onclick={() => { stopAsked = true }}>{stopAsked ? '멈추는 중' : '멈추기'}</button>
        </div>
        <div class="easy-addon-meter mt-2" role="progressbar" aria-valuemin={0} aria-valuemax={moving.total} aria-valuenow={moving.handled}><span style:width="{moving.total ? Math.round(moving.handled / moving.total * 100) : 0}%"></span></div>
    </div>
{:else if pickedNow.length}
    <div class="shrink-0 border-t border-darkborderc bg-darkbg px-3 py-2" data-easy-addons-bulk>
        <div class="flex items-center gap-2 text-sm">
            <strong class="font-semibold" data-easy-addons-picked>{pickedNow.length}개 고름</strong>
            <span class="flex-1"></span>
            <button type="button" class="text-xs text-textcolor2 hover:text-textcolor" data-easy-addons-unpick onclick={unpick}>고르기 풀기</button>
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">
            {#if tab === 'modules'}
                <button type="button" class="easy-addon-action" data-easy-bulk="everywhere-on" onclick={() => bulkEverywhere(true)}>전체 켜기</button>
                <button type="button" class="easy-addon-action" data-easy-bulk="everywhere-off" onclick={() => bulkEverywhere(false)}>전체 끄기</button>
                {#if bot}
                    <button type="button" class="easy-addon-action" data-easy-bulk="bot-on" onclick={() => bulkForBot(true)}>이 봇에 묶기</button>
                    <button type="button" class="easy-addon-action" data-easy-bulk="bot-off" onclick={() => bulkForBot(false)}>이 봇에서 풀기</button>
                {/if}
            {:else}
                <button type="button" class="easy-addon-action" data-easy-bulk="plugins-on" onclick={() => bulkPlugins(true)}>켜기</button>
                <button type="button" class="easy-addon-action" data-easy-bulk="plugins-off" onclick={() => bulkPlugins(false)}>끄기</button>
                <button type="button" class="easy-addon-action" title="고른 플러그인의 권한을 한 화면에서 같이 정합니다" data-easy-bulk="permissions" onclick={() => openEasyPluginPermissions(pickedNow)}>권한</button>
            {/if}
            {#if archiveAvailable}
                <button type="button" class="easy-addon-action" disabled={archiving} data-easy-bulk="archive" onclick={bulkArchive}>
                    <ArchiveIcon size={13} class="-mt-0.5 mr-1 inline" />{archiving ? '옮기는 중' : '보관함으로'}
                </button>
            {/if}
            <button type="button" class="easy-addon-action" data-easy-bulk="folder" onclick={bulkFolder}>
                <FolderIcon size={13} class="-mt-0.5 mr-1 inline" />폴더로
            </button>
            <button type="button" class="easy-addon-action is-danger" disabled={deleting} data-easy-bulk="delete" onclick={bulkDelete}>
                <Trash2Icon size={13} class="-mt-0.5 mr-1 inline" />지우기
            </button>
        </div>
    </div>
{/if}

<div class="shrink-0 border-t border-darkborderc p-2" style:padding-bottom="calc(0.5rem + env(safe-area-inset-bottom))">
    <button type="button" class="easy-addon-manage" data-easy-addons-manage onclick={manage}>
        <ExternalLinkIcon size={16} class="shrink-0" />
        <span class="min-w-0 flex-1">
            자세한 관리 열기
            <span class="block text-xs text-textcolor2">{tab === 'modules' ? '폴더 고치기 · MCP 넣기 · 내보내기' : '폴더 고치기 · 설정값 바꾸기 · 허용'}</span>
        </span>
    </button>
</div>

<style>
    .is-kept-open {
        border-color: var(--color-primary);
        color: var(--color-textcolor);
    }
    .easy-addon-select {
        max-width: 11rem;
        padding: 0.1rem 0.4rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        background: var(--color-darkbg);
        color: var(--color-textcolor2);
        font-size: 0.75rem;
    }
    .easy-addon-meter {
        height: 0.3rem;
        overflow: hidden;
        border-radius: 999px;
        background: var(--color-darkborderc);
    }
    .easy-addon-meter span {
        display: block;
        height: 100%;
        background: var(--color-borderc);
        transition: width 150ms linear;
    }
    .easy-addon-flip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 1.5rem;
        height: 1.5rem;
        flex: none;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        background: var(--color-darkbg);
        color: var(--color-textcolor2);
    }
    .easy-addon-flip:hover:not(:disabled) {
        border-color: var(--color-borderc);
        color: var(--color-textcolor);
    }
    .easy-addon-flip[aria-pressed='true'] {
        border-color: var(--color-borderc);
        color: var(--color-textcolor);
    }
    .easy-addon-flip:disabled {
        opacity: 0.4;
    }
    .easy-addon-new {
        margin-right: 0.35rem;
        padding: 0.05rem 0.4rem;
        border-radius: 999px;
        background: var(--color-primary);
        color: var(--color-accenttext);
        font-size: 0.6875rem;
        font-weight: 600;
    }
    .easy-addon {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-height: 3.25rem;
        padding: 0.5rem 0.75rem;
        border-bottom: 1px solid var(--color-darkborderc);
    }
    .easy-addon.is-picked {
        background: color-mix(in srgb, var(--color-primary) 12%, transparent);
    }
    .easy-addon-box {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 1.25rem;
        height: 1.25rem;
        border-radius: calc(var(--risu-radius-md) * 0.6);
        /* the tick is always there and only shown when picked: nothing under the pointer is taken away while it is pressed */
        color: transparent;
        cursor: pointer;
        /* a bigger place to press than it looks */
        box-sizing: content-box;
        padding: 0;
        margin: -0.4rem;
        background-clip: content-box;
        border: 0.4rem solid transparent;
        outline: 1px solid var(--color-borderc);
        outline-offset: -0.4rem;
    }
    .easy-addon-box[aria-checked='true'] {
        background-color: var(--color-primary);
        outline-color: var(--color-primary);
        color: var(--color-accenttext);
    }
    .easy-addon-action.is-danger {
        color: var(--color-draculared);
    }
    .easy-addon-switch {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        gap: 0.2rem;
        flex-shrink: 0;
        font-size: 0.6875rem;
        color: var(--color-textcolor2);
        white-space: nowrap;
    }
    .easy-addon-more {
        padding: 0.6rem 0.9rem 0.8rem;
        border-bottom: 1px solid var(--color-darkborderc);
        background: var(--color-darkbg);
    }
    .easy-addon-action {
        padding: 0.3rem 0.8rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        font-size: 0.8125rem;
        background: var(--color-bgcolor);
    }
    .easy-addon-action:hover:not(:disabled) {
        border-color: var(--color-borderc);
    }
    .easy-addon-action:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
    .easy-addon-manage {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        width: 100%;
        min-height: 2.75rem;
        padding: 0.5rem 0.75rem;
        border-radius: var(--risu-radius-lg);
        font-size: 0.9rem;
        text-align: start;
    }
    .easy-addon-manage:hover {
        background: var(--color-selected);
    }
</style>
