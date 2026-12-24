<script lang="ts">
    // 방주: 모듈 수정.
    // RisuBard의 모듈 편집 화면(ModuleMenu)을 그대로 띄운다: 이름, 설명, 로어북, 정규식, 트리거, 그림까지 원래 화면과 같다.
    // 원래 화면과 똑같이 그 모듈을 바로 고친다(따로 "저장"이 없다. 고치는 대로 앱이 저장한다). 그래서 "취소"도 없다.
    // 보관 중인 모듈(껍데기)은 여기서 열지 않는다: 불러온 뒤에 고친다.
    //
    // (g47) 옆 창 안에서 열린다(EasyPanelPage). 좁으면 "큰 창으로"를 눌러 예전처럼 화면 가운데의 창으로 볼 수 있다.
    // 큰 창은 앱의 팝업 틀(ShDialog)이 아니라 간편 모드의 시트(EasySheet)다. 앱의 팝업 틀은 떠 있는 동안 자기 바깥의 클릭을 모두 막는데
    // (body에 pointer-events: none), 모듈 편집 화면이 여는 그림 뷰어("에셋 뷰어로 보기")는 그 바깥(앱의 맨 위)에 그려진다.
    // 그래서 팝업 틀 안에서 그림 뷰어를 열면 뷰어의 버튼도, 그림도, 스크롤도 먹지 않아 화면이 멈춘 것처럼 됐다.
    // 시트는 바깥을 막지 않는다(봇 편집 화면도 시트 안에서 뜬다). 창은 문서 맨 끝에 붙여 옆 창 위에 온다.
    import { untrack } from 'svelte'
    import { Maximize2Icon } from '@lucide/svelte'
    import EasyPanelPage from './EasyPanelPage.svelte'
    import EasySheet from './EasySheet.svelte'
    import ModuleMenu from 'src/lib/Setting/Pages/Module/ModuleMenu.svelte'
    import type { RisuModule } from 'src/ts/process/modules'
    import { DBState } from 'src/ts/stores.svelte'
    import { isKeptShell } from 'src/ts/easyMode/addons'
    import { easyModuleEdit } from 'src/ts/easyMode/state.svelte'

    interface Props {
        /** Where this one stands: in the side panel, or over the screen (the dock has one of each). */
        inPanel?: boolean
    }
    let { inPanel = false }: Props = $props()

    // the app's own module object (not a copy), exactly as the app's own editor is given it
    let editing = $state<RisuModule | null>(null)
    $effect(() => {
        const id = easyModuleEdit.wide === inPanel ? '' : easyModuleEdit.id
        const found = untrack(() => {
            const module = id ? (DBState.db.modules ?? []).find((item) => item.id === id) : undefined
            return module && !isKeptShell(module) ? module : null
        })
        editing = found
        if (id && !found) easyModuleEdit.id = ''
    })
    const title = $derived(`모듈 수정: ${editing?.name || '(이름 없음)'}`)
    function shut() {
        easyModuleEdit.id = ''
    }
    /** The window stands at the end of the page, over the side panel that opened it (whatever that panel is laid out in). */
    function atPageEnd(node: HTMLElement) {
        document.body.append(node)
        return { destroy() { node.remove() } }
    }
</script>

{#snippet editor()}
    <div class={inPanel ? 'p-3' : 'p-4'} data-easy-module-edit={inPanel ? 'panel' : 'window'}>
        <span class="sr-only" data-easy-module-edit-title>{title}</span>
        <p class="mb-3 text-xs leading-relaxed text-textcolor2">고친 내용은 바로 반영됩니다(RisuBard의 모듈 편집 화면 그대로입니다). 다 고쳤으면 {inPanel ? '뒤로 가면' : '닫으면'} 됩니다.</p>
        {#if editing}<ModuleMenu bind:currentModule={editing} />{/if}
    </div>
{/snippet}

{#if editing && inPanel}
    <EasyPanelPage {title} onBack={shut}>
        {#snippet actions()}
            <button type="button" class="flex h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs text-textcolor2 hover:bg-selected hover:text-textcolor" title="화면 가운데의 큰 창에서 고치기" data-easy-module-edit-wide onclick={() => { easyModuleEdit.wide = true }}><Maximize2Icon size={14} />큰 창으로</button>
        {/snippet}
        {@render editor()}
    </EasyPanelPage>
{:else if editing}
    <div use:atPageEnd data-easy-module-edit-window>
        <EasySheet {title} onClose={shut} wide>
            {@render editor()}
        </EasySheet>
    </div>
{/if}

<style>
    /* 옆 창에서는 탭 다섯이 한 줄에 다 들어가지 않는다: 뒤의 탭이 안 보이는 대신 두 줄로. */
    :global([data-easy-module-edit='panel'] [data-settings-section-tabs]) {
        flex-wrap: wrap;
        margin-bottom: 1rem;
        overflow: visible;
    }
    :global([data-easy-module-edit='panel'] [data-settings-section-tabs] button) {
        min-height: 2.25rem;
        padding: 0.4rem 0.7rem;
        font-size: 0.8125rem;
    }
</style>
