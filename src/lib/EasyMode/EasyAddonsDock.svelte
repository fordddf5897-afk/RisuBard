<script lang="ts">
    // 방주: 화면 가장자리의 손잡이와, 그것이 여는 옆 창(대화 · 작품 · 모듈 · 플러그인). 간편 모드의 홈·작품 화면·대화 화면 어디에나 있다.
    //   "대화" 탭(g41)은 대화 화면에만 있다: RisuBard의 사이드바에 있는 것 그대로다(대화 목록, 모델, 페르소나, 프롬프트, 토글).
    //   "작품" 탭(g42)도 대화 화면에만 있다: 원래 사이드바의 윗줄 아이콘들이 여는 것(갤러리, 배경음악, 독자 게시판, 작품 설정).
    //   손잡이를 누르면 옆 창이 밀려 나온다. 손잡이는 위아래로 끌어 옮길 수 있고 자리를 기억한다.
    //   좌우는 설정의 "윗줄 버튼 자리"를 따른다(오른쪽 위에 표시를 띄우는 플러그인을 피하는 쪽).
    //
    //   여는 순서(g41): 전에는 누르는 순간 한꺼번에 했다 — 창 만들기, 줄 60개 만들기, 대화 화면 다시 놓기(폭이 줄어서). 그동안 화면이
    //   멈춰서(느린 기기에서 0.3초) 버벅였다. 이제 그림 한 장에 한 가지씩 한다: 창의 틀 → 대화 화면의 폭 → 창 안의 내용.
    //   틀은 바로 보이고, 밀려 나오는 움직임은 내용이 만들어지는 동안에도 끊기지 않는다(그래픽 쪽에서 돈다).
    import { PuzzleIcon, XIcon } from '@lucide/svelte'
    import { flushSync, onDestroy, untrack } from 'svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import type { character } from 'src/ts/storage/database.svelte'
    import { isKeptShell } from 'src/ts/easyMode/addons'
    import {
        addonsDockWidth, chooseSideTab, clampHandleY, closeSide, easyAddons, easyModuleEdit, easyPluginEdit, easyPrefs, easyView, isChatTab, openSide, saveEasyPrefs, sideShown, sideTabNow, type SideTab,
    } from 'src/ts/easyMode/state.svelte'
    import { hasStatus } from 'src/ts/easyMode/statusWatch.svelte'
    import SideChatList from '../SideBars/SideChatList.svelte'
    import EasySidePanel from './EasySidePanel.svelte'
    import EasyAddons from './EasyAddons.svelte'
    import EasySideWork from './EasySideWork.svelte'
    import EasySideAssets from './EasySideAssets.svelte'
    import EasySideStatus from './EasySideStatus.svelte'
    import EasyModuleEdit from './EasyModuleEdit.svelte'
    import EasyPluginEdit from './EasyPluginEdit.svelte'
    import EasyPluginPermissions from './EasyPluginPermissions.svelte'

    interface Props {
        /** The big "작품 설정" window is open. */
        editing?: boolean
    }
    let { editing = false }: Props = $props()

    const left = $derived(easyPrefs.topButtons === 'left')
    // On the home no bot is chosen; on a work's page and in its chat the panel is about that bot.
    const chaId = $derived(easyView.page === 'home' ? '' : easyView.chaId)

    // 창에 자리가 있으면 창 옆에 선다(뒤의 화면을 가리지 않고, 뒤의 화면도 그대로 쓴다). 좁은 창(폰)에서는 화면 위에 덮인다.
    let windowWidth = $state(typeof window === 'undefined' ? 0 : window.innerWidth)
    // 경계를 끌어 정한 폭이 있으면 그 폭으로(g42, 이 브라우저에 기억한다).
    let dragged = $state(0)
    const docked = $derived(addonsDockWidth(windowWidth, dragged || easyPrefs.sideWidth))
    const inChat = $derived(easyView.page === 'chat')
    const shown = $derived(sideShown())
    // (g50) the "상태" tab is there only for a chat with a status window. Left on it, the panel shows "대화" in a chat that has none, and it again in the next that has.
    const status = $derived(inChat && hasStatus())
    const tab = $derived(sideTabNow() === 'status' && !status ? 'chat' : sideTabNow())
    // the bot whose chat is open (the same one the chat page shows)
    const chara = $derived(inChat && $selectedCharID >= 0 ? DBState.db.characters[$selectedCharID] as character | undefined : undefined)

    /** 0: the frame, 1: the screen has given up its width, 2: the inside. One a frame, each after the one before was drawn. */
    let stage = $state(0)
    /** The rows of the list are all there (the tests wait for this mark). */
    let filled = $state(false)
    $effect(() => {
        if (!shown) return
        let on = true
        let timer = 0
        let frame = 0
        const afterDrawn = (next: () => void) => { frame = requestAnimationFrame(() => { timer = window.setTimeout(() => { if (on) next() }, 0) }) }
        afterDrawn(() => { stage = 1; afterDrawn(() => { stage = 2 }) })
        return () => {
            on = false
            cancelAnimationFrame(frame)
            window.clearTimeout(timer)
            stage = 0
            filled = false
        }
    })
    // 끄는 동안(g42): 창은 손을 바로 따라가고, 대화 화면은 제 폭을 따로 받는다(given). 긴 대화는 폭이 바뀔 때마다 전부 다시
    // 놓여야 해서, 그것이 오래 걸리는 대화면 손이 잠깐 멈추거나 놓았을 때만 맞춘다. 가벼운 대화면 같이 움직인다.
    let given = $state(0)
    $effect(() => { easyAddons.dockWidth = shown && stage > 0 ? given || docked : 0 })
    let slow = false
    let pause = 0
    let turnFrame = 0
    function give() {
        if (!dragged) return
        const at = performance.now()
        given = dragged
        flushSync()
        document.querySelector('[data-easy-shell]')?.getBoundingClientRect()
        slow = performance.now() - at > 20
    }
    function follow() {
        window.clearTimeout(pause)
        if (slow) { pause = window.setTimeout(give, 140); return }
        turnFrame ||= requestAnimationFrame(() => { turnFrame = 0; give() })
    }
    function stopDragging() {
        window.clearTimeout(pause)
        cancelAnimationFrame(turnFrame)
        turnFrame = 0
        slow = false
        dragged = 0
        given = 0
    }
    onDestroy(() => { window.clearTimeout(pause); cancelAnimationFrame(turnFrame) })
    const resize = {
        start: () => {
            const from = docked
            return (dx: number) => {
                dragged = addonsDockWidth(windowWidth, Math.max(1, from + (left ? dx : -dx)))
                given ||= from
                follow()
            }
        },
        end: () => {
            if (dragged) { easyPrefs.sideWidth = dragged; saveEasyPrefs() }
            stopDragging()
        },
        cancel: stopDragging,
        reset: () => { stopDragging(); easyPrefs.sideWidth = 0; saveEasyPrefs() },
    }
    onDestroy(() => { easyAddons.dockWidth = 0 })
    // what was open inside the panel is shut with it
    $effect(() => { if (!shown) untrack(() => { if (!easyModuleEdit.wide) easyModuleEdit.id = ''; easyPluginEdit.name = ''; easyPluginEdit.many = [] }) })
    // (g42) 독자 게시판은 앱이 화면 오른쪽 끝에 세운다. 옆 창이 오른쪽에 서 있으면 그만큼 비켜 선다(이 파일 아래쪽의 꾸밈 규칙이 읽는다. 안 그러면 창 뒤에 가려진다).
    $effect(() => {
        const root = document.documentElement
        root.style.setProperty('--easy-dock-right', `${left ? 0 : easyAddons.dockWidth}px`)
        return () => { root.style.removeProperty('--easy-dock-right') }
    })
    // On a phone the panel lies over the screen: left open on the chat's tab, it would cover the next chat by itself.
    $effect(() => { if (!inChat && !docked) untrack(() => { if (easyAddons.open && isChatTab(easyAddons.tab)) easyAddons.open = false }) })

    const moduleCount = $derived((DBState.db.modules ?? []).filter((module) => !isKeptShell(module)).length)
    const pluginCount = $derived((DBState.db.plugins ?? []).length)
    function choose(next: SideTab) {
        filled = isChatTab(next)
        chooseSideTab(next)
    }

    let drag: { id: number; startY: number; from: number; moved: boolean } | null = null
    let liveY = $state<number | null>(null)
    let skipClick = false
    const y = $derived(liveY ?? easyPrefs.handleY)

    function down(event: PointerEvent) {
        if (event.pointerType === 'mouse' && event.button !== 0) return
        drag = { id: event.pointerId, startY: event.clientY, from: y, moved: false }
        try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId) } catch { /* the drag still works while the pointer stays on the handle */ }
    }
    function move(event: PointerEvent) {
        if (!drag || event.pointerId !== drag.id) return
        const by = event.clientY - drag.startY
        if (!drag.moved && Math.abs(by) < 6) return
        drag.moved = true
        liveY = clampHandleY(drag.from + by / Math.max(1, window.innerHeight))
    }
    function up(event: PointerEvent) {
        if (!drag || event.pointerId !== drag.id) return
        const moved = drag.moved
        drag = null
        if (event.type === 'pointercancel') { liveY = null; return }
        if (moved && liveY !== null) {
            easyPrefs.handleY = liveY
            saveEasyPrefs()
            // the click that follows a drag must not open the panel
            skipClick = true
            setTimeout(() => { skipClick = false }, 0)
        }
        liveY = null
    }
    function press() {
        if (skipClick) { skipClick = false; return }
        openSide()
    }
