<script lang="ts">
    // 방주(g50): 폰처럼 좁은 창에서, 대화 위에 얇은 한 줄로 서 있는 상태창. 누르면 대화 위로 내려와서 보인다.
    //   넓은 창에서는 옆 창의 "상태" 탭이 이 일을 한다. 상태창이 없는 대화에는 나오지 않는다.
    import { untrack } from 'svelte'
    import { ChevronDownIcon } from '@lucide/svelte'
    import EasyStatusView from './EasyStatusView.svelte'
    import { modalInFront } from 'src/ts/easyMode/inFront'
    import { addonsDockWidth, easyPrefs } from 'src/ts/easyMode/state.svelte'
    import { easyStatus } from 'src/ts/easyMode/statusWatch.svelte'

    let windowWidth = $state(typeof window === 'undefined' ? 0 : window.innerWidth)
    const there = $derived(Boolean(easyStatus.now) && easyPrefs.statusLine && !addonsDockWidth(windowWidth))
    let open = $state(false)
    $effect(() => { void easyStatus.key; untrack(() => { open = false }) })
    $effect(() => { if (!there) untrack(() => { open = false }) })

    let line = $state<HTMLElement | null>(null)
    // Outside of it, or Esc: up again. (what lies in front takes the Esc first)
    function outside(event: PointerEvent) {
        if (open && line && event.target instanceof Node && !line.contains(event.target)) open = false
    }
    function onkeydown(event: KeyboardEvent) {
        if (open && event.key === 'Escape' && !modalInFront()) { event.stopPropagation(); open = false }
    }
</script>

<svelte:window bind:innerWidth={windowWidth} onpointerdowncapture={outside} onkeydowncapture={onkeydown} />

{#if there && easyStatus.now}
    <div class="relative z-[6] shrink-0" bind:this={line} data-easy-status-line>
        <button type="button" class="flex h-9 w-full items-center gap-2 border-b border-darkborderc bg-darkbg px-3.5 text-start text-xs text-textcolor2" aria-expanded={open} data-easy-status-toggle onclick={() => { open = !open }}>
            <strong class="shrink-0 font-semibold text-textcolor">상태</strong>
            <span class="min-w-0 flex-1 truncate" data-easy-status-words>{easyStatus.now.words}</span>
            <ChevronDownIcon size={15} class={`shrink-0 ${open ? 'rotate-180' : ''}`} />
        </button>
        {#if open}
            <div class="absolute inset-x-0 top-full max-h-[62dvh] overflow-y-auto overscroll-contain border-b border-darkborderc bg-darkbg p-3 shadow-xl" data-easy-status-drop>
                <EasyStatusView title="지금 상태" />
            </div>
        {/if}
    </div>
{/if}
