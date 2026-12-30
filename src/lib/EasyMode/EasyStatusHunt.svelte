<script lang="ts">
    // 방주(g51): 상태창 찾기 — 쓰는 작품, 보관함의 봇, 모듈, 플러그인 가운데 상태창이 있는 것을 가려내 보여 준다.
    //   누를 때만 찾는다. 읽기만 한다: 아무것도 꺼내거나 바꾸지 않고, 모델을 부르지 않고, 밖으로 나가는 것도 없다.
    //   도는 일은 statusHuntRun.svelte.ts, 가려내는 규칙은 statusHunt.ts. 찾은 것은 앱을 다시 열기 전까지 남아 있어서, 작품을 열어 보고 돌아와도 목록이 그대로다.
    import { ExternalLinkIcon, LoaderCircleIcon } from '@lucide/svelte'
    import { copyText } from 'src/ts/easyMode/copyText'
    import { rowKeys } from 'src/ts/easyMode/rowKeys'
    import { ARCHIVE_PATH, archiveAvailable } from 'src/ts/easyMode/state.svelte'
    import { howLine } from 'src/ts/easyMode/statusHunt'
    import { easyHunt, HUNT_LEVELS, HUNT_PLACES, huntText, runHunt, stopHunt, type HuntRow } from 'src/ts/easyMode/statusHuntRun.svelte'

    interface Props {
        onOpenWork: (chaId: string) => void
        /** Opens a chat of the work: the one given, or (when it is not there any more) the one that was open last. */
        onContinue: (chaId: string, chatId?: string) => void
    }
    let { onOpenWork, onContinue }: Props = $props()

    const STEP = 40
    let limit = $state(STEP)
    let copied = $state<{ text: string; done: boolean } | null>(null)
    const here = $derived((easyHunt.rows ?? []).filter((row) => row.place === easyHunt.place))
    const shown = $derived(here.filter((row) => row.level === easyHunt.level))
    const drawn = $derived(shown.slice(0, limit))
    const keys = $derived(rowKeys(drawn, (row) => row.id))
    const count = (test: (row: HuntRow) => boolean) => (easyHunt.rows ?? []).filter(test).length
    const LEVEL_NOTES = {
        sure: '파일이나 예전 대화에서 상태창을 찾은 것입니다.',
        maybe: '코드로 그리거나 "상태창을 적어라"라는 말만 있어서, 파일만 보고는 확실하지 않은 것입니다. 열어 봐야 압니다.',
        none: '상태창으로 볼 만한 것이 없는 것입니다.',
    }

    async function copy() {
        const text = huntText(easyHunt.rows ?? [])
        copied = { text, done: await copyText(text) }
    }
</script>

