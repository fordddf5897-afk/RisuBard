<script lang="ts">
    // 방주: 화면 가장자리의 손잡이와, 그것이 여는 모듈·플러그인 창. 간편 모드의 홈·작품 화면·대화 화면 어디에나 있다.
    //   손잡이를 누르면 옆 창이 밀려 나온다. 손잡이는 위아래로 끌어 옮길 수 있고 자리를 기억한다.
    //   좌우는 설정의 "윗줄 버튼 자리"를 따른다(오른쪽 위에 표시를 띄우는 플러그인을 피하는 쪽).
    import { PuzzleIcon } from '@lucide/svelte'
    import { onDestroy } from 'svelte'
    import { addonsDockWidth, clampHandleY, easyAddons, easyPrefs, easyView, saveEasyPrefs } from 'src/ts/easyMode/state.svelte'
    import EasySidePanel from './EasySidePanel.svelte'
    import EasyAddons from './EasyAddons.svelte'
    import EasyModuleEdit from './EasyModuleEdit.svelte'

    const left = $derived(easyPrefs.topButtons === 'left')
    // On the home no bot is chosen; on a work's page and in its chat the panel is about that bot.
    const chaId = $derived(easyView.page === 'home' ? '' : easyView.chaId)

    // 창에 자리가 있으면 창 옆에 선다(뒤의 화면을 가리지 않고, 뒤의 화면도 그대로 쓴다). 좁은 창(폰)에서는 화면 위에 덮인다.
    let windowWidth = $state(typeof window === 'undefined' ? 0 : window.innerWidth)
    const docked = $derived(addonsDockWidth(windowWidth))
    $effect(() => { easyAddons.dockWidth = easyAddons.open ? docked : 0 })
    onDestroy(() => { easyAddons.dockWidth = 0 })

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
        easyAddons.open = true
    }
</script>

<svelte:window bind:innerWidth={windowWidth} />

{#if !easyAddons.open}
    <button
        type="button"
        class="easy-handle"
        class:is-left={left}
        style:top="{(y * 100).toFixed(2)}%"
        aria-label="모듈 · 플러그인 열기"
        title="모듈 · 플러그인 (위아래로 끌어 옮길 수 있어요)"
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
    <EasySidePanel label="모듈 · 플러그인" wide {docked} onClose={() => { easyAddons.open = false }}>
        {#key chaId}
            <EasyAddons bind:tab={easyAddons.tab} {chaId} inChat={easyView.page === 'chat'} onClose={() => { easyAddons.open = false }} />
        {/key}
    </EasySidePanel>
{/if}

<EasyModuleEdit />

<style>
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
