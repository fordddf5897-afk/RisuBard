<script lang="ts">
    // 방주: 옆에서 나오는 창의 틀. 윗줄 버튼이 있는 쪽에서 나온다(간편 모드 설정의 "윗줄 버튼 자리").
    import { modalInFront } from 'src/ts/easyMode/inFront'
    import type { Snippet } from 'svelte'
    import { resizeHandle } from 'src/ts/gui/resizeHandle'
    import { easyPrefs } from 'src/ts/easyMode/state.svelte'

    interface Props {
        label: string
        /** Lists with switches need more room than a plain menu. */
        wide?: boolean
        /**
         * Pixels: the panel stands beside the screen in this width, and covers nothing (no dimmed backdrop; the screen
         * behind stays in use). 0 or left out: the panel lies over the screen, and pressing outside it closes it.
         */
        docked?: number
        /** 방주(g41): Esc leaves the panel as it is (a panel that is meant to stay beside the chat). */
        stays?: boolean
        /** 방주(g42): the edge between the panel and the screen can be dragged (docked only). */
        resize?: Parameters<typeof resizeHandle>[1]
        onClose: () => void
        children: Snippet
    }

    let { label, wide = false, docked = 0, stays = false, resize, onClose, children }: Props = $props()
    const left = $derived(easyPrefs.topButtons === 'left')

    // A popup or a question in front of the panel takes Esc (it closes itself); the panel stays.
    // Whether one was in front is noted at the very start of the key press: by the time the press reaches the handler
    // below, the popup has already shut itself and is gone from the page.
    let inFrontAtKey = false
    $effect(() => {
        const note = (event: KeyboardEvent) => {
            // (in front of this panel: one of the app's dialogs or the picture viewer, or the module window this panel opened)
            if (event.key === 'Escape') inFrontAtKey = modalInFront() || Boolean(document.querySelector('[data-easy-module-edit-window]'))
        }
        window.addEventListener('keydown', note, true)
        return () => window.removeEventListener('keydown', note, true)
    })
    // (g47) 폰에서는 옆 창이 화면 위에 덮인다. RisuBard의 로어북 편집기는 대화 칸에 붙어서 뜨므로([data-lorebook-dock]) 그 뒤에 가려진다:
    // 편집기가 떠 있는 동안 이 창을 숨긴다(없애지 않는다: 편집기를 연 쪽이 이 안에 살아 있어야 한다). EasySheet가 하는 것과 같다.
    let over: HTMLElement | null = $state(null)
    let behindEditor = $state(false)
    $effect(() => {
        const node = over
        if (!node) { behindEditor = false; return }
        const look = () => { const editor = document.querySelector('[data-lorebook-dock]'); behindEditor = Boolean(editor && !node.contains(editor)) }
        const watcher = new MutationObserver(look)
        watcher.observe(document.body, { childList: true, subtree: true })
        look()
        return () => watcher.disconnect()
    })
    function onKeydown(event: KeyboardEvent) {
        if (event.key === 'Escape' && !inFrontAtKey && !behindEditor && !(stays && docked > 0)) onClose()
    }
</script>

<svelte:window onkeydown={onKeydown} />

{#if docked > 0}
    <!-- (under the floating music player, z-35: the panel covers nothing, and the player must not vanish behind it) -->
    <div class="fixed inset-y-0 z-[34] flex" class:right-0={!left} class:left-0={left} style:width="{docked}px" data-easy-side={left ? 'left' : 'right'} data-easy-side-docked>
        <nav
            class="easy-side-nav relative flex h-full w-full flex-col overflow-hidden border-darkborderc bg-bgcolor text-textcolor"
            class:from-left={left}
            class:border-l={!left}
            class:border-r={left}
            aria-label={label}
        >
            {@render children()}
            {#if resize}
                <button type="button" class="easy-side-edge" class:at-right={left} aria-label="옆 창 크기 조절 · {docked}픽셀"
                    title="끌어서 크기를 바꿔요. 두 번 누르면 원래 크기로 돌아가요." data-easy-side-edge use:resizeHandle={resize}></button>
            {/if}
        </nav>
    </div>
{:else}
    <div class="fixed inset-0 z-40 flex bg-overlay/60" class:hidden={behindEditor} bind:this={over} class:justify-end={!left} class:justify-start={left} role="presentation" data-easy-side={left ? 'left' : 'right'}>
        <button type="button" class="absolute inset-0 cursor-default" aria-label="닫기" onclick={onClose}></button>
        <nav
            class="easy-side-nav relative flex h-full flex-col overflow-hidden border-darkborderc bg-bgcolor text-textcolor shadow-xl"
            class:from-left={left}
            class:border-l={!left}
            class:border-r={left}
            style:width={wide ? 'min(27rem, 94vw)' : 'min(20rem, 88vw)'}
            aria-label={label}
        >
            {@render children()}
        </nav>
    </div>
{/if}

<style>
    /* 옆 창과 대화 사이의 경계. 창 안쪽에 있어서 대화의 스크롤 막대를 가리지 않는다. */
    .easy-side-edge {
        position: absolute;
        z-index: 5;
        top: 0;
        bottom: 0;
        left: 0;
        width: 0.5rem;
        padding: 0;
        cursor: col-resize;
        touch-action: none;
    }
    .easy-side-edge.at-right {
        left: auto;
        right: 0;
    }
    .easy-side-edge::after {
        content: '';
        position: absolute;
        top: calc(50% - 1.5rem);
        left: 2px;
        width: 3px;
        height: 3rem;
        border-radius: 999px;
        background: var(--color-darkborderc);
        transition: background-color 0.15s;
    }
    .easy-side-edge.at-right::after {
        left: auto;
        right: 2px;
    }
    .easy-side-edge:hover,
    .easy-side-edge:focus-visible,
    .easy-side-edge:global([data-resizing]) {
        outline: none;
        background: color-mix(in srgb, var(--color-borderc) 18%, transparent);
    }
    .easy-side-edge:hover::after,
    .easy-side-edge:focus-visible::after,
    .easy-side-edge:global([data-resizing])::after {
        background: var(--color-borderc);
    }
    /* 옆에서 밀려 나온다. 움직임을 줄이도록 해 둔 기기에서는 바로 나타난다. */
    .easy-side-nav {
        animation: easy-side-in 0.18s ease-out;
    }
    .easy-side-nav.from-left {
        animation-name: easy-side-in-left;
    }
    @keyframes easy-side-in {
        from { transform: translateX(100%); }
        to { transform: translateX(0); }
    }
    @keyframes easy-side-in-left {
        from { transform: translateX(-100%); }
        to { transform: translateX(0); }
    }
    @media (prefers-reduced-motion: reduce) {
        .easy-side-nav { animation: none; }
    }
</style>
