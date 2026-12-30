<script lang="ts" module>
    /** How many of these were made: the names of the boxes to choose from are told apart by it. */
    let boxes = 0
</script>

<script lang="ts">
    // 방주(g50): 상태창 하나를 대화에 그려진 모양 그대로 보여 준다. 받은 것은 RisuBard가 이미 걸러서 대화에 그린 글의 사본이다.
    //   같은 것이 화면에 둘(대화 안, 여기)이라 서로 얽히는 것만 떼어 놓는다: 고르는 칸의 묶음 이름, 이름표가 가리키는 칸, 소리와 영상.
    //   작품이 넣은 버튼은 대화 안에 있는 진짜 버튼을 대신 눌러 준다(onButton).
    import { DBState } from 'src/ts/stores.svelte'
    import { ColorSchemeTypeStore } from 'src/ts/gui/colorscheme'

    interface Props {
        html: string
        /** The nth button of the status window was pressed. Without it, buttons do nothing here. */
        onButton?: (order: number) => void
    }
    let { html, onButton }: Props = $props()

    /** One that floats over the screen takes no room of its own, and this box would be flat: here it stands like the rest. */
    function stand(node: HTMLElement, depth = 0) {
        for (const part of node.children) {
            if (!(part instanceof HTMLElement) || part.tagName === 'STYLE') continue
            if (['fixed', 'absolute'].includes(getComputedStyle(part).position)) for (const [name, value] of [['position', 'relative'], ['inset', 'auto'], ['transform', 'none']]) part.style.setProperty(name, value, 'important')
            if (depth < 3 && part.offsetHeight < 8) stand(part, depth + 1)
        }
    }
    function fill(node: HTMLElement, first: string) {
        const own = `~bangju${++boxes}`
        const update = (next: string) => {
            // Made ready in a document of its own: put on the page first, a chosen box would take the choice from the one of the same name in the chat at once.
            const made = document.implementation.createHTMLDocument('').createElement('div')
            made.innerHTML = next
            for (const radio of made.querySelectorAll('input[type="radio" i][name]')) radio.setAttribute('name', `${radio.getAttribute('name')}${own}`)
            for (const loud of made.querySelectorAll('audio, video, iframe, script')) loud.remove()
            // (one the work keeps folded: here it is there to be seen)
            for (const folded of made.querySelectorAll(':scope > details')) folded.setAttribute('open', '')
            node.replaceChildren(...made.childNodes)
            if (node.offsetHeight < 8) stand(node)
        }
        update(first)
        return { update }
    }
    function onclick(event: MouseEvent & { currentTarget: HTMLElement }) {
        const box = event.currentTarget
        const target = event.target instanceof Element ? event.target : null
        const button = target?.closest('[risu-btn], [risu-trigger]')
        if (button) {
            event.preventDefault()
            onButton?.([...box.querySelectorAll('[risu-btn], [risu-trigger]')].indexOf(button))
            return
        }
        // (a label finds its box by an id, and the first with that id on the page is the one in the chat)
        const label = target?.closest('label')
        if (!label?.htmlFor || target?.closest('input, select, textarea')) return
        event.preventDefault()
        box.querySelector<HTMLElement>(`#${CSS.escape(label.htmlFor)}`)?.click()
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="easy-status-box chattext prose" class:prose-invert={$ColorSchemeTypeStore === 'dark'} data-easy-status-box use:fill={html} {onclick} onsubmit={(event) => event.preventDefault()}
    style:font-size="{0.875 * (DBState.db.zoomsize / 100)}rem" style:line-height="{(DBState.db.lineHeight ?? 1.25) * (DBState.db.zoomsize / 100)}rem"></div>

<style>
    .easy-status-box {
        /* 화면에 고정해 띄우는 상태창도 이 칸 안에 머문다 */
        contain: layout;
        max-width: none;
        overflow-x: auto;
        overflow-wrap: anywhere;
    }
    .easy-status-box > :global(:first-child) {
        margin-top: 0;
    }
</style>
