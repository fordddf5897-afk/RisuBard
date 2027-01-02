<script lang="ts">
    import { ArchiveIcon, ChevronDownIcon, ExternalLinkIcon, FolderIcon, FolderPlusIcon, HouseIcon, PencilIcon, PlusIcon, SearchIcon, SettingsIcon, TagsIcon, XIcon } from '@lucide/svelte'
    import { onMount, untrack } from 'svelte'
    import { get } from 'svelte/store'
    import { DBState } from 'src/ts/stores.svelte'
    import { doingChat } from 'src/ts/process/generationState'
    import { alertConfirm, alertNormal } from 'src/ts/alert'
    import { askName } from 'src/ts/easyMode/askName'
    import { HOME_SORTS, filterWorks, flipWorks, listWorks, popularTags, pressSort, recentlyPlayed, sortArrow, sortEnd, sortWorks, type EasyWork, type EasyWorkSort } from 'src/ts/easyMode/works'
    import { MOVED_NOTE_KEY, moveWorksToArchive } from 'src/ts/easyMode/archiveMove'
    import { NO_FOLDER, countWithoutFolder, createFolder, filterByFolder, folderNameProblem, listFolders } from 'src/ts/easyMode/folders'
    import { LIST_PAGE, nextLimit, onVisible } from 'src/ts/easyMode/visible'
    import { ARCHIVE_PATH, archiveAvailable, easyPrefs, easyView, saveEasyPrefs, setEasyModeEnabled } from 'src/ts/easyMode/state.svelte'
    import { formatPreviewTime } from 'src/ts/risubard/chatPreviewText'
    import EasyWorkCard from './EasyWorkCard.svelte'
    import EasyImage from './EasyImage.svelte'
    import EasySheet from './EasySheet.svelte'
    import EasyFolderEditor from './EasyFolderEditor.svelte'
    import EasyTagManager from './EasyTagManager.svelte'
    import EasyMakers from './EasyMakers.svelte'
    import EasyVarCount from './EasyVarCount.svelte'
    import EasyStatusHunt from './EasyStatusHunt.svelte'
    import { fillRealmMakers } from 'src/ts/easyMode/realmFillApply'
    import { loadTranslatedNames, translatedNames, withTranslatedNames } from 'src/ts/easyMode/translatedNames'
    import { toast } from 'svelte-sonner'
    import { rowKeys } from 'src/ts/easyMode/rowKeys'

    interface Props {
        onOpenWork: (chaId: string) => void
        onContinue: (chaId: string, chatId?: string) => void
        onAddWork: () => void
        onOpenSettings: () => void
    }

    let { onOpenWork, onContinue, onAddWork, onOpenSettings }: Props = $props()

    let query = $state('')
    let activeTag = $state<string | null>(null)

    // 방주: translated names (kept apart from the bots) are shown under the names and found by the search.
    const works = $derived(withTranslatedNames(listWorks(DBState.db.characters), $translatedNames))
    $effect(() => {
        void DBState.db.characters.length
        untrack(() => { void loadTranslatedNames(DBState.db.characters.map((character) => character?.chaId).filter((id) => typeof id === 'string')) })
    })
    const tags = $derived(popularTags(works, 24))
    const recent = $derived(recentlyPlayed(works, 12))
    const recentKeys = $derived(rowKeys(recent, (work) => work.chaId))

    // Folders are RisuAI's own (db.characterOrder), so the classic sidebar shows the same ones.
    const folders = $derived(listFolders(DBState.db.characterOrder, works))
    const withoutFolder = $derived(countWithoutFolder(works, DBState.db.characterOrder))
    // A choice that no longer exists falls back to every work: a folder that was deleted (here
    // or on the classic screen), or "폴더 없음" once nothing is outside folders any more.
    const activeFolder = $derived(
        easyView.homeFolder === null ? null
            : easyView.homeFolder === NO_FOLDER ? (folders.length > 0 && withoutFolder > 0 ? NO_FOLDER : null)
                : folders.some((item) => item.id === easyView.homeFolder) ? easyView.homeFolder : null
    )
    const activeFolderInfo = $derived(folders.find((item) => item.id === activeFolder))
    let editingFolder = $state<string | null>(null)
    // 방주: the screen that adds a tag to, or takes one from, many works at once.
    let managingTags = $state(false)
    // 방주: tags that are really a community id or a Realm id are moved into the "who made it" values here.
    let managingMakers = $state(false)
    // 방주: 변수를 쓰는 작품 세기(상태창 패널 준비). 읽기만 한다.
    let countingVars = $state(false)
    // 방주(g51): 상태창 찾기(쓰는 작품, 보관함, 모듈, 플러그인). 읽기만 한다.
    let huntingStatus = $state(false)
    // 방주: the buttons of the top row at the left end (간편 모드 설정 → 윗줄 버튼 자리).
    const topLeft = $derived(easyPrefs.topButtons === 'left')
    // 방주: bots downloaded from Realm inside the app get the entry's "by" name as their Realm id, where none is written.
    // Looked at when the home opens and when a bot is added. (The toast is raised directly: the app's notify helpers
    // also close a progress window that may be open, which a background step must not do.)
    $effect(() => {
        void DBState.db.characters.length
        untrack(() => {
            void fillRealmMakers().then(({ filled }) => {
                if (filled > 0) toast.success(`Realm 아이디 ${filled}개를 채웠습니다`, { description: 'Realm에서 받은 봇의 만든 사람(by 뒤의 이름)입니다. 작품 화면의 만든 사람에서 고칠 수 있습니다.' })
            }).catch(() => {})
        })
    })
    // On touch screens the chips stick right under the header, so they need its height.
    let headerHeight = $state(0)

    // 방주 K1: only works made from chatbot-site prompts.
    let siteOnly = $state(false)
    const siteCount = $derived(works.filter((work) => work.siteBased).length)
    $effect(() => { if (siteCount === 0) siteOnly = false })
    const sorted = $derived(sortWorks(
        filterWorks(filterByFolder(works, DBState.db.characterOrder, activeFolder), { query, tag: activeTag }).filter((work) => !siteOnly || work.siteBased),
        easyPrefs.homeSort,
    ))
    // 방주: the same order, turned upside down when the flip button is on.
    const shown = $derived(easyPrefs.homeFlip ? flipWorks(sorted, easyPrefs.homeSort) : sorted)
    const searching = $derived(query.trim().length > 0 || activeTag !== null || siteOnly)

    // Only the first cards are drawn; more are drawn as the end of the grid comes into view.
    let limit = $state(LIST_PAGE)
    const drawn = $derived(shown.slice(0, limit))
    const drawnKeys = $derived(rowKeys(drawn, (work) => work.chaId))
    $effect(() => {
        // A new search, tag, folder or order starts from the top again.
        void query; void activeTag; void activeFolder; void easyPrefs.homeSort; void easyPrefs.homeFlip; void siteOnly
        untrack(() => { limit = LIST_PAGE })
    })

    function selectFolder(value: string | null) {
        easyView.homeFolder = value
    }

    async function addFolder() {
        const name = await askName('새 폴더 이름')
        if (!name) return
        if (folderNameProblem(DBState.db, name) === 'taken') {
            alertNormal('같은 이름의 폴더가 이미 있어요.')
            return
        }
        const id = createFolder(DBState.db, name)
        if (!id) return
        easyView.homeFolder = id
        // Straight to choosing what goes in it.
        editingFolder = id
    }

    // 방주: 정렬 버튼. 쓰고 있는 정렬을 한 번 더 누르면 뒤집히고, 다른 정렬은 그 정렬의 보통 방향으로 시작한다(보관함 화면과 같다).
    function chooseSort(value: EasyWorkSort) {
        const next = pressSort({ sort: easyPrefs.homeSort, flipped: easyPrefs.homeFlip }, value)
        easyPrefs.homeSort = next.sort
        easyPrefs.homeFlip = next.flipped
        saveEasyPrefs()
    }
    const activeSort = $derived(HOME_SORTS.find((item) => item.value === easyPrefs.homeSort) ?? HOME_SORTS[0])

    // 방주: "보관함으로 옮기기"의 고르는 중인가, 무엇을 골랐나(아래의 archivePicked에서 쓴다).
    let picking = $state(false)
    let pickedIds = $state<string[]>([])
    let moving = $state(false)
    const pickedSet = $derived(new Set(pickedIds))

    // 방주: 위쪽의 네 버튼(폴더 · 태그 · 정렬 · 작품 관리). 누르면 그 항목들이 아래에 펼쳐지고, 한 번에 하나만 펼쳐진다.
    // 펼쳐 둔 것은 이 기기에 기억한다. 접혀 있어도 알 수 있게 버튼에 지금 값이 적힌다.
    type HomePanel = 'folder' | 'tag' | 'sort' | 'tools'
    const panelOpen = (name: HomePanel) => easyPrefs.homePanel === 'all' || easyPrefs.homePanel === name
    function togglePanel(name: HomePanel) {
        if (easyPrefs.homePanel === 'all') return
        easyPrefs.homePanel = easyPrefs.homePanel === name ? '' : name
        saveEasyPrefs()
    }
    const menus = $derived<{ key: HomePanel; label: string; value: string }[]>([
        { key: 'folder', label: '폴더', value: activeFolderInfo ? activeFolderInfo.name : activeFolder === NO_FOLDER ? '폴더 없음' : '' },
        { key: 'tag', label: '태그', value: activeTag ? `#${activeTag}` : '' },
        { key: 'sort', label: '정렬', value: `${activeSort.label} ${sortArrow(easyPrefs.homeSort, easyPrefs.homeFlip)}` },
        { key: 'tools', label: '작품 관리', value: picking ? '고르는 중' : siteOnly ? '걸러 보는 중' : '' },
    ])

    // 방주: 카드 크기. 넓은 화면에서 한 줄에 작게 10장 · 중간 5장 · 크게 3장(좁은 화면에서는 그보다 적게).
    const sizes: { value: 's' | 'm' | 'l'; label: string }[] = [
        { value: 's', label: '작게' },
        { value: 'm', label: '중간' },
        { value: 'l', label: '크게' },
    ]
    const gridClass = $derived(
        easyPrefs.homeCardSize === 's' ? 'grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10'
            : easyPrefs.homeCardSize === 'l' ? 'grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-3'
                : 'grid-cols-3 gap-x-3 gap-y-5 md:grid-cols-4 lg:grid-cols-5'
    )
    function setCardSize(value: 's' | 'm' | 'l') {
        easyPrefs.homeCardSize = value
        saveEasyPrefs()
    }

    // 방주: 쓰는 작품을 바로 보관함으로 옮기기. "고르는 중"에는 카드를 누르면 열리지 않고 골라진다.
    // 옮긴 뒤에는 앱을 한 번 다시 불러온다(켜져 있는 앱이 그 봇을 들고 있기 때문이다). 그래서 여러 개를 골라 한 번에 옮긴다.
    function startPicking() {
        picking = true
        pickedIds = []
    }
    function stopPicking() {
        picking = false
        pickedIds = []
    }
    function togglePicked(chaId: string) {
        pickedIds = pickedSet.has(chaId) ? pickedIds.filter((id) => id !== chaId) : [...pickedIds, chaId]
    }
    function pickAllShown() {
        pickedIds = [...new Set([...pickedIds, ...shown.map((work) => work.chaId)])]
    }
    async function archivePicked() {
        if (moving || !pickedIds.length) return
        // 방주(g58): 옮긴 뒤에 앱을 다시 불러오면 만들던 답이 끊긴다. RisuBard도 화면을 다시 불러오기 전에 같은 것을 본다(globalApi의 canReload).
        if (get(doingChat)) { alertNormal('다른 대화에서 답을 만드는 중입니다. 지금 옮기면 앱을 다시 불러오면서 그 답을 잃습니다.\n\n답이 끝난 뒤에 다시 눌러 주세요. 고른 작품은 그대로 있습니다.'); return }
        const count = pickedIds.length
        const sure = await alertConfirm(`고른 작품 ${count}개를 보관함으로 옮길까요?\n\n채팅과 그림도 같이 보관되고, 보관함 화면에서 다시 불러올 수 있어요. 옮긴 뒤에는 앱을 한 번 다시 불러옵니다.`)
        if (!sure) return
        moving = true
        const outcome = await moveWorksToArchive(pickedIds)
        if (outcome.moved > 0) {
            // 다시 불러온 뒤에 무엇을 했는지 알려 준다.
            try { sessionStorage.setItem(MOVED_NOTE_KEY, outcome.message) } catch { /* told by the list itself */ }
            location.reload()
            return
        }
        moving = false
        alertNormal(outcome.message)
    }
    onMount(() => {
        try {
            const note = sessionStorage.getItem(MOVED_NOTE_KEY)
            if (note) {
                sessionStorage.removeItem(MOVED_NOTE_KEY)
                toast.success(note)
            }
        } catch { /* nothing to tell */ }
    })

    function openWork(work: EasyWork) {
        if (picking) { togglePicked(work.chaId); return }
        onOpenWork(work.chaId)
    }
