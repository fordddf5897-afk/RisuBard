<script lang="ts">
    // 방주(g50): 옆 창의 "상태" 탭. 대화의 마지막 상태창을 작품이 꾸민 모양 그대로 세워 둔다(보기만 한다. 모델에 보내는 글과 대화의 글은 그대로다).
    //   상태창이 있는 대화에만 이 탭이 있다. 저절로 찾은 것이 아니면 "다른 것 고르기"로 직접 정한다. 정한 것은 작품마다 기억한다(statusChoices.svelte.ts).
    import EasyStatusBox from './EasyStatusBox.svelte'
    import EasyStatusView from './EasyStatusView.svelte'
    import ShSwitch from '../UI/GUI/ShSwitch.svelte'
    import { notifyError } from 'src/ts/alert'
    import { addonsDockWidth, easyPrefs, saveEasyPrefs } from 'src/ts/easyMode/state.svelte'
    import { sameSign } from 'src/ts/easyMode/statusFind'
    import { chooseStatus, statusChoiceOf, type StatusChoice } from 'src/ts/easyMode/statusChoices.svelte'
    import { easyStatus, signToFold, statusCandidates, type StatusCandidate } from 'src/ts/easyMode/statusWatch.svelte'

    interface Props {
        chaId: string
    }
    let { chaId }: Props = $props()

    const choice = $derived(statusChoiceOf(chaId))
    let candidates = $state.raw<StatusCandidate[] | null>(null)
    const choosing = $derived(candidates !== null)
    let windowWidth = $state(typeof window === 'undefined' ? 0 : window.innerWidth)
    /** The thin line over the chat is for narrow windows only. */
    const narrow = $derived(!addonsDockWidth(windowWidth))

    async function choose(change: StatusChoice) {
        try { await chooseStatus(chaId, change) }
        catch { notifyError('선택한 내용을 저장하지 못해서 이전 상태로 되돌렸습니다.') }
    }
    function pick(change: StatusChoice) {
        // (turned off for this work: the tab would go away under the finger)
        if (change.off) easyStatus.asked = true
        // (what was folded until now may be another box than the one chosen. Not chosen by hand: it stays the one that was remembered, or else it is the one found now)
        const folds = change.pick || !choice.fold ? undefined : choice.folds ?? (change.off ? undefined : signToFold(true))
        candidates = null
        void choose({ ...change, folds })
    }
</script>

<svelte:window bind:innerWidth={windowWidth} />

<div class="p-3" data-easy-side-status>
    {#if choosing}
        <div class="flex items-center gap-2">
            <h3 class="min-w-0 flex-1 text-sm font-bold">상태창 고르기</h3>
            <button type="button" class="easy-status-act" data-easy-status-cancel onclick={() => { candidates = null }}>그만두기</button>
        </div>
        <p class="mt-1 text-xs leading-relaxed text-textcolor2">마지막 답과 대화 배경, 플러그인 칸에서 찾은 것입니다. 이 중에서 상태창을 골라 주세요. 이 작품에서는 다음부터 고른 것을 상태창으로 보여 줍니다.</p>
        <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" class="easy-status-act" class:is-on={!choice.pick && !choice.off} data-easy-status-auto onclick={() => pick({ pick: undefined, off: undefined })}>자동으로 찾기</button>
            <button type="button" class="easy-status-act" class:is-on={choice.off} data-easy-status-off onclick={() => pick({ pick: undefined, off: true })}>이 작품에서는 보지 않기</button>
        </div>
        {#each candidates ?? [] as candidate}
            <div class="mt-3 rounded-lg border border-darkborderc p-2" data-easy-status-candidate>
                <div class="easy-status-small"><EasyStatusBox html={candidate.html} /></div>
                <button type="button" class="easy-status-act mt-2" class:is-on={choice.pick && sameSign(choice.pick, candidate.sign)} data-easy-status-pick onclick={() => pick({ pick: candidate.sign, off: undefined })}>상태창으로 선택</button>
            </div>
        {:else}
            <p class="mt-4 text-sm text-textcolor2" data-easy-status-nothing>상태창으로 볼 만한 것이 없습니다.</p>
        {/each}
    {:else}
        {#if easyStatus.now}
            <EasyStatusView title="지금 상태" />
            {#if easyStatus.now.sign.place}
            <p class="mt-3 text-xs leading-relaxed text-textcolor2" data-easy-status-beside>{easyStatus.now.sign.place === 'panel' ? '플러그인이 입력칸 위에 늘 띄워 두는 것입니다.' : '작품이나 모듈이 대화 배경에 늘 깔아 두는 것입니다.'} 지금 것만 있고, 턴마다 남지는 않습니다.</p>
            {:else}
            <div class="mt-4 flex items-center gap-3 rounded-lg border border-darkborderc px-3 py-2" data-easy-status-fold>
                <span class="min-w-0 flex-1 text-sm">대화에서는 접기<span class="block text-xs text-textcolor2">이 작품의 대화 안에서는 한 줄로 접습니다. 글은 그대로입니다.</span></span>
                <ShSwitch size="sm" checked={Boolean(choice.fold)} ariaLabel="대화에서는 접기" onCheckedChange={(on) => { void choose({ fold: on || undefined, folds: on && !choice.pick ? signToFold() : undefined }) }} />
            </div>
            {/if}
        {:else}
            <p class="text-sm leading-relaxed text-textcolor2" data-easy-status-none>{choice.off ? '이 작품에서는 상태창을 보지 않기로 했습니다.' : '이 대화에서는 상태창을 찾지 못했습니다. 있는데 못 찾은 것이면 아래에서 골라 주세요.'}</p>
        {/if}
        <button type="button" class="easy-status-act mt-3" data-easy-status-choose onclick={() => { candidates = statusCandidates() }}>{easyStatus.now ? '다른 것 고르기' : '직접 고르기'}</button>
        {#if narrow}<div class="mt-4 flex items-center gap-3 border-t border-darkborderc pt-3" data-easy-status-strip-switch>
            <span class="min-w-0 flex-1 text-sm">대화 위에 한 줄로 보이기<span class="block text-xs text-textcolor2">이 기기에만 적용됩니다.</span></span>
            <ShSwitch size="sm" checked={easyPrefs.statusLine} ariaLabel="대화 위에 한 줄로 보이기" onCheckedChange={(on) => { easyPrefs.statusLine = on; saveEasyPrefs() }} />
        </div>{/if}
    {/if}
</div>

<style>
    .easy-status-act {
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        padding: 0.3rem 0.75rem;
        font-size: 0.75rem;
    }
    .easy-status-act:hover {
        border-color: var(--color-borderc);
    }
    .easy-status-act.is-on {
        background: var(--color-primary);
        border-color: transparent;
        color: var(--color-accenttext);
    }
    .easy-status-small {
        max-height: 14rem;
        overflow: hidden;
        pointer-events: none;
    }
</style>