<div class="space-y-4 p-4" data-easy-status-hunt>
    <p class="text-sm leading-relaxed text-textcolor2">상태창이 있는 작품, 보관함의 봇, 모듈, 플러그인을 찾아 줍니다. 읽기만 합니다: 보관함에서 꺼내지 않고, 모델을 부르지 않고, 아무것도 바꾸지 않습니다.</p>
    <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-accenttext" data-easy-status-hunt-start onclick={() => { if (easyHunt.running) stopHunt(); else { copied = null; limit = STEP; void runHunt() } }}>
            {easyHunt.running ? '멈추기' : easyHunt.rows ? '다시 찾기' : '찾기'}
        </button>
        {#if easyHunt.running}
            <span class="flex items-center gap-2 text-sm" aria-live="polite" data-easy-status-hunt-words><LoaderCircleIcon size={14} class="animate-spin" />{easyHunt.words}</span>
        {:else if easyHunt.failed}
            <span class="text-sm text-draculared" data-easy-status-hunt-failed>찾지 못했습니다: {easyHunt.failed}</span>
        {:else if easyHunt.stopped}
            <span class="text-sm text-textcolor2">멈췄습니다.{easyHunt.rows ? ' 아래는 지난번에 찾은 것입니다.' : ''}</span>
        {/if}
        {#if easyHunt.rows && !easyHunt.running}<button type="button" class="ml-auto rounded-md border border-darkborderc px-3 py-2 text-sm hover:border-borderc" data-easy-status-hunt-copy onclick={() => { void copy() }}>결과 복사</button>{/if}
    </div>
    {#if copied}
        <div data-easy-status-hunt-copied>
            <p class="text-xs leading-relaxed text-textcolor2">{copied.done ? '복사했습니다.' : '이 브라우저에서는 자동으로 복사하지 못했습니다. 아래 글을 직접 선택해서 복사해 주세요.'} 이름과 항목 이름(장소, 호감도 …)만 들어 있고, 대화의 내용은 들어 있지 않습니다.</p>
            <textarea class="mt-2 h-32 w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-xs leading-relaxed" readonly onfocus={(event) => { event.currentTarget.select() }}>{copied.text}</textarea>
        </div>
    {/if}

    {#if easyHunt.rows}
        {#if easyHunt.missed.length && !easyHunt.running}<p class="text-sm leading-relaxed text-draculared" data-easy-status-hunt-missed>보관함에 맡긴 {easyHunt.missed.join('과 ')}의 목록을 받지 못해서, 아래에 빠져 있습니다. 잠시 뒤에 다시 찾아 주세요.</p>{/if}
        <div class="flex flex-wrap gap-2" role="group" aria-label="어디에서">
            {#each HUNT_PLACES as place (place.value)}
                <button type="button" class="hunt-chip" class:is-on={easyHunt.place === place.value} aria-pressed={easyHunt.place === place.value} data-easy-status-hunt-place={place.value} onclick={() => { easyHunt.place = place.value; limit = STEP }}>{place.label} {count((row) => row.place === place.value)}</button>
            {/each}
        </div>
        <div class="flex flex-wrap gap-2" role="group" aria-label="상태창이">
            {#each HUNT_LEVELS as level (level.value)}
                <button type="button" class="hunt-chip" class:is-on={easyHunt.level === level.value} aria-pressed={easyHunt.level === level.value} data-easy-status-hunt-level={level.value} onclick={() => { easyHunt.level = level.value; limit = STEP }}>{level.label} {here.filter((row) => row.level === level.value).length}</button>
            {/each}
        </div>
        <p class="text-xs leading-relaxed text-textcolor2">{LEVEL_NOTES[easyHunt.level]}{easyHunt.place === 'plugin' && easyHunt.level === 'maybe' ? ' "화면에 직접 그림"인 플러그인의 것은 상태 탭에 나오지 않습니다.' : ''}{easyHunt.unread ? ` 읽지 못한 것이 ${easyHunt.unread}개 있습니다.` : ''}</p>
        {#if drawn.length}
            <ul class="divide-y divide-darkborderc rounded-xl border border-darkborderc" data-easy-status-hunt-list>
                {#each drawn as row, at (keys[at])}
                    <li class="flex items-center gap-3 px-3 py-2.5" data-easy-status-hunt-row={row.id} data-seen={row.seen ? '' : undefined}>
                        <div class="min-w-0 flex-1">
                            <p class="flex items-baseline gap-2"><span class="min-w-0 truncate text-sm font-medium">{row.name}</span>{#if row.note}<span class="shrink-0 text-xs text-textcolor2">{row.note}</span>{/if}</p>
                            {#if row.how.length}<p class="mt-0.5 text-xs leading-relaxed text-textcolor2"><span data-easy-status-hunt-how>{howLine(row)}</span>{#if row.labels.length}<span class="text-textcolor">{` : ${row.labels.join(', ')}`}</span>{/if}</p>{/if}
                        </div>
                        {#if row.place === 'work'}
                            {#if row.seen}<button type="button" class="hunt-act is-first" data-easy-status-hunt-chat onclick={() => onContinue(row.id, row.chat)}>대화 열기</button>
                            {:else}<button type="button" class="hunt-act" data-easy-status-hunt-open onclick={() => onOpenWork(row.id)}>작품 보기</button>{/if}
                        {:else if row.place === 'archived' && archiveAvailable}
                            <a class="hunt-act" href={`${ARCHIVE_PATH}#find=${encodeURIComponent(row.name)}`} target="_blank" rel="noopener" data-easy-status-hunt-archive>보관함에서 보기<ExternalLinkIcon size={11} class="-mt-0.5 ml-1 inline" /></a>
                        {/if}
                    </li>
                {/each}
            </ul>
            {#if shown.length > drawn.length}<button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor2 hover:text-textcolor" data-easy-status-hunt-more onclick={() => { limit += STEP }}>다음 {Math.min(STEP, shown.length - drawn.length)}개 더 보기</button>{/if}
        {:else}
            <p class="py-6 text-center text-sm text-textcolor2" data-easy-status-hunt-empty>여기에는 없습니다.</p>
        {/if}
    {/if}
</div>

<style>
    .hunt-chip,
    .hunt-act {
        flex-shrink: 0;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        padding: 0.3rem 0.75rem;
        font-size: 0.75rem;
        white-space: nowrap;
    }
    .hunt-chip {
        color: var(--color-textcolor2);
    }
    .hunt-chip:hover,
    .hunt-act:hover {
        border-color: var(--color-borderc);
    }
    .hunt-chip.is-on,
    .hunt-act.is-first {
        border-color: transparent;
        background: var(--color-primary);
        color: var(--color-accenttext);
    }
</style>