</script>

<svelte:window bind:innerWidth={windowWidth} />

{#if !shown}
    <button
        type="button"
        class="easy-handle"
        class:is-left={left}
        style:top="{(y * 100).toFixed(2)}%"
        aria-label={inChat ? '대화 설정 · 작품 · 모듈 · 플러그인 열기' : '모듈 · 플러그인 열기'}
        title="{inChat ? '대화 설정 · 작품 · 모듈 · 플러그인' : '모듈 · 플러그인'} (위아래로 끌어 옮길 수 있어요)"
        data-easy-addons-handle={left ? 'left' : 'right'}
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
        onclick={press}
    >
        <PuzzleIcon size={15} />
    </button>
{:else}
    <EasySidePanel label={inChat ? '대화 · 작품 · 이미지 · 모듈 · 플러그인' : '모듈 · 플러그인'} wide {docked} {resize} stays={isChatTab(tab)} onClose={closeSide}>
        <div class="easy-side-head flex h-14 shrink-0 items-center gap-1 border-b border-darkborderc px-2" data-easy-addons={filled ? tab : undefined} data-easy-side-head>
            <div class="easy-side-tabs" class:is-six={status} role="tablist" aria-label="옆 창">
                {#if inChat}
                    <button type="button" role="tab" aria-selected={tab === 'chat'} class:is-active={tab === 'chat'} data-easy-addons-tab="chat" onclick={() => choose('chat')}>대화</button>
                    {#if status}<button type="button" role="tab" aria-selected={tab === 'status'} class:is-active={tab === 'status'} data-easy-addons-tab="status" onclick={() => choose('status')}>상태</button>{/if}
                    <button type="button" role="tab" aria-selected={tab === 'work'} class:is-active={tab === 'work'} data-easy-addons-tab="work" onclick={() => choose('work')}>작품</button>
                    <button type="button" role="tab" aria-selected={tab === 'images'} class:is-active={tab === 'images'} data-easy-addons-tab="images" onclick={() => choose('images')}>이미지</button>
                {/if}
                <button type="button" role="tab" aria-selected={tab === 'modules'} class:is-active={tab === 'modules'} data-easy-addons-tab="modules" onclick={() => choose('modules')}>모듈 <span class="easy-tab-count">{moduleCount}</span></button>
                <button type="button" role="tab" aria-selected={tab === 'plugins'} class:is-active={tab === 'plugins'} data-easy-addons-tab="plugins" onclick={() => choose('plugins')}>플러그인 <span class="easy-tab-count">{pluginCount}</span></button>
            </div>
            <button type="button" class="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-selected" aria-label="닫기" data-easy-addons-close onclick={closeSide}>
                <XIcon size={18} />
            </button>
        </div>
        {#if stage === 2}
            {#if tab === 'chat'}
                {#if chara}
                    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3" style:padding-bottom="calc(0.75rem + env(safe-area-inset-bottom))" data-easy-side-chat {@attach () => { untrack(() => { filled = true }) }}>
                        <SideChatList bind:chara={DBState.db.characters[$selectedCharID] as character} />
                    </div>
                {/if}
            {:else if tab === 'status'}
                {#if chara}
                    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain" style:padding-bottom="env(safe-area-inset-bottom)" data-easy-side-status-tab {@attach () => { untrack(() => { filled = true }) }}>
                        {#key chara.chaId}
                            <EasySideStatus chaId={chara.chaId} />
                        {/key}
                    </div>
                {/if}
            {:else if tab === 'work'}
                {#if chara}
                    <div class="flex min-h-0 flex-1 flex-col" style:padding-bottom="env(safe-area-inset-bottom)" data-easy-side-work {@attach () => { untrack(() => { filled = true }) }}>
                        {#key chara.chaId}
                            <EasySideWork elsewhere={editing} onOpened={() => { if (!docked) closeSide() }} />
                        {/key}
                    </div>
                {/if}
            {:else if tab === 'images'}
                {#if chara}
                    <div class="flex min-h-0 flex-1 flex-col" style:padding-bottom="env(safe-area-inset-bottom)" data-easy-side-images {@attach () => { untrack(() => { filled = true }) }}>
                        {#key chara.chaId}
                            <EasySideAssets bot={chara} onEdit={() => { easyAddons.work = 1; choose('work') }} />
                        {/key}
                    </div>
                {/if}
            {:else}
                {#key chaId}
                    <EasyAddons {tab} turn={easyAddons.turn} {chaId} {inChat} onClose={closeSide} onFilled={() => { filled = true }} />
                {/key}
            {/if}
            <!-- (g47) 목록 위에 한 겹으로 열린다. 목록은 그 아래에 그대로 있어서, 돌아오면 보던 자리다. -->
            <EasyModuleEdit inPanel />
            <EasyPluginEdit />
            <EasyPluginPermissions />
        {/if}
    </EasySidePanel>
{/if}

<EasyModuleEdit />

<style>
    :global([data-easy-shell] ~ [data-reader-board]) {
        margin-right: var(--easy-dock-right, 0px);
    }
    .easy-side-tabs {
        display: flex;
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
        padding: 0.125rem;
        border-radius: 999px;
        background: var(--color-darkbg);
        font-size: 0.8125rem;
    }
    .easy-side-tabs button {
        flex-shrink: 0;
        padding: 0.35rem 0.55rem;
        border-radius: 999px;
        color: var(--color-textcolor2);
        white-space: nowrap;
    }
    /* 탭이 다섯이다. 창이 좁으면 개수를 빼서 다 보이게 한다. */
    .easy-side-head {
        container-type: inline-size;
    }
    @container (max-width: 23.5rem) {
        .easy-side-tabs button {
            padding: 0.35rem 0.45rem;
        }
        .easy-tab-count {
            display: none;
        }
    }
    /* 상태 탭이 있으면 여섯이다. */
    @container (max-width: 29rem) {
        .easy-side-tabs.is-six button {
            padding: 0.35rem 0.42rem;
        }
        .easy-side-tabs.is-six .easy-tab-count {
            display: none;
        }
    }
    .easy-side-tabs button.is-active {
        background: var(--color-selected);
        color: var(--color-textcolor);
        font-weight: 600;
    }
    .easy-handle {
        position: fixed;
        right: env(safe-area-inset-right, 0px);
        z-index: 30;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 1.5rem;
        height: 4.25rem;
        transform: translateY(-50%);
        border: 1px solid var(--color-darkborderc);
        border-right: 0;
        border-radius: var(--risu-radius-xl) 0 0 var(--risu-radius-xl);
        background: color-mix(in srgb, var(--color-darkbg) 88%, transparent);
        color: var(--color-textcolor2);
        box-shadow: var(--risu-shadow-raised, 0 2px 10px color-mix(in srgb, var(--color-bgcolor) 60%, transparent));
        touch-action: none;
        cursor: pointer;
    }
    .easy-handle.is-left {
        right: auto;
        left: env(safe-area-inset-left, 0px);
        border-right: 1px solid var(--color-darkborderc);
        border-left: 0;
        border-radius: 0 var(--risu-radius-xl) var(--risu-radius-xl) 0;
    }
    .easy-handle:hover {
        width: 1.75rem;
        color: var(--color-textcolor);
        border-color: var(--color-borderc);
    }
</style>
