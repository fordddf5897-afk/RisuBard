<script lang="ts">
    // 방주(g47): 옆 창 안에서 한 겹 들어간 자리(모듈 수정, 플러그인의 설정 · 권한). 전에는 팝업으로 떴다.
    //   목록을 덮고 열리고, 뒤로(←, Esc) 가면 목록이 보던 자리 그대로 있다. 옆 창과 같은 폭이라, 넓게 보려면 옆 창을 끌어 넓힌다.
    import { untrack, type Snippet } from 'svelte'
    import { ArrowLeftIcon } from '@lucide/svelte'
    import { modalInFront } from 'src/ts/easyMode/inFront'

    interface Props {
        title: string
        onBack: () => void
        /** Buttons at the end of the head. */
        actions?: Snippet
        children: Snippet
    }
    let { title, onBack, actions, children }: Props = $props()

    // Esc goes one step back, not further: the panel must not take the same key. A popup in front of it takes the key first
    // (whether there was one is noted at the very start of the press: by the end of it the popup is gone).
    $effect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || modalInFront() || document.querySelector('[data-easy-asset-large], [data-lorebook-dock]')) return
            event.stopPropagation()
            untrack(onBack)
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    })
    function takeFocus(node: HTMLElement) { node.focus({ preventScroll: true }) }
</script>

<div class="absolute inset-0 z-[4] flex flex-col bg-bgcolor text-textcolor outline-hidden" role="region" aria-label={title} tabindex="-1" data-easy-panel-page use:takeFocus>
    <header class="flex h-14 shrink-0 items-center gap-1 border-b border-darkborderc px-2">
        <button type="button" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-selected" aria-label="뒤로" title="목록으로 돌아가기" data-easy-panel-back onclick={onBack}><ArrowLeftIcon size={18} /></button>
        <h2 class="min-w-0 flex-1 truncate text-sm font-semibold" {title}>{title}</h2>
        {@render actions?.()}
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain" style:padding-bottom="env(safe-area-inset-bottom)">
        {@render children()}
    </div>
</div>
