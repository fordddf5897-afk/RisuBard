<script lang="ts">
    // Resolves a RisuAI asset path (character cover, persona icon) to a URL.
    import { getCharImage } from 'src/ts/characters'
    import { smallCoverUrl } from 'src/ts/easyMode/smallCover'

    interface Props {
        src: string | undefined
        alt?: string
        /** Letter shown while loading or when there is no image. */
        fallback?: string
        className?: string
        /**
         * 방주(E2): ask the server for a small copy of the picture instead of the original.
         * For lists of many covers. When the server cannot give one, the original is used as before.
         */
        small?: boolean
    }

    let { src, alt = '', fallback = '', className = '', small = false }: Props = $props()
    let url = $state<string | null>(null)
    // The original's address, kept while the small copy is tried.
    let original = $state<string | null>(null)

    $effect(() => {
        const source = src
        url = null
        original = null
        if (!source) return
        let alive = true
        getCharImage(source, 'plain').then((resolved) => {
            if (!alive) return
            const smallUrl = small ? smallCoverUrl(resolved) : null
            original = smallUrl ? resolved : null
            url = smallUrl ?? resolved
        }).catch(() => {
            if (alive) url = null
        })
        return () => { alive = false }
    })

    function useOriginal() {
        if (!original) return
        url = original
        original = null
    }
</script>

{#if url}
    <img src={url} {alt} class={className} loading="lazy" decoding="async" draggable="false" onerror={useOriginal} data-easy-image={original ? 'small' : 'original'} />
{:else}
    <div class="{className} flex items-center justify-center bg-selected text-textcolor2 font-semibold select-none" aria-hidden="true">
        <span>{fallback.slice(0, 1)}</span>
    </div>
{/if}
