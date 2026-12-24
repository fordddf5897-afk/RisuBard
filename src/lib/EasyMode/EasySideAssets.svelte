<script lang="ts">
    // 방주(g44~g46): 옆 창의 "이미지" 탭. 이 작품에서 보이는 그림을 대화 옆에서 바로 본다(보기만 한다. 넣고 지우는 곳은 RisuBard의 화면).
    //   어디에 든 것인지로 나눈다(g46): 캐릭터 이미지 · 감정 이미지 · 추가 에셋 · 지금 이 대화에 켜져 있는 모듈의 에셋.
    //   이름이 길고 앞부분이 같으면, 같은 부분은 묶음의 제목으로 한 번만 쓰고 그림 아래에는 다른 부분만 쓴다(sideAssets.ts의 groupSideAssets).
    //   늘어놓을 때는 서버가 줄여 둔 작은 그림을 받고(previews.ts), 누르면 원본을 크게 보여 준다. 화면에 들어온 만큼만 조금씩 그린다.
    import { ChevronLeftIcon, ChevronRightIcon, PencilIcon, SearchIcon, XIcon } from '@lucide/svelte'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import { getModules } from 'src/ts/process/modules'
    import type { character } from 'src/ts/storage/database.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { preview } from 'src/ts/easyMode/previews'
    import { findSideAssets, firstOfGroups, isClosedCard, SIDE_SOURCE_NAMES, sideAssetCounts, sideSections, sideSources, type SideAssetKind, type SideSourceKind } from 'src/ts/easyMode/sideAssets'
    import { rowKeys } from 'src/ts/easyMode/rowKeys'
    import { openEasyModuleEdit } from 'src/ts/easyMode/state.svelte'
    import { LIST_PAGE, nextLimit, onVisible } from 'src/ts/easyMode/visible'

    interface Props {
        bot: character
        onEdit: () => void
    }
    let { bot, onEdit }: Props = $props()

    // the modules that are on in this chat, however they were turned on: the app's own answer
    const modules = $derived(getModules({ character: bot, chat: bot.chats?.[bot.chatPage] }))
    const sources = $derived(sideSources(bot, modules))
    const places = $derived((Object.keys(SIDE_SOURCE_NAMES) as SideSourceKind[]).map((place) => ({ place, count: sources.filter((source) => source.kind === place).reduce((sum, source) => sum + source.assets.length, 0) })).filter((item) => item.count > 0))
    /** '' = all of them. */
    let pickedPlace = $state<SideSourceKind | ''>('')
    const place = $derived(places.some((item) => item.place === pickedPlace) ? pickedPlace : '')
    const chosen = $derived(place ? sources.filter((source) => source.kind === place) : sources)

    const counts = $derived(sideAssetCounts(chosen.flatMap((source) => source.assets)))
    let picked = $state<SideAssetKind | ''>('')
    const kind = $derived(counts.some((item) => item.kind === picked) ? picked as SideAssetKind : counts[0]?.kind ?? 'picture')
    let typed = $state('')
    let limit = $state(LIST_PAGE)
    const sections = $derived(kind === 'picture' ? sideSections(chosen, typed) : [])
    const drawn = $derived(firstOfGroups(sections, limit))
    const drawnKeys = $derived(rowKeys(drawn, (section) => `${section.source.id}/${section.head}`))
    /** Sounds, videos and the rest: one under the other, with where each is kept. */
    const rows = $derived(kind === 'picture' ? [] : chosen.flatMap((source) => findSideAssets(source.assets, kind, typed).map((asset) => ({ asset, source }))))
    /** The pictures in the order they stand on the screen, group by group: that is how they are turned over when one is large. */
    const inOrder = $derived(sections.flatMap((section) => section.items.map((item) => ({ asset: item.asset, source: section.source }))))
    const foundCount = $derived(kind === 'picture' ? inOrder.length : rows.length)
    /** The place in `inOrder` of the picture that is open large; -1: none. */
    let large = $state(-1)
    const open = $derived(large >= 0 ? inOrder[large] ?? null : null)

    let listBox = $state<HTMLElement | null>(null)
    function startOver() { limit = LIST_PAGE; large = -1; listBox?.scrollTo({ top: 0 }) }
    function choosePlace(next: SideSourceKind | '') { pickedPlace = next; picked = ''; startOver() }
    function choose(next: SideAssetKind) { picked = next; startOver() }
    function turn(step: -1 | 1) { if (inOrder[large + step]) large += step }
    // (a module that only the persona carries is not in the list of modules, and cannot be opened there)
    const canEdit = (id: string | undefined) => Boolean(id) && (DBState.db.modules ?? []).some((module) => module.id === id)

    // (at the very start of the key press: the side panel below must not take the same Esc)
    function onKeydown(event: KeyboardEvent) {
        if (!open) return
        if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); large = -1 }
        else if (event.key === 'ArrowLeft') turn(-1)
        else if (event.key === 'ArrowRight') turn(1)
    }
    $effect(() => {
        window.addEventListener('keydown', onKeydown, true)
        return () => window.removeEventListener('keydown', onKeydown, true)
    })
    /** Out of the panel, over the whole screen (the panel is a box of its own, and would keep it inside). */
    function overScreen(node: HTMLElement) {
        document.body.appendChild(node)
        node.focus()
        return { destroy() { node.remove() } }
    }
