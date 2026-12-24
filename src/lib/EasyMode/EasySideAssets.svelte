<script lang="ts">
    // 방주(g44): 옆 창의 "작품" 탭 → "추가 에셋". 봇에 든 그림·영상·소리를 대화 옆에서 바로 본다(보기만 한다. 넣고 지우는 곳은 "이미지 · 에셋").
    //   늘어놓을 때는 서버가 줄여 둔 작은 그림을 받고(previews.ts), 누르면 원본을 크게 보여 준다. 화면에 들어온 만큼만 조금씩 그린다.
    import { ChevronLeftIcon, ChevronRightIcon, PencilIcon, SearchIcon, XIcon } from '@lucide/svelte'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import { preview } from 'src/ts/easyMode/previews'
    import { findSideAssets, sideAssetCounts, sideAssets, type SideAsset, type SideAssetKind } from 'src/ts/easyMode/sideAssets'
    import { LIST_PAGE, nextLimit, onVisible } from 'src/ts/easyMode/visible'

    interface Props {
        /** The bot's `additionalAssets`. */
        assets: unknown
        onEdit: () => void
    }
    let { assets, onEdit }: Props = $props()

    const all = $derived(sideAssets(assets))
    const counts = $derived(sideAssetCounts(all))
    let picked = $state<SideAssetKind | ''>('')
    const kind = $derived(counts.some((item) => item.kind === picked) ? picked as SideAssetKind : counts[0]?.kind ?? 'picture')
    let typed = $state('')
    const found = $derived(findSideAssets(all, kind, typed))
    let limit = $state(LIST_PAGE)
    const shown = $derived(found.slice(0, limit))
    /** The place in `found` of the picture that is open large; -1: none. */
    let large = $state(-1)
    const open = $derived(large >= 0 ? found[large] ?? null : null)

    function choose(next: SideAssetKind) { picked = next; limit = LIST_PAGE; large = -1 }
    function turn(step: -1 | 1) { if (found[large + step]) large += step }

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
                <input class="min-w-0 flex-1 bg-transparent outline-none" type="search" placeholder="이름으로 찾기" aria-label="추가 에셋을 이름으로 찾기" bind:value={typed} oninput={() => { limit = LIST_PAGE }} />
            </label>
            <button type="button" class="flex shrink-0 items-center gap-1 rounded-lg border border-darkborderc px-2.5 py-1.5 text-sm hover:border-borderc" data-easy-assets-edit onclick={onEdit}><PencilIcon size={14} />넣기 · 지우기</button>
        </div>
        {#if counts.length > 0}
            <div class="flex flex-wrap gap-1" role="group" aria-label="종류">
                {#each counts as item (item.kind)}
                    <button type="button" class="easy-kind" class:is-on={kind === item.kind} aria-pressed={kind === item.kind} data-easy-assets-kind={item.kind} onclick={() => choose(item.kind)}>{item.name} {item.count}</button>
                {/each}
            </div>
        {/if}
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto p-2">
        {#if all.length === 0}
            <p class="p-3 text-sm text-textcolor2">이 작품에는 추가 에셋이 없어요.</p>
        {:else if found.length === 0}
            <p class="p-3 text-sm text-textcolor2">그런 이름의 에셋이 없어요.</p>
        {:else if kind === 'picture'}
            <div class="easy-asset-grid">
                {#each shown as asset, index (asset.at)}
                    <button type="button" class="easy-asset" title={asset.name} data-easy-asset={asset.at} onclick={() => { large = index }}>
                        {#await getFileSrc(asset.path) then address}<img alt="" loading="lazy" use:preview={address} />{/await}
                        <span class="truncate">{asset.name}</span>
                    </button>
                {/each}
            </div>
        {:else}
            <ul class="flex flex-col gap-2">
                {#each shown as asset (asset.at)}
                    <li class="flex flex-col gap-1.5 rounded-lg border border-darkborderc p-2 text-sm" data-easy-asset={asset.at}>
                        <span class="break-all">{asset.name}</span>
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
        {#if shown.length < found.length}
            {#key limit}<div class="h-6" use:onVisible={() => { limit = nextLimit(limit, found.length) }}></div>{/key}
        {/if}
    </div>
</div>

{#if open}
    <div class="easy-asset-large" role="dialog" aria-modal="true" aria-label={open.name} tabindex="-1" data-easy-asset-large={open.at} use:overScreen>
        <button type="button" class="absolute inset-0 cursor-default" aria-label="닫기" tabindex="-1" onclick={() => { large = -1 }}></button>
        {#await getFileSrc(open.path) then address}<img alt={open.name} src={address} />{/await}
        <div class="easy-asset-bar">
            <button type="button" aria-label="앞 그림" disabled={large === 0} data-easy-asset-turn="-1" onclick={() => turn(-1)}><ChevronLeftIcon size={20} /></button>
            <span class="min-w-0 flex-1 truncate text-center text-sm">{open.name} <span class="opacity-60">{large + 1} / {found.length}</span></span>
            <button type="button" aria-label="다음 그림" disabled={large >= found.length - 1} data-easy-asset-turn="1" onclick={() => turn(1)}><ChevronRightIcon size={20} /></button>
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
