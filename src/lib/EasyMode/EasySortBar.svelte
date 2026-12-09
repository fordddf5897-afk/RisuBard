<script lang="ts" generics="T extends string">
    // 방주: 목록의 줄 세우기 버튼. 무엇으로 세울지 고르고, 위아래 버튼으로 순서를 뒤집는다.
    import { ArrowDownIcon, ArrowUpIcon } from '@lucide/svelte'

    interface Props {
        /** Names this bar for tests and screen readers, e.g. "tags". */
        name: string
        options: readonly { value: T; label: string }[]
        value: T
        flipped: boolean
        onChange: (value: T) => void
        onFlip: () => void
    }

    let { name, options, value, flipped, onChange, onFlip }: Props = $props()
</script>

<div class="flex flex-wrap items-center gap-1 text-xs" data-easy-sort={name}>
    <div class="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="정렬">
        {#each options as item (item.value)}
            <button type="button" role="radio" aria-checked={value === item.value} class="rounded-full px-2.5 py-1" class:bg-selected={value === item.value} class:text-textcolor={value === item.value} class:text-textcolor2={value !== item.value} data-easy-sort-by={item.value} onclick={() => onChange(item.value)}>
                {item.label}
            </button>
        {/each}
    </div>
    <button type="button" class="flex h-7 w-7 items-center justify-center rounded-full border border-darkborderc text-textcolor2 hover:border-borderc hover:text-textcolor" aria-pressed={flipped} aria-label="순서 뒤집기" title="순서 뒤집기" data-easy-sort-flip onclick={onFlip}>
        {#if flipped}<ArrowUpIcon size={14} />{:else}<ArrowDownIcon size={14} />{/if}
    </button>
</div>