</script>

<div class="flex h-full flex-col" data-easy-side-assets>
    <div class="flex shrink-0 flex-col gap-2 border-b border-darkborderc p-2">
        <div class="flex items-center gap-1.5">
            <label class="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-darkborderc px-2.5 py-1.5 text-sm">
                <SearchIcon size={14} class="shrink-0 text-textcolor2" />
                <input class="min-w-0 flex-1 bg-transparent outline-none" type="search" placeholder="이름으로 찾기" aria-label="이미지를 이름으로 찾기" bind:value={typed} oninput={startOver} />
            </label>
            <button type="button" class="flex shrink-0 items-center gap-1 rounded-lg border border-darkborderc px-2.5 py-1.5 text-sm hover:border-borderc" title="작품의 이미지와 에셋을 넣고 지우는 곳(작품 탭의 이미지 · 에셋)으로 갑니다" data-easy-assets-edit onclick={onEdit}><PencilIcon size={14} />넣기 · 지우기</button>
        </div>
        {#if places.length > 1}
            <div class="flex flex-wrap gap-1" role="group" aria-label="어디에 든 것인지">
                <button type="button" class="easy-kind" class:is-on={!place} aria-pressed={!place} data-easy-assets-place="" onclick={() => choosePlace('')}>전체</button>
                {#each places as item (item.place)}
                    <button type="button" class="easy-kind" class:is-on={place === item.place} aria-pressed={place === item.place} data-easy-assets-place={item.place} onclick={() => choosePlace(item.place)}>{SIDE_SOURCE_NAMES[item.place]} {item.count}</button>
                {/each}
            </div>
        {/if}
        {#if counts.length > 1}
            <div class="flex flex-wrap gap-1" role="group" aria-label="종류">
                {#each counts as item (item.kind)}
                    <button type="button" class="easy-kind is-second" class:is-on={kind === item.kind} aria-pressed={kind === item.kind} data-easy-assets-kind={item.kind} onclick={() => choose(item.kind)}>{item.name} {item.count}</button>
                {/each}
            </div>
        {/if}
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto p-2" data-easy-assets-list bind:this={listBox}>
        {#if isClosedCard(bot)}
            <p class="p-3 text-sm text-textcolor2" data-easy-assets-closed>만든 사람이 속을 볼 수 없게 해 둔 작품이에요. 작품의 이미지는 여기에도 나오지 않아요.</p>
        {/if}
        {#if sources.length === 0}
            {#if !isClosedCard(bot)}<p class="p-3 text-sm text-textcolor2">볼 이미지가 없어요. 작품에 넣거나, 이미지가 든 모듈을 켜면 여기에 나와요.</p>{/if}
        {:else if foundCount === 0}
            <p class="p-3 text-sm text-textcolor2">그런 이름의 이미지가 없어요.</p>
        {:else if kind === 'picture'}
            {#each drawn as section, at (drawnKeys[at])}
                {#if section.opens}
                    <div class="easy-asset-source" data-easy-asset-source={section.source.id}>
                        {#if section.source.kind === 'module'}<span class="easy-asset-tag">모듈</span>{/if}
                        <h3 class="min-w-0">{section.source.name} <span class="font-normal text-textcolor2">{section.sourceTotal}</span></h3>
                        {#if canEdit(section.source.moduleId)}
                            <button type="button" aria-label="{section.source.name} 모듈 수정" title="모듈 수정" data-easy-asset-module-edit onclick={() => openEasyModuleEdit(section.source.moduleId ?? '')}><PencilIcon size={13} /></button>
                        {/if}
                    </div>
                {/if}
                {#if section.head || !section.alone}
                    <h4 class="easy-asset-head" data-easy-asset-head>{section.head || '그 밖'} <span class="font-normal text-textcolor2">{section.total}</span></h4>
                {/if}
                <div class="easy-asset-grid">
                    {#each section.items as item, index (item.asset.key)}
                        <button type="button" class="easy-asset" title={item.asset.name} aria-label={item.asset.name} data-easy-asset={item.asset.key} onclick={() => { large = section.from + index }}>
                            {#await getFileSrc(item.asset.path) then address}<img alt="" loading="lazy" use:preview={address} />{/await}
                            <span class="easy-asset-name">{item.label}</span>
                        </button>
                    {/each}
                </div>
            {/each}
        {:else}
            <ul class="flex flex-col gap-2">
                {#each rows.slice(0, limit) as { asset, source } (asset.key)}
                    <li class="flex flex-col gap-1.5 rounded-lg border border-darkborderc p-2 text-sm" data-easy-asset={asset.key}>
                        <span class="break-all">{asset.name}</span>
                        {#if source.kind === 'module'}<span class="text-xs text-textcolor2">모듈: {source.name}</span>{/if}
                        {#if kind !== 'other'}
                            {#await getFileSrc(asset.path) then address}
                                {#if kind === 'video'}
                                    <!-- svelte-ignore a11y_media_has_caption -->
                                    <video controls preload="none" class="w-full rounded-md" src={address}></video>
                                {:else}<audio controls preload="none" class="h-10 w-full" src={address}></audio>{/if}
                            {/await}
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}
        {#if limit < foundCount}
            {#key limit}<div class="h-6" use:onVisible={() => { limit = nextLimit(limit, foundCount) }}></div>{/key}
        {/if}
    </div>
</div>

{#if open}
    <div class="easy-asset-large" role="dialog" aria-modal="true" aria-label={open.asset.name} tabindex="-1" data-easy-asset-large={open.asset.key} use:overScreen>
        <button type="button" class="absolute inset-0 cursor-default" aria-label="닫기" tabindex="-1" onclick={() => { large = -1 }}></button>
        {#await getFileSrc(open.asset.path) then address}<img alt={open.asset.name} src={address} />{/await}
        <p class="easy-asset-full" data-easy-asset-full>{open.asset.name}<span class="block text-xs opacity-60">{open.source.kind === 'module' ? `모듈: ${open.source.name}` : open.source.name}</span></p>
        <div class="easy-asset-bar">
            <button type="button" aria-label="앞 그림" disabled={large === 0} data-easy-asset-turn="-1" onclick={() => turn(-1)}><ChevronLeftIcon size={20} /></button>
            <span class="min-w-0 flex-1 text-center text-sm opacity-60">{large + 1} / {inOrder.length}</span>
            <button type="button" aria-label="다음 그림" disabled={large >= inOrder.length - 1} data-easy-asset-turn="1" onclick={() => turn(1)}><ChevronRightIcon size={20} /></button>
            <button type="button" aria-label="닫기" data-easy-asset-close onclick={() => { large = -1 }}><XIcon size={20} /></button>
        </div>
    </div>
{/if}

<style>
    .easy-kind {
        border-radius: 999px;
        padding: 0.3rem 0.65rem;
        font-size: 0.75rem;
        color: var(--color-textcolor2);
    }
    .easy-kind.is-on {
        background: var(--color-primary);
        color: var(--color-accenttext);
    }
    /* 종류(그림 · 영상 · 소리)는 어디에 든 것인지 아래의 작은 갈래라서 덜 눈에 띄게 */
    .easy-kind.is-second {
        padding: 0.15rem 0.5rem;
    }
    .easy-kind.is-second.is-on {
        background: var(--color-selected);
        color: var(--color-textcolor);
    }
    /* 어디에 든 것인지: 줄을 그어 앞의 것과 나눈다 */
    .easy-asset-source {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        margin: 1.25rem 0 0.5rem;
        padding-top: 0.75rem;
        border-top: 1px solid var(--color-darkborderc);
        font-size: 0.9375rem;
        font-weight: 700;
        overflow-wrap: anywhere;
    }
    .easy-asset-source:first-child {
        margin-top: 0;
        padding-top: 0;
        border-top: 0;
    }
    .easy-asset-source button {
        display: grid;
        width: 1.75rem;
        height: 1.75rem;
        flex-shrink: 0;
        place-items: center;
        border-radius: 999px;
        color: var(--color-textcolor2);
    }
    .easy-asset-source button:hover {
        background: var(--color-selected);
        color: var(--color-textcolor);
    }
    .easy-asset-tag {
        flex-shrink: 0;
        padding: 0.05rem 0.45rem;
        border-radius: 999px;
        background: var(--color-selected);
        font-size: 0.6875rem;
        font-weight: 600;
    }
    .easy-asset-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
        gap: 0.5rem;
    }
    .easy-asset {
        display: flex;
        min-width: 0;
        flex-direction: column;
        gap: 0.25rem;
        font-size: 0.75rem;
        color: var(--color-textcolor2);
    }
    .easy-asset-head {
        margin: 0.75rem 0 0.4rem;
        font-size: 0.8125rem;
        font-weight: 600;
        overflow-wrap: anywhere;
    }
    .easy-asset-source + .easy-asset-head {
        margin-top: 0;
    }
    .easy-asset-name {
        display: -webkit-box;
        overflow: hidden;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 3;
        line-clamp: 3;
        overflow-wrap: anywhere;
        line-height: 1.3;
    }
    .easy-asset img {
        width: 100%;
        aspect-ratio: 1;
        border: 1px solid var(--color-darkborderc);
        border-radius: var(--risu-radius-lg);
        object-fit: cover;
        background: var(--color-darkbg);
    }
    .easy-asset:hover img,
    .easy-asset:focus-visible img {
        border-color: var(--color-primary);
    }
    .easy-asset-large {
        position: fixed;
        z-index: 60;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.75rem;
        padding: 1rem 1rem calc(1rem + env(safe-area-inset-bottom));
        outline: none;
        background: var(--color-media-bg);
        color: var(--color-media-text);
    }
    .easy-asset-large img {
        position: relative;
        min-height: 0;
        max-width: 100%;
        flex: 0 1 auto;
        object-fit: contain;
        pointer-events: none;
    }
    .easy-asset-full {
        position: relative;
        max-width: min(40rem, 100%);
        flex-shrink: 0;
        text-align: center;
        font-size: 0.875rem;
        overflow-wrap: anywhere;
    }
    .easy-asset-bar {
        position: relative;
        display: flex;
        width: min(32rem, 100%);
        flex-shrink: 0;
        align-items: center;
        gap: 0.5rem;
    }
    .easy-asset-bar button {
        display: grid;
        width: 2.5rem;
        height: 2.5rem;
        flex-shrink: 0;
        place-items: center;
        border: 1px solid color-mix(in srgb, var(--color-media-text) 25%, transparent);
        border-radius: 999px;
    }
    .easy-asset-bar button:disabled {
        opacity: 0.35;
    }
</style>