</script>

<div class="h-full w-full overflow-y-auto overscroll-contain" data-easy-home>
    <header class="easy-top sticky top-0 z-10 bg-bgcolor/95 backdrop-blur-sm" bind:clientHeight={headerHeight}>
        <div class="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
            <h1 class="text-lg font-bold tracking-tight">작품</h1>
            <button type="button" class="flex h-10 w-10 items-center justify-center rounded-full text-textcolor2 hover:bg-selected hover:text-textcolor" aria-label="기존 화면으로" title="기존 화면으로" data-easy-open-classic onclick={() => setEasyModeEnabled(false)}>
                <HouseIcon size={20} />
            </button>
            <span class="flex-1" style:order={topLeft ? 1 : undefined}></span>
            <!-- 방주: 윗줄 버튼 묶음. 설정에서 "왼쪽"을 고르면 제목 옆으로 온다. -->
            <div class="flex items-center gap-2" data-easy-top-actions={topLeft ? 'left' : 'right'}>
                <button type="button" class="flex h-10 items-center gap-1 rounded-full bg-primary px-3 text-sm font-semibold text-accenttext hover:opacity-90" data-easy-add-work onclick={onAddWork}>
                    <PlusIcon size={18} />
                    <span>작품 추가</span>
                </button>
                <button type="button" class="flex h-10 w-10 items-center justify-center rounded-full hover:bg-selected" aria-label="간편 모드 설정" data-easy-home-settings onclick={onOpenSettings}>
                    <SettingsIcon size={20} />
                </button>
            </div>
        </div>
        <div class="mx-auto max-w-6xl px-4 pb-3">
            <label class="flex h-11 items-center gap-2 rounded-full border border-darkborderc bg-darkbg px-4 focus-within:border-borderc">
                <SearchIcon size={18} class="shrink-0 text-textcolor2" />
                <input
                    class="min-w-0 flex-1 bg-transparent text-sm text-textcolor outline-hidden placeholder:text-textcolor2"
                    placeholder="작품 이름, 태그, 제작자, 아이디 검색"
                    bind:value={query}
                    type="search"
                    autocomplete="off"
                />
                {#if query}
                    <button type="button" class="text-textcolor2 hover:text-textcolor" aria-label="검색어 지우기" onclick={() => { query = '' }}>
                        <XIcon size={16} />
                    </button>
                {/if}
            </label>
        </div>
    </header>

    <!-- 방주: 네 버튼(폴더 · 태그 · 정렬 · 작품 관리)과 카드 크기. 버튼을 누르면 그 항목들이 아래에 펼쳐진다(한 번에 하나).
         On touch screens the bar stays under the header, and a row of chips is one line to swipe. -->
    <div class="easy-filters bg-bgcolor/95 backdrop-blur-sm" style:top="{headerHeight}px" data-easy-filters>
        <div class="mx-auto max-w-6xl px-4 pb-3">
            <div class="flex flex-wrap items-center gap-2" data-easy-menubar>
                {#each menus as menu (menu.key)}
                    <button type="button" class="easy-menu" class:is-open={panelOpen(menu.key)} aria-expanded={panelOpen(menu.key)} data-easy-menu={menu.key} onclick={() => togglePanel(menu.key)}>
                        <span>{menu.label}</span>
                        {#if menu.value}<span class="easy-menu-value" data-easy-menu-value>{menu.value}</span>{/if}
                        <ChevronDownIcon size={14} class="shrink-0 opacity-70" />
                    </button>
                {/each}
                <span class="flex-1"></span>
                <div class="easy-seg" role="group" aria-label="카드 크기" title="한 줄에 놓이는 카드 수: 넓은 화면에서 작게 10장 · 중간 5장 · 크게 3장" data-easy-card-sizes>
                    {#each sizes as item (item.value)}
                        <button type="button" aria-pressed={easyPrefs.homeCardSize === item.value} class:is-active={easyPrefs.homeCardSize === item.value} data-easy-size={item.value} onclick={() => setCardSize(item.value)}>{item.label}</button>
                    {/each}
                </div>
            </div>
            {#if panelOpen('folder')}
            <div class="easy-chip-row no-scrollbar -mx-4 mt-3 flex gap-2 px-4" role="group" aria-label="폴더" data-easy-folders>
                <!-- First, so it is always in reach however many folders follow. -->
                <button type="button" class="easy-chip easy-chip--add" data-easy-folder-add onclick={addFolder}>
                    <FolderPlusIcon size={14} class="-mt-0.5 mr-1 inline" />새 폴더
                </button>
                {#if folders.length}
                    <button type="button" class="easy-chip" class:is-active={activeFolder === null} data-easy-folder="*" onclick={() => selectFolder(null)}>모든 폴더</button>
                    {#each folders as item}
                        <button type="button" class="easy-chip" class:is-active={activeFolder === item.id} data-easy-folder={item.id} onclick={() => selectFolder(activeFolder === item.id ? null : item.id)}>
                            <FolderIcon size={14} class="-mt-0.5 mr-1 inline" />{item.name} <span class="opacity-70">{item.count}</span>
                        </button>
                    {/each}
                    {#if withoutFolder > 0}
                        <button type="button" class="easy-chip" class:is-active={activeFolder === NO_FOLDER} data-easy-folder="" onclick={() => selectFolder(activeFolder === NO_FOLDER ? null : NO_FOLDER)}>
                            폴더 없음 <span class="opacity-70">{withoutFolder}</span>
                        </button>
                    {/if}
                {/if}
            </div>
            {/if}
            {#if panelOpen('tag') && works.length}
                <div class="easy-chip-row no-scrollbar -mx-4 mt-3 flex gap-2 px-4" role="group" aria-label="태그" data-easy-tags>
                    <button type="button" class="easy-chip" class:is-active={activeTag === null} data-easy-tag-all onclick={() => { activeTag = null }}>전체</button>
                    {#each tags as item (item.tag)}
                        <button type="button" class="easy-chip" class:is-active={activeTag === item.tag} data-easy-tag={item.tag} onclick={() => { activeTag = activeTag === item.tag ? null : item.tag }}>
                            #{item.tag}
                        </button>
                    {/each}
                    {#if !tags.length}<span class="self-center text-xs text-textcolor2">아직 태그가 없어요. 작품 관리의 "태그 관리"에서 넣을 수 있어요.</span>{/if}
                </div>
            {/if}
            {#if panelOpen('sort')}
                <div class="easy-chip-row no-scrollbar -mx-4 mt-3 flex gap-2 px-4" role="group" aria-label="정렬" data-easy-sorts>
                    {#each HOME_SORTS as item (item.value)}
                        {@const on = easyPrefs.homeSort === item.value}
                        <button type="button" class="easy-chip" class:is-active={on} aria-pressed={on} data-easy-sort={item.value}
                            title={on ? `지금 ${sortEnd(item.value, easyPrefs.homeFlip)}. 한 번 더 누르면 순서를 뒤집어요` : '누르면 이 순서로 정렬해요'}
                            onclick={() => chooseSort(item.value)}>
                            {item.label}{on ? ` ${sortArrow(item.value, easyPrefs.homeFlip)}` : ''}
                        </button>
                    {/each}
                </div>
            {/if}
            {#if panelOpen('tools')}
                <div class="easy-chip-row no-scrollbar -mx-4 mt-3 flex gap-2 px-4" role="group" aria-label="작품 관리" data-easy-tools>
                    {#if works.length}
                        <button type="button" class="easy-chip easy-chip--add" data-easy-tag-manage onclick={() => { managingTags = true }}>
                            <TagsIcon size={14} class="-mt-0.5 mr-1 inline" />태그 관리
                        </button>
                        <button type="button" class="easy-chip easy-chip--add" data-easy-makers-manage onclick={() => { managingMakers = true }}>만든 사람</button>
                        <button type="button" class="easy-chip easy-chip--add" data-easy-status-hunt-open-sheet onclick={() => { huntingStatus = true }}>상태창 찾기</button>
                        <button type="button" class="easy-chip easy-chip--add" data-easy-var-count-open onclick={() => { countingVars = true }}>변수 쓰는 작품</button>
                        {#if siteCount}
                            <button type="button" class="easy-chip" class:is-active={siteOnly} aria-pressed={siteOnly} data-easy-site-only onclick={() => { siteOnly = !siteOnly }}>사이트 기반 {siteCount}</button>
                        {/if}
                    {/if}
                    {#if archiveAvailable}
                        {#if works.length}
                            <button type="button" class="easy-chip" class:is-active={picking} aria-pressed={picking} data-easy-archive-pick onclick={() => { if (picking) stopPicking(); else startPicking() }}>
                                <ArchiveIcon size={14} class="-mt-0.5 mr-1 inline" />보관함으로 옮기기
                            </button>
                        {/if}
                        <a class="easy-chip easy-chip--add" data-easy-home-archive href={ARCHIVE_PATH} target="_blank" rel="noopener">
                            보관함 열기<ExternalLinkIcon size={12} class="-mt-0.5 ml-1 inline" />
                        </a>
                    {/if}
                </div>
            {/if}
        </div>
    </div>

    <main class="mx-auto max-w-6xl px-4" class:pb-16={!picking} class:pb-40={picking}>
        {#if !searching && activeFolder === null && recent.length && !picking}
            <section class="mt-5" aria-labelledby="easy-recent-title">
                <h2 id="easy-recent-title" class="mb-3 text-base font-bold">이어서 대화하기</h2>
                <div class="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                    {#each recent as work, at (recentKeys[at])}
                        <button type="button" class="flex w-64 shrink-0 items-center gap-3 rounded-xl border border-darkborderc bg-darkbg p-2.5 text-start hover:border-borderc" onclick={() => onContinue(work.chaId)}>
                            <EasyImage src={work.image} alt="" fallback={work.name} className="h-14 w-14 shrink-0 rounded-lg object-cover text-xl" />
                            <span class="min-w-0 flex-1">
                                <span class="block truncate text-sm font-semibold">{work.name}</span>
                                <span class="block truncate text-xs text-textcolor2">{formatPreviewTime(work.lastInteraction)}{work.subtitle ? ` · ${work.subtitle}` : ''}</span>
                            </span>
                        </button>
                    {/each}
                </div>
            </section>
        {/if}

        <section class="mt-6" aria-labelledby="easy-all-title">
            <div class="mb-3 flex items-center gap-2">
                <h2 id="easy-all-title" class="min-w-0 flex-1 truncate text-base font-bold">
                    {searching ? '검색 결과' : activeFolderInfo ? activeFolderInfo.name : activeFolder === NO_FOLDER ? '폴더 없음' : '전체 작품'}
                    <span class="ml-1 text-sm font-normal text-textcolor2">{shown.length}</span>
                </h2>
                {#if activeFolderInfo}
                    <button type="button" class="flex h-8 shrink-0 items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 text-xs hover:border-borderc sm:px-3" aria-label="폴더 편집" title="폴더 편집" data-easy-folder-edit onclick={() => { editingFolder = activeFolderInfo.id }}>
                        <PencilIcon size={13} /><span class="hidden sm:inline">폴더 편집</span>
                    </button>
                {/if}
            </div>

            {#if shown.length}
                <div class="grid {gridClass}" data-easy-grid data-easy-grid-size={easyPrefs.homeCardSize}>
                    {#each drawn as work, at (drawnKeys[at])}
                        <EasyWorkCard {work} onOpen={openWork} size={easyPrefs.homeCardSize} {picking} picked={pickedSet.has(work.chaId)} />
                    {/each}
                </div>
                {#if drawn.length < shown.length}
                    {#key limit}
                        <div class="py-6 text-center text-xs text-textcolor2" data-easy-more use:onVisible={() => { limit = nextLimit(limit, shown.length) }}>
                            {shown.length}개 중 {drawn.length}개 표시
                        </div>
                    {/key}
                {/if}
            {:else if works.length && activeFolderInfo && !searching}
                <div class="flex flex-col items-center gap-3 py-16 text-center">
                    <p class="text-sm text-textcolor2">이 폴더에는 아직 작품이 없어요.</p>
                    <button type="button" class="flex h-10 items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-4 text-sm hover:border-borderc" onclick={() => { editingFolder = activeFolderInfo.id }}>
                        <PlusIcon size={16} />작품 넣기
                    </button>
                </div>
            {:else if works.length}
                <p class="py-16 text-center text-sm text-textcolor2">조건에 맞는 작품이 없어요.</p>
            {:else}
                <div class="flex flex-col items-center gap-3 py-20 text-center">
                    <p class="text-base font-semibold">아직 작품이 없어요</p>
                    <p class="text-sm text-textcolor2">RisuAI 캐릭터 카드(.charx, .png, .json)를 가져오거나 새로 만들어 보세요.</p>
                    <button type="button" class="mt-2 flex h-11 items-center gap-1 rounded-full bg-primary px-5 text-sm font-semibold text-accenttext" onclick={onAddWork}>
                        <PlusIcon size={18} />
                        작품 추가
                    </button>
                </div>
            {/if}
        </section>
    </main>
</div>

{#if picking}
    <div class="fixed inset-x-0 bottom-0 z-20 border-t border-darkborderc bg-bgcolor/95 backdrop-blur-sm" style:padding-bottom="env(safe-area-inset-bottom)" data-easy-archive-bar>
        <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3">
            <p class="min-w-0 flex-1 basis-full text-sm sm:basis-auto" data-easy-archive-count>
                {#if moving}
                    보관함으로 옮기는 중이에요… 끝나면 앱을 다시 불러옵니다.
                {:else if pickedIds.length}
                    <b>{pickedIds.length}개</b> 고름 — 보관함으로 옮길 작품을 눌러 고르세요.
                {:else}
                    보관함으로 옮길 작품을 눌러 고르세요.
                {/if}
            </p>
            <button type="button" class="easy-bar-button" disabled={moving} data-easy-archive-all onclick={pickAllShown}>보이는 {shown.length}개 모두</button>
            <button type="button" class="easy-bar-button" disabled={moving || !pickedIds.length} data-easy-archive-none onclick={() => { pickedIds = [] }}>풀기</button>
            <button type="button" class="easy-bar-button" disabled={moving} data-easy-archive-cancel onclick={stopPicking}>그만두기</button>
            <button type="button" class="easy-bar-button is-primary" disabled={moving || !pickedIds.length} data-easy-archive-go onclick={archivePicked}>
                <ArchiveIcon size={15} />보관함으로 옮기기
            </button>
        </div>
    </div>
{/if}

{#if editingFolder}
    <EasySheet title="폴더 편집" onClose={() => { editingFolder = null }}>
        <EasyFolderEditor folderId={editingFolder} onDeleted={() => { editingFolder = null; easyView.homeFolder = null }} />
    </EasySheet>
{:else if managingMakers}
    <EasySheet title="만든 사람" onClose={() => { managingMakers = false }}>
        <EasyMakers />
    </EasySheet>
{:else if countingVars}
    <EasySheet title="변수를 쓰는 작품 세기" onClose={() => { countingVars = false }}>
        <EasyVarCount />
    </EasySheet>
{:else if huntingStatus}
    <EasySheet title="상태창 찾기" onClose={() => { huntingStatus = false }}>
        <EasyStatusHunt {onOpenWork} {onContinue} />
    </EasySheet>
{:else if managingTags}
    <EasySheet title="태그 관리" onClose={() => { managingTags = false }}>
        <EasyTagManager />
    </EasySheet>
{/if}

<style>
    .easy-chip {
        flex-shrink: 0;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        padding: 0.35rem 0.85rem;
        font-size: 0.8125rem;
        color: var(--color-textcolor2);
        background: var(--color-darkbg);
        white-space: nowrap;
    }
    .easy-chip:hover {
        border-color: var(--color-borderc);
    }
    .easy-chip.is-active {
        background: var(--color-primary);
        border-color: var(--color-primary);
        color: var(--color-accenttext);
    }
    .easy-chip--add {
        border-style: dashed;
        background: transparent;
    }
    /* 방주: 네 버튼과 카드 크기 */
    .easy-menu {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        min-height: 2.25rem;
        padding: 0.3rem 0.8rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        font-size: 0.8125rem;
        background: var(--color-darkbg);
        white-space: nowrap;
        max-width: 100%;
    }
    .easy-menu:hover,
    .easy-menu.is-open {
        border-color: var(--color-borderc);
    }
    .easy-menu.is-open {
        background: var(--color-selected);
    }
    .easy-menu-value {
        max-width: 9rem;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--color-primary);
        font-weight: 600;
    }
    .easy-seg {
        display: inline-flex;
        padding: 0.125rem;
        border-radius: 999px;
        background: var(--color-darkbg);
        font-size: 0.75rem;
    }
    .easy-seg button {
        padding: 0.3rem 0.7rem;
        border-radius: 999px;
        color: var(--color-textcolor2);
        white-space: nowrap;
    }
    .easy-seg button.is-active {
        background: var(--color-selected);
        color: var(--color-textcolor);
    }
    .easy-bar-button {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        min-height: 2.5rem;
        padding: 0.4rem 0.9rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        font-size: 0.8125rem;
        background: var(--color-darkbg);
        white-space: nowrap;
    }
    .easy-bar-button.is-primary {
        border-color: var(--color-primary);
        background: var(--color-primary);
        color: var(--color-accenttext);
        font-weight: 600;
    }
    .easy-bar-button:disabled {
        opacity: 0.45;
    }
    /* Chips wrap by default, so every folder and tag can be reached with any kind of pointer,
       and they scroll away with the page: only the title and the search box stay on top. */
    .easy-top {
        border-bottom: 1px solid var(--color-darkborderc);
    }
    .easy-filters {
        padding-top: 0.75rem;
    }
    .easy-chip-row {
        flex-wrap: wrap;
    }
    /* A finger can swipe a row sideways. There each row is a single line, and the rows stay
       under the header while the page scrolls. */
    @media (hover: none) and (pointer: coarse) {
        .easy-top {
            border-bottom: 0;
        }
        .easy-filters {
            position: sticky;
            z-index: 9;
            padding-top: 0;
            border-bottom: 1px solid var(--color-darkborderc);
        }
        .easy-chip-row {
            flex-wrap: nowrap;
            overflow-x: auto;
        }
    }
    .no-scrollbar {
        scrollbar-width: none;
    }
    .no-scrollbar::-webkit-scrollbar {
        display: none;
    }
</style>
