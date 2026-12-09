<script lang="ts">
    // 방주: 모듈 수정 팝업.
    // RisuBard의 모듈 편집 화면(ModuleMenu)을 팝업 안에 그대로 띄운다: 이름, 설명, 로어북, 정규식, 트리거, 그림까지 원래 화면과 같다.
    // 원래 화면과 똑같이 그 모듈을 바로 고친다(따로 "저장"이 없다. 고치는 대로 앱이 저장한다). 그래서 "취소"도 없다.
    // 보관 중인 모듈(껍데기)은 여기서 열지 않는다: 불러온 뒤에 고친다.
    import { untrack } from 'svelte'
    import ShDialog from 'src/lib/UI/GUI/ShDialog.svelte'
    import ModuleMenu from 'src/lib/Setting/Pages/Module/ModuleMenu.svelte'
    import type { RisuModule } from 'src/ts/process/modules'
    import { DBState } from 'src/ts/stores.svelte'
    import { isKeptShell } from 'src/ts/easyMode/addons'
    import { easyModuleEdit } from 'src/ts/easyMode/state.svelte'

    // the app's own module object (not a copy), exactly as the app's own editor is given it
    let editing = $state<RisuModule | null>(null)
    $effect(() => {
        const id = easyModuleEdit.id
        const found = untrack(() => {
            const module = id ? (DBState.db.modules ?? []).find((item) => item.id === id) : undefined
            return module && !isKeptShell(module) ? module : null
        })
        editing = found
        if (id && !found) easyModuleEdit.id = ''
    })
    function shut(open: boolean) {
        if (!open) easyModuleEdit.id = ''
    }
</script>

{#if editing}
    <ShDialog open={true} onOpenChange={shut} size="xl" tier="base" closeOnEscape={true} closeOnOutsideClick={false} ariaLabel="모듈 수정" closeAriaLabel="닫기" bodyClass="easy-module-edit-body">
        {#snippet title()}<span data-easy-module-edit-title>모듈 수정: {editing?.name || '(이름 없음)'}</span>{/snippet}
        {#snippet description()}고친 내용은 바로 반영됩니다(RisuBard의 모듈 편집 화면 그대로입니다). 다 고쳤으면 닫으면 됩니다.{/snippet}
        <div data-easy-module-edit>
            <ModuleMenu bind:currentModule={editing} />
        </div>
    </ShDialog>
{/if}

<style>
    :global(.easy-module-edit-body) {
        max-height: 70vh;
        overflow-y: auto;
        overscroll-behavior: contain;
    }
</style>
