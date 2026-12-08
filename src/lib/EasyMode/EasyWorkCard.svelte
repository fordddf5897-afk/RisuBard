<script lang="ts">
    import type { EasyWork } from 'src/ts/easyMode/works'
    import { formatPreviewTime } from 'src/ts/risubard/chatPreviewText'
    import EasyImage from './EasyImage.svelte'

    interface Props {
        work: EasyWork
        onOpen: (work: EasyWork) => void
        /** 방주: 카드 크기. 작게(s)는 그림과 이름만 보인다. */
        size?: 's' | 'm' | 'l'
        /** 방주: 고르는 중(보관함으로 옮길 작품 고르기)이면 누를 때 열지 않고 고른다. */
        picking?: boolean
        picked?: boolean
    }

    let { work, onOpen, size = 'm', picking = false, picked = false }: Props = $props()
</script>

<button
    type="button"
    class="group flex min-w-0 flex-col text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-xl"
    data-easy-work-card={work.chaId}
    data-easy-card-size={size}
    aria-pressed={picking ? picked : undefined}
    onclick={() => onOpen(work)}
>
    <div class="relative aspect-[3/4] w-full overflow-hidden rounded-xl border bg-darkbg" class:border-darkborderc={!picked} class:border-primary={picked} class:ring-2={picked} class:ring-primary={picked}>
        <EasyImage
            src={work.image}
            alt={work.name}
            fallback={work.name}
            className="h-full w-full object-cover text-4xl transition-transform duration-300 group-hover:scale-[1.03]"
            small
        />
        {#if picking}
            <span class="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold" class:border-primary={picked} class:bg-primary={picked} class:text-accenttext={picked} class:border-textcolor2={!picked} class:bg-darkbg={!picked} data-easy-card-picked={picked ? '1' : '0'} aria-hidden="true">{picked ? '✓' : ''}</span>
        {/if}
        {#if work.siteBased && size !== 's'}
            <span class="absolute left-2 top-2 rounded-full bg-darkbg/85 px-2 py-0.5 text-[11px] text-textcolor backdrop-blur-sm" data-easy-site-badge>사이트 기반</span>
        {/if}
        {#if work.lastInteraction > 0 && size !== 's'}
            <span class="absolute bottom-2 left-2 rounded-full bg-darkbg/85 px-2 py-0.5 text-[11px] text-textcolor backdrop-blur-sm">
                {formatPreviewTime(work.lastInteraction)} 대화
            </span>
        {/if}
    </div>
    <div class="min-w-0 px-0.5" class:mt-2={size !== 's'} class:mt-1={size === 's'}>
        <p class="truncate font-semibold text-textcolor" class:text-sm={size === 'm'} class:text-xs={size === 's'} class:text-base={size === 'l'} title={work.name}>{work.name}</p>
        {#if size === 's'}
            <!-- 작게: 그림과 이름만 -->
        {:else}
        {#if work.alias}
            <p class="truncate text-xs leading-snug text-textcolor2" data-easy-card-alias title="번역 이름">{work.alias}</p>
        {/if}
        {#if work.makers.realm || work.makers.community}
            <p class="truncate text-[11px] leading-snug text-textcolor2" data-easy-card-makers>{[work.makers.realm, work.makers.community].filter(Boolean).join(' · ')}</p>
        {/if}
        {#if work.subtitle}
            <p class="line-clamp-2 text-xs leading-snug text-textcolor2">{work.subtitle}</p>
        {/if}
        {#if work.tags.length}
            <div class="mt-1 flex flex-wrap gap-1 overflow-hidden" style:max-height="1.4rem">
                {#each work.tags.slice(0, 3) as tag (tag)}
                    <span class="truncate rounded-full bg-darkbutton px-1.5 text-[11px] leading-5 text-textcolor2">#{tag}</span>
                {/each}
            </div>
        {/if}
        {/if}
    </div>
</button>
