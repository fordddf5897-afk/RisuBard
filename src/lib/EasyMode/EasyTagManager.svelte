<script lang="ts">
    // 방주: 태그 한꺼번에 넣기·빼기. 여러 작품을 골라 같은 태그를 한 번에 넣거나 뺀다.
    // `only`를 주면 그 작품 하나의 태그만 고치는 화면이 된다(작품 화면의 "태그 고치기").
    // 바뀌는 것은 봇의 태그뿐이고, 태그는 모델에 보내는 글에 들어가지 않는다.
    import { CheckIcon, SearchIcon, Undo2Icon, XIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { alertConfirm } from 'src/ts/alert'
    import { listWorks, matchesQuery, popularTags } from 'src/ts/easyMode/works'
    import { groupCounts, orderWorks, type WorkOrder } from 'src/ts/easyMode/workOrder'
    import { formatBytes, sizeOfCharacter } from 'src/ts/easyMode/workSize'
    import { NO_FOLDER, folderOfWorks, listFolders } from 'src/ts/easyMode/folders'
    import { LIST_PAGE, nextLimit, onVisible } from 'src/ts/easyMode/visible'
    import { completeTag, parseTagInput, planTags, suggestTags, typingFragment, type TagMode } from 'src/ts/easyMode/tagEdit'
    import EasySortBar from './EasySortBar.svelte'
    import { applyTags, undoTags, type TagUndo } from 'src/ts/easyMode/tagApply'
    import { rowKeys } from 'src/ts/easyMode/rowKeys'

    interface Props {
        /** chaId: edit just this work's tags. */
        only?: string
    }

    let { only = '' }: Props = $props()

    const works = $derived(listWorks(DBState.db.characters))
    const folders = $derived(listFolders(DBState.db.characterOrder, works))
    const where = $derived(folderOfWorks(DBState.db.characterOrder))
    // Every tag in use, most used first. While a tag is being typed, the ones that match it come first.
    const known = $derived(popularTags(works, Number.MAX_SAFE_INTEGER))
    const single = $derived(only ? works.find((work) => work.chaId === only) : undefined)

    let typed = $state('')
    const tags = $derived(parseTagInput(typed))
    const fragment = $derived(typingFragment(typed))
    const suggestions = $derived(suggestTags(known, fragment, 60))

    // svelte-ignore state_referenced_locally
    let chosen = $state<Set<string>>(new Set(only ? [only] : []))
    let query = $state('')
    // '*' every folder, '' outside folders, otherwise a folder id
    let folderFilter = $state('*')
    let untaggedOnly = $state(false)
    let chosenOnly = $state(false)
    let limit = $state(LIST_PAGE)

    let message = $state('')
    let lastUndo = $state<TagUndo | null>(null)

    // The order of the list: by name, newest first, biggest first, or works with similar tags together; any of them flipped.
    const ORDERS: { value: WorkOrder; label: string }[] = [
        { value: 'name', label: '이름' },
        { value: 'new', label: '새로 추가' },
        { value: 'size', label: '용량' },
        { value: 'tags', label: '태그' },
    ]
    let order = $state<WorkOrder>('name')
    let flipped = $state(false)
    // Sizes are worked out the first time the size order is asked for (it reads every bot once).
    let sizes = $state<Map<string, number> | null>(null)

    function setOrder(value: WorkOrder) {
        if (value === 'size' && !sizes) {
            sizes = new Map(DBState.db.characters.filter((item) => item?.chaId).map((item) => [item.chaId, sizeOfCharacter(item)]))
        }
        order = value
        resetList()
    }

    const ordered = $derived(orderWorks(works.filter((work) =>
        matchesQuery(work, query)
        && (folderFilter === '*' || (where.get(work.chaId) ?? NO_FOLDER) === folderFilter)
        && (!untaggedOnly || work.tags.length === 0)
        && (!chosenOnly || chosen.has(work.chaId)),
    ), order, { flipped, sizes: sizes ?? undefined }))
    const rows = $derived(ordered.works)
    const drawn = $derived(rows.slice(0, limit))
    const drawnKeys = $derived(rowKeys(drawn, (work) => work.chaId))
    const groupSizes = $derived(ordered.lead ? groupCounts(rows, ordered.lead) : null)
    // Only works that still exist count (one may have been removed while the screen was open).
    const chosenIds = $derived(works.filter((work) => chosen.has(work.chaId)).map((work) => work.chaId))
    const adding = $derived(planTags(works, chosen, tags, 'add'))
    const removing = $derived(planTags(works, chosen, tags, 'remove'))

    function resetList() {
        limit = LIST_PAGE
    }

    function toggle(chaId: string) {
        const next = new Set(chosen)
        if (!next.delete(chaId)) next.add(chaId)
        chosen = next
    }

    function chooseShown() {
        chosen = new Set([...chosen, ...rows.map((work) => work.chaId)])
    }

    function clearChosen() {
        chosen = new Set(only ? [only] : [])
        chosenOnly = false
    }

    /** Puts a known tag in the box. While a tag is being typed, it takes the place of what was typed so far. */
    function useKnown(tag: string) {
        if (!fragment && tags.includes(tag)) return
        typed = completeTag(fragment ? typed : (typed.trim() ? `${typed.trim().replace(/,+$/, '')}, ` : ''), tag)
    }

    const shownTags = (list: readonly string[]) => list.map((tag) => `#${tag}`).join(' ')

    async function run(mode: TagMode, list: string[] = tags, ask = true) {
        if (!list.length || !chosenIds.length) return
        const plan = planTags(works, chosen, list, mode)
        if (!plan.change) {
            message = mode === 'add' ? '고른 작품에 이미 다 들어 있는 태그입니다.' : '고른 작품에 그 태그가 없습니다.'
            lastUndo = null
            return
        }
        if (ask && plan.change > 1) {
            const question = mode === 'add'
                ? `작품 ${plan.change}개에 태그 ${shownTags(list)} 를 넣을까요?`
                : `작품 ${plan.change}개에서 태그 ${shownTags(list)} 를 뺄까요?`
            if (!await alertConfirm(question)) return
        }
        const result = applyTags(chosenIds, list, mode)
        lastUndo = result.changed ? result.undo : null
        const skipped = result.skipped ? (mode === 'add' ? `, ${result.skipped}개는 이미 있어서 건너뜀` : `, ${result.skipped}개는 그 태그가 없어서 건너뜀`) : ''
        message = mode === 'add'
            ? `작품 ${result.changed}개에 ${shownTags(list)} 넣음${skipped}`
            : `작품 ${result.changed}개에서 ${shownTags(list)} 뺌${skipped}`
        if (mode === 'add' && list === tags) typed = ''
    }

    function undo() {
        if (!lastUndo) return
        const restored = undoTags(lastUndo)
        message = `작품 ${restored}개를 방금 바꾸기 전으로 되돌렸습니다.`
        lastUndo = null
    }
</script>

<div class="mx-auto flex max-w-2xl flex-col gap-6 p-4 pb-6" data-easy-tag-manager={only || '*'}>
    {#if only}
        <section aria-labelledby="easy-tag-now-title">
            <h3 id="easy-tag-now-title" class="text-base font-bold">지금 태그 <span class="text-sm font-normal text-textcolor2">{single?.name ?? ''}</span></h3>
            {#if !single}
                <p class="mt-2 text-sm text-textcolor2">작품을 찾을 수 없어요.</p>
            {:else if single.tags.length}
                <div class="mt-2 flex flex-wrap gap-2" data-easy-tag-current>
                    {#each [...new Set(single.tags)] as tag (tag)}
                        <span class="easy-tag-pill">
                            #{tag.replace(/^#+/, '')}
                            <button type="button" class="text-textcolor2 hover:text-textcolor" aria-label="{tag} 태그 빼기" data-easy-tag-drop={tag} onclick={() => run('remove', [tag], false)}><XIcon size={14} /></button>
                        </span>
                    {/each}
                </div>
            {:else}
                <p class="mt-2 text-sm text-textcolor2" data-easy-tag-current>아직 태그가 없어요.</p>
            {/if}
        </section>
    {/if}

    <section aria-labelledby="easy-tag-input-title">
        <h3 id="easy-tag-input-title" class="text-base font-bold">{only ? '넣을 태그' : '넣거나 뺄 태그'}</h3>
        <p class="mt-1 text-sm text-textcolor2">쉼표로 나누면 여러 개를 한 번에 적을 수 있어요. 태그는 작품을 찾고 나눠 보는 데만 쓰이고, AI에게 보내는 글에는 들어가지 않습니다.</p>
        <input
            class="mt-2 h-11 w-full rounded-xl border border-darkborderc bg-darkbg px-3 text-sm text-textcolor outline-hidden focus:border-borderc"
            bind:value={typed}
            placeholder="예: 판타지, 로맨스"
            aria-label="태그"
            autocomplete="off"
            data-easy-tag-input
            onkeydown={(event) => {
                if (event.key === 'Enter' && only) void run('add')
                // Tab finishes the tag being typed with the first suggestion.
                else if (event.key === 'Tab' && !event.shiftKey && fragment && suggestions.length) { event.preventDefault(); useKnown(suggestions[0].tag) }
            }}
        />
        {#if tags.length}
            <p class="mt-2 text-sm" data-easy-tag-typed>{shownTags(tags)}</p>
        {/if}
        {#if known.length}
            <div class="mt-3">
                <span class="text-xs text-textcolor2" data-easy-tag-known-title>
                    {#if !fragment}이미 쓰는 태그 (누르면 위 칸에 들어갑니다)
                    {:else if suggestions.length}"{fragment}"에 맞는 태그 {suggestions.length}개 (누르거나 Tab을 치면 들어갑니다)
                    {:else}"{fragment}"에 맞는 태그가 아직 없어요. 새 태그로 들어갑니다.{/if}
                </span>
                <div class="mt-1 flex flex-wrap gap-2" data-easy-tag-known>
                    {#each suggestions as item (item.tag)}
                        <button type="button" class="easy-tag-pill hover:border-borderc" class:is-on={!fragment && tags.includes(item.tag)} class:is-match={item.match !== null} data-easy-tag-suggest={item.tag} onclick={() => useKnown(item.tag)}>
                            #{item.tag} <span class="opacity-70">{item.count}</span>
                        </button>
                    {/each}
                </div>
            </div>
        {/if}
        {#if only}
            <button type="button" class="easy-tag-action mt-3" disabled={!tags.length || !adding.change} data-easy-tag-add onclick={() => run('add')}>태그 넣기</button>
        {/if}
    </section>

    {#if !only}
        <section aria-labelledby="easy-tag-works-title">
            <h3 id="easy-tag-works-title" class="text-base font-bold">
                작품 고르기 <span class="text-sm font-normal text-textcolor2" data-easy-tag-count>{chosenIds.length}개 고름</span>
            </h3>
            <label class="mt-3 flex h-11 items-center gap-2 rounded-full border border-darkborderc bg-darkbg px-4 focus-within:border-borderc">
                <SearchIcon size={18} class="shrink-0 text-textcolor2" />
                <input
                    class="min-w-0 flex-1 bg-transparent text-sm text-textcolor outline-hidden placeholder:text-textcolor2"
                    placeholder="작품 이름, 태그, 제작자, 아이디 검색"
                    bind:value={query}
                    oninput={resetList}
                    type="search"
                    autocomplete="off"
                    data-easy-tag-search
                />
                {#if query}
                    <button type="button" class="text-textcolor2 hover:text-textcolor" aria-label="검색어 지우기" onclick={() => { query = ''; resetList() }}>
                        <XIcon size={16} />
                    </button>
                {/if}
            </label>
            <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-textcolor2">
                {#if folders.length}
                    <label class="flex items-center gap-2">
                        폴더
                        <select class="h-9 rounded-lg border border-darkborderc bg-darkbg px-2 text-sm text-textcolor" bind:value={folderFilter} onchange={resetList} data-easy-tag-folder>
                            <option value="*">모든 폴더</option>
                            {#each folders as item (item.id)}<option value={item.id}>{item.name} ({item.count})</option>{/each}
                            <option value={NO_FOLDER}>폴더 없음</option>
                        </select>
                    </label>
                {/if}
                <label class="flex items-center gap-2"><input type="checkbox" bind:checked={untaggedOnly} onchange={resetList} data-easy-tag-untagged />태그 없는 작품만</label>
                <label class="flex items-center gap-2"><input type="checkbox" bind:checked={chosenOnly} onchange={resetList} data-easy-tag-chosen-only />고른 작품만</label>
            </div>
            <div class="mt-2 flex flex-wrap gap-2">
                <button type="button" class="easy-tag-pill hover:border-borderc" disabled={!rows.length} data-easy-tag-choose-shown onclick={chooseShown}>보이는 {rows.length}개 모두 고르기</button>
                <button type="button" class="easy-tag-pill hover:border-borderc" disabled={!chosenIds.length} data-easy-tag-clear onclick={clearChosen}>고른 것 모두 풀기</button>
            </div>
            <div class="mt-3">
                <EasySortBar name="tags" options={ORDERS} value={order} {flipped} onChange={setOrder} onFlip={() => { flipped = !flipped; resetList() }} />
                {#if order === 'size'}
                    <p class="mt-1 text-xs text-textcolor2" data-easy-tag-order-note>앱을 열 때 받는 크기입니다(대화와 그림 파일은 빼고). "무엇이 큰가" 화면의 숫자와 같은 뜻이고, 보관함의 용량과는 다릅니다.</p>
                {:else if order === 'tags'}
                    <p class="mt-1 text-xs text-textcolor2" data-easy-tag-order-note>비슷한 태그끼리 모았습니다. 작품마다 가장 많이 쓰이는 태그로 묶고, 그 안에서 다음 태그가 같은 것끼리 붙입니다.</p>
                {/if}
            </div>

            <div class="mt-3 flex flex-col overflow-hidden rounded-xl border border-darkborderc bg-darkbg">
                {#each drawn as work, at (drawnKeys[at])}
                    {@const on = chosen.has(work.chaId)}
                    {@const group = ordered.lead ? (ordered.lead.get(work.chaId) ?? '') : null}
                    {#if group !== null && (at === 0 || group !== (ordered.lead?.get(drawn[at - 1].chaId) ?? ''))}
                        <div class="easy-tag-group" data-easy-tag-group={group}>{group ? `#${group}` : '태그 없음'} <span class="font-normal opacity-70">{groupSizes?.get(group) ?? 0}개</span></div>
                    {/if}
                    <button type="button" role="checkbox" aria-checked={on} class="easy-tag-row" data-easy-tag-work={work.chaId} onclick={() => toggle(work.chaId)}>
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border" class:border-primary={on} class:bg-primary={on} class:text-accenttext={on} class:border-darkborderc={!on}>
                            {#if on}<CheckIcon size={13} />{/if}
                        </span>
                        <span class="min-w-0 flex-1">
                            <span class="block truncate text-sm" data-easy-tag-work-name>{work.name}</span>
                            <span class="block truncate text-xs text-textcolor2" data-easy-tag-work-tags>{work.tags.length ? shownTags(work.tags) : '태그 없음'}</span>
                        </span>
                        {#if order === 'size' && sizes}
                            <span class="shrink-0 text-xs tabular-nums text-textcolor2" data-easy-tag-work-size>{formatBytes(sizes.get(work.chaId) ?? 0)}</span>
                        {/if}
                    </button>
                {:else}
                    <p class="p-6 text-center text-sm text-textcolor2">{works.length ? '조건에 맞는 작품이 없어요.' : '아직 작품이 없어요.'}</p>
                {/each}
                {#if drawn.length < rows.length}
                    {#key limit}
                        <div class="p-3 text-center text-xs text-textcolor2" use:onVisible={() => { limit = nextLimit(limit, rows.length) }}>
                            {rows.length}개 중 {drawn.length}개 표시
                        </div>
                    {/key}
                {/if}
            </div>
        </section>
    {/if}
</div>

<!-- What happened, the way back, and (for many works) the two actions: always in reach at the bottom. -->
<div class="sticky bottom-0 border-t border-darkborderc bg-bgcolor/95 backdrop-blur-sm" data-easy-tag-bar>
    <div class="mx-auto flex max-w-2xl flex-col gap-2 p-3">
        {#if message}
            <div class="flex flex-wrap items-center gap-2 text-sm">
                <span class="min-w-0 flex-1" data-easy-tag-message>{message}</span>
                {#if lastUndo}
                    <button type="button" class="easy-tag-pill hover:border-borderc" data-easy-tag-undo onclick={undo}><Undo2Icon size={14} />방금 것 되돌리기</button>
                {/if}
            </div>
        {/if}
        {#if !only}
            <div class="flex flex-wrap gap-2">
                <button type="button" class="easy-tag-action flex-1" disabled={!tags.length || !chosenIds.length} data-easy-tag-add onclick={() => run('add')}>
                    고른 {chosenIds.length}개에 넣기{#if tags.length && chosenIds.length && adding.skip}<span class="block text-xs font-normal opacity-80">(이미 있는 {adding.skip}개 빼고)</span>{/if}
                </button>
                <button type="button" class="easy-tag-action easy-tag-action--plain flex-1" disabled={!tags.length || !chosenIds.length} data-easy-tag-remove onclick={() => run('remove')}>
                    고른 {chosenIds.length}개에서 빼기{#if tags.length && chosenIds.length}<span class="block text-xs font-normal opacity-80">({removing.change}개에 있음)</span>{/if}
                </button>
            </div>
        {/if}
    </div>
</div>

<style>
    /* The box has its own clear button; the browser's second one is hidden. */
    input[type='search']::-webkit-search-cancel-button {
        display: none;
    }
    .easy-tag-row {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        min-height: 3rem;
        padding: 0.5rem 0.9rem;
        text-align: start;
    }
    .easy-tag-row + .easy-tag-row,
    .easy-tag-group + .easy-tag-row,
    .easy-tag-row + .easy-tag-group {
        border-top: 1px solid var(--color-darkborderc);
    }
    .easy-tag-group {
        padding: 0.4rem 0.9rem;
        background: var(--color-selected);
        color: var(--color-textcolor);
        font-size: 0.8125rem;
        font-weight: 600;
    }
    .easy-tag-row:hover {
        background: var(--color-selected);
    }
    .easy-tag-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        min-height: 2rem;
        padding: 0 0.75rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        background: var(--color-darkbg);
        color: var(--color-textcolor);
        font-size: 0.8125rem;
    }
    .easy-tag-pill.is-on {
        border-color: var(--color-primary);
    }
    /* a known tag that matches what is being typed */
    .easy-tag-pill.is-match {
        border-color: var(--color-primary);
        background: var(--color-selected);
        font-weight: 600;
    }
    .easy-tag-pill:disabled {
        opacity: 0.4;
    }
    .easy-tag-action {
        min-height: 2.75rem;
        padding: 0.35rem 1rem;
        line-height: 1.25;
        border: 1px solid var(--color-primary);
        border-radius: var(--risu-radius-xl);
        background: var(--color-primary);
        color: var(--color-accenttext);
        font-size: 0.875rem;
        font-weight: 600;
    }
    .easy-tag-action--plain {
        border-color: var(--color-darkborderc);
        background: var(--color-darkbg);
        color: var(--color-textcolor);
    }
    .easy-tag-action:disabled {
        opacity: 0.4;
    }
</style>
