<script lang="ts">
    // 방주: 화면 가장자리의 손잡이와, 그것이 여는 옆 창(대화 · 모듈 · 플러그인). 간편 모드의 홈·작품 화면·대화 화면 어디에나 있다.
    //   "대화" 탭(g41)은 대화 화면에만 있다: RisuBard의 사이드바에 있는 것 그대로다(대화 목록, 모델, 페르소나, 프롬프트, 토글).
    //   손잡이를 누르면 옆 창이 밀려 나온다. 손잡이는 위아래로 끌어 옮길 수 있고 자리를 기억한다.
    //   좌우는 설정의 "윗줄 버튼 자리"를 따른다(오른쪽 위에 표시를 띄우는 플러그인을 피하는 쪽).
    //
    //   여는 순서(g41): 전에는 누르는 순간 한꺼번에 했다 — 창 만들기, 줄 60개 만들기, 대화 화면 다시 놓기(폭이 줄어서). 그동안 화면이
    //   멈춰서(느린 기기에서 0.3초) 버벅였다. 이제 그림 한 장에 한 가지씩 한다: 창의 틀 → 대화 화면의 폭 → 창 안의 내용.
    //   틀은 바로 보이고, 밀려 나오는 움직임은 내용이 만들어지는 동안에도 끊기지 않는다(그래픽 쪽에서 돈다).
    import { PuzzleIcon, XIcon } from '@lucide/svelte'
    import { onDestroy, untrack } from 'svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import type { character } from 'src/ts/storage/database.svelte'
    import { isKeptShell } from 'src/ts/easyMode/addons'
    import {
        addonsDockWidth, chooseSideTab, clampHandleY, closeSide, easyAddons, easyPrefs, easyView, openSide, saveEasyPrefs, sideShown, sideTabNow, type SideTab,
    } from 'src/ts/easyMode/state.svelte'
    import SideChatList from '../SideBars/SideChatList.svelte'
    import EasySidePanel from './EasySidePanel.svelte'
    import EasyAddons from './EasyAddons.svelte'
    import EasyModuleEdit from './EasyModuleEdit.svelte'

    const left = $derived(easyPrefs.topButtons === 'left')
    // On the home no bot is chosen; on a work's page and in its chat the panel is about that bot.
    const chaId = $derived(easyView.page === 'home' ? '' : easyView.chaId)

    // 창에 자리가 있으면 창 옆에 선다(뒤의 화면을 가리지 않고, 뒤의 화면도 그대로 쓴다). 좁은 창(폰)에서는 화면 위에 덮인다.
    let windowWidth = $state(typeof window === 'undefined' ? 0 : window.innerWidth)
    const docked = $derived(addonsDockWidth(windowWidth))
    const inChat = $derived(easyView.page === 'chat')
    const shown = $derived(sideShown())
    const tab = $derived(sideTabNow())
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
    $effect(() => { easyAddons.dockWidth = shown && stage > 0 ? docked : 0 })
    onDestroy(() => { easyAddons.dockWidth = 0 })
    // On a phone the panel lies over the screen: left open on the chat's tab, it would cover the next chat by itself.
    $effect(() => { if (!inChat && !docked) untrack(() => { if (easyAddons.open && easyAddons.tab === 'chat') easyAddons.open = false }) })

    const moduleCount = $derived((DBState.db.modules ?? []).filter((module) => !isKeptShell(module)).length)
    const pluginCount = $derived((DBState.db.plugins ?? []).length)
    function choose(next: SideTab) {
        filled = next === 'chat'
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
        aria-label={inChat ? '대화 설정 · 모듈 · 플러그인 열기' : '모듈 · 플러그인 열기'}
        title="{inChat ? '대화 설정 · 모듈 · 플러그인' : '모듈 · 플러그인'} (위아래로 끌어 옮길 수 있어요)"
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
    <EasySidePanel label={inChat ? '대화 · 모듈 · 플러그인' : '모듈 · 플러그인'} wide {docked} stays={tab === 'chat'} onClose={closeSide}>
        <div class="flex h-14 shrink-0 items-center gap-1 border-b border-darkborderc px-2" data-easy-addons={filled ? tab : undefined} data-easy-side-head>
            <div class="easy-side-tabs" role="tablist" aria-label="옆 창">
                {#if inChat}
                    <button type="button" role="tab" aria-selected={tab === 'chat'} class:is-active={tab === 'chat'} data-easy-addons-tab="chat" onclick={() => choose('chat')}>대화</button>
                {/if}
                <button type="button" role="tab" aria-selected={tab === 'modules'} class:is-active={tab === 'modules'} data-easy-addons-tab="modules" onclick={() => choose('modules')}>모듈 {moduleCount}</button>
                <button type="button" role="tab" aria-selected={tab === 'plugins'} class:is-active={tab === 'plugins'} data-easy-addons-tab="plugins" onclick={() => choose('plugins')}>플러그인 {pluginCount}</button>
            </div>
            <span class="flex-1"></span>
            <button type="button" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-selected" aria-label="닫기" data-easy-addons-close onclick={closeSide}>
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
            {:else}
                {#key chaId}
                    <EasyAddons {tab} turn={easyAddons.turn} {chaId} {inChat} onClose={closeSide} onFilled={() => { filled = true }} />
                {/key}
            {/if}
        {/if}
    </EasySidePanel>
{/if}

<EasyModuleEdit />

<style>
    .easy-side-tabs {
        display: inline-flex;
        padding: 0.125rem;
        border-radius: 999px;
        background: var(--color-darkbg);
        font-size: 0.8125rem;
    }
    .easy-side-tabs button {
        padding: 0.35rem 0.8rem;
        border-radius: 999px;
        color: var(--color-textcolor2);
        white-space: nowrap;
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
