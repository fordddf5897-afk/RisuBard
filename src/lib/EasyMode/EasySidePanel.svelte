<script lang="ts">
    // 방주: 옆에서 나오는 창의 틀. 윗줄 버튼이 있는 쪽에서 나온다(간편 모드 설정의 "윗줄 버튼 자리").
    import { modalInFront } from 'src/ts/easyMode/inFront'
    import type { Snippet } from 'svelte'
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
        onClose: () => void
        children: Snippet
    }

    let { label, wide = false, docked = 0, stays = false, onClose, children }: Props = $props()
    const left = $derived(easyPrefs.topButtons === 'left')

    // A popup or a question in front of the panel takes Esc (it closes itself); the panel stays.
    // Whether one was in front is noted at the very start of the key press: by the time the press reaches the handler
    // below, the popup has already shut itself and is gone from the page.
    let inFrontAtKey = false
    $effect(() => {
        const note = (event: KeyboardEvent) => {
            // (in front of this panel: one of the app's dialogs or the picture viewer, or the module window this panel opened)
            if (event.key === 'Escape') inFrontAtKey = modalInFront() || Boolean(document.querySelector('[data-easy-module-edit]'))
        }
        window.addEventListener('keydown', note, true)
        return () => window.removeEventListener('keydown', note, true)
    })
    function onKeydown(event: KeyboardEvent) {
        if (event.key === 'Escape' && !inFrontAtKey && !(stays && docked > 0)) onClose()
    }
</script>

<svelte:window onkeydown={onKeydown} />

{#if docked > 0}
    <div class="fixed inset-y-0 z-40 flex" class:right-0={!left} class:left-0={left} style:width="{docked}px" data-easy-side={left ? 'left' : 'right'} data-easy-side-docked>
        <nav
            class="easy-side-nav relative flex h-full w-full flex-col overflow-hidden border-darkborderc bg-bgcolor text-textcolor"
            class:from-left={left}
            class:border-l={!left}
            class:border-r={left}
            aria-label={label}
        >
            {@render children()}
        </nav>
    </div>
{:else}
    <div class="fixed inset-0 z-40 flex bg-overlay/60" class:justify-end={!left} class:justify-start={left} role="presentation" data-easy-side={left ? 'left' : 'right'}>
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
