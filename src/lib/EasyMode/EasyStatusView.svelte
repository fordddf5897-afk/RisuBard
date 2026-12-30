<script lang="ts">
    // 방주(g50): 지금의 상태창과 앞 턴의 것 넘겨 보기. 옆 창의 "상태" 탭과 폰의 한 줄(EasyStatusStrip)이 같이 쓴다.
    import { untrack } from 'svelte'
    import { ChevronLeftIcon, ChevronRightIcon, LoaderCircleIcon } from '@lucide/svelte'
    import EasyStatusBox from './EasyStatusBox.svelte'
    import { notifyInfo } from 'src/ts/alert'
    import { earlierStatus, easyStatus, pressInChat, type StatusShown } from 'src/ts/easyMode/statusWatch.svelte'

    interface Props {
        /** Stands in the head, before the turn. */
        title?: string
    }
    let { title = '' }: Props = $props()

    /** The earlier ones that were gone back to, one after the other; empty: the newest is shown. */
    let past = $state<StatusShown[]>([])
    let looking = $state(false)
    /** There is none before the one shown. */
    let first = $state(false)
    const shown = $derived(past.at(-1) ?? easyStatus.now)
    // a new answer, another chat, another status window: the newest again
    const newest = $derived(`${easyStatus.key}/${easyStatus.now?.idx}/${JSON.stringify(easyStatus.now?.sign ?? null)}`)
    $effect(() => { void newest; untrack(() => { past = []; first = false }) })

    async function back() {
        if (!shown || looking) return
        const from = shown
        const mark = newest
        looking = true
        try {
            const earlier = await earlierStatus(from)
            if (mark !== newest) return
            if (earlier) past = [...past, earlier]
            else first = true
        } finally { looking = false }
    }
    function forth() {
        past = past.slice(0, -1)
        first = false
    }
    function press(order: number) {
        if (!shown || past.length || !pressInChat(shown, order)) notifyInfo('지금 화면에 그려진 답의 버튼만 여기서 누를 수 있습니다. 대화 안에서 눌러 주세요.')
    }
    const name = (one: StatusShown) => (one.turn ? `턴 ${one.turn}` : '첫 메시지')
</script>

{#if shown}
    <div class="mb-2 flex items-center gap-1">
        <h3 class="min-w-0 flex-1 truncate text-sm font-bold">{title}</h3>
        {#if shown.sign.place}
        <span class="text-xs text-textcolor2" data-easy-status-place>{shown.sign.place === 'panel' ? '플러그인의 칸' : '대화 배경'}</span>
        {:else}
        <button type="button" class="easy-status-turn" aria-label="앞 턴의 상태" title="앞 턴의 상태" disabled={looking || first} data-easy-status-back onclick={() => { void back() }}>
            {#if looking}<LoaderCircleIcon size={14} class="animate-spin" />{:else}<ChevronLeftIcon size={16} />{/if}
        </button>
        <span class="min-w-16 text-center text-xs text-textcolor2" aria-live="polite" data-easy-status-turn>{name(shown)}{past.length ? '' : ' · 최신'}</span>
        <button type="button" class="easy-status-turn" aria-label="다음 턴의 상태" title="다음 턴의 상태" disabled={looking || !past.length} data-easy-status-forth onclick={forth}><ChevronRightIcon size={16} /></button>
        {/if}
    </div>
    <EasyStatusBox html={shown.html} onButton={press} />
    {#if !past.length && !shown.last}
        <p class="mt-2 text-xs leading-relaxed text-textcolor2" data-easy-status-older>마지막 답에는 상태창이 없어서, {name(shown)}의 것을 보여 줍니다.</p>
    {/if}
{/if}

<style>
    .easy-status-turn {
        display: grid;
        width: 1.9rem;
        height: 1.9rem;
        flex-shrink: 0;
        place-items: center;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        color: var(--color-textcolor2);
    }
    .easy-status-turn:not(:disabled):hover {
        border-color: var(--color-borderc);
        color: var(--color-textcolor);
    }
    .easy-status-turn:disabled {
        opacity: 0.35;
    }
</style>
