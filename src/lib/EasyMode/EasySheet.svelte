<script lang="ts">
    // Full-screen panel on phones, a centered panel on wide screens. Hosts classic
    // editors (character settings, chat list) and easy-mode settings.
    import { onMount, type Snippet } from 'svelte'
    import { XIcon } from '@lucide/svelte'
    import { modalInFront } from 'src/ts/easyMode/inFront'

    interface Props {
        title: string
        onClose: () => void
        children: Snippet
        header?: Snippet
        wide?: boolean
    }

    let { title, onClose, children, header, wide = false }: Props = $props()

    // 방주: Esc는 맨 앞의 것만 닫는다. 이 창 위에 앱의 팝업이나 그림 뷰어가 떠 있으면 그것이 Esc를 받고, 이 창은 그대로 남는다.
    // (그쪽이 먼저 닫힌 뒤에 여기 차례가 오므로, 키가 눌리는 순간에 떠 있었는지를 적어 둔다.)
    let coveredAtKey = false
    function noteKey(event: KeyboardEvent) {
        if (event.key === 'Escape') coveredAtKey = modalInFront()
    }
    function onKeydown(event: KeyboardEvent) {
        // (while the lorebook editor is open the sheet is out of sight: Escape belongs to the editor)
        if (event.key === 'Escape' && !coveredAtKey && !behindEditor) onClose()
    }

    // 방주(g36): RisuBard의 로어북 편집기(작업공간)는 대화 칸 위에 붙어서 뜬다([data-lorebook-dock], 겹침 순서 35).
    // 기존 화면에서는 설정이 옆 창이라 가리지 않지만, 간편 모드의 이 창(겹침 순서 40)은 화면 가운데에 떠서 편집기를 덮었다.
    // 편집기가 떠 있는 동안에는 이 창을 숨긴다. 없애지는 않는다: 편집기를 연 쪽(창 안의 로어북 설정)이 살아 있어야 편집기도 살아 있고,
    // 편집기를 닫으면 보던 탭 그대로 다시 나온다.
    // (작품 화면에서 열면 편집기가 붙을 대화 칸이 없어서 편집기가 이 창 안에 그려진다. 그때는 숨기지 않는다: 숨기면 편집기도 같이 사라진다.)
    let behindEditor = $state(false)
    let root: HTMLElement | null = $state(null)
    onMount(() => {
        const look = () => {
            const editor = document.querySelector('[data-lorebook-dock]')
            behindEditor = Boolean(editor && root && !root.contains(editor))
        }
        // The editor is put into whichever host for it comes first on the page (the app's, or the easy chat's), so the whole page
        // is watched for it coming and going. Only while this sheet is open, and only for elements being added or removed.
        const watcher = new MutationObserver(look)
        watcher.observe(document.body, { childList: true, subtree: true })
        look()
        return () => watcher.disconnect()
    })
</script>

<svelte:window onkeydowncapture={noteKey} onkeydown={onKeydown} />

<div class="fixed inset-0 z-40 flex items-stretch justify-center bg-overlay/60 md:items-center md:p-6" class:hidden={behindEditor} bind:this={root} role="presentation" data-easy-sheet data-easy-sheet-behind-editor={behindEditor ? '' : undefined}>
    <button type="button" class="absolute inset-0 hidden cursor-default md:block" aria-label="닫기" onclick={onClose}></button>
    <div
        class="relative flex h-full w-full flex-col overflow-hidden bg-bgcolor text-textcolor md:h-[min(56rem,92vh)] md:rounded-2xl md:border md:border-darkborderc md:shadow-xl"
        class:md:max-w-3xl={!wide}
        class:md:max-w-5xl={wide}
        role="dialog"
        aria-modal="true"
        aria-label={title}
    >
        <header class="flex h-14 shrink-0 items-center gap-2 border-b border-darkborderc px-3">
            <button type="button" class="flex h-10 w-10 items-center justify-center rounded-full hover:bg-selected" aria-label="닫기" onclick={onClose}>
                <XIcon size={20} />
            </button>
            <h2 class="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
        </header>
        {#if header}
            <div class="shrink-0 border-b border-darkborderc">{@render header()}</div>
        {/if}
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {@render children()}
        </div>
    </div>
</div>
