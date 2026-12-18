<script lang="ts">
    // 방주: AI 도우미에 쓸 모델 고르기. 규칙은 src/ts/easyMode/helperModel.ts.
    //   here=false: 기본값을 고른다(간편 설정. 이 기기에 기억한다).
    //   here=true : 그 자리에서만 다른 모델로 바꾼다(AI 소개 상자의 맨 앞. 앱을 새로 열면 기본값으로 돌아간다).
    // 모델 프리셋 자체(어느 모델, API 키)는 건드리지 않는다. 어느 프리셋으로 보낼지만 정한다.
    import { easyHelper, easyPrefs, saveEasyPrefs } from 'src/ts/easyMode/state.svelte'
    import { helperLine } from 'src/ts/easyMode/helperModel'
    import { helperDefaultNow, helperNow, helperOptionsNow, lockNow } from 'src/ts/easyMode/helperModelNow'

    interface Props {
        here?: boolean
        /** Show the "쓰는 모델: …" line under the picker. */
        showLine?: boolean
    }
    let { here = false, showLine = false }: Props = $props()

    const options = $derived(helperOptionsNow(here))
    const value = $derived(here ? easyHelper.here : easyPrefs.helperModel)
    // the line under the picker of the default tells the default alone (not what was chosen on the spot elsewhere)
    const now = $derived(here ? helperNow() : helperDefaultNow())
    const locked = $derived(lockNow() === 'legacy')
    // a kept choice that is no longer among the choices is shown as such, not as the first line
    const known = $derived(options.some((option) => option.value === value))

    function choose(next: string) {
        if (here) { easyHelper.here = next; return }
        easyPrefs.helperModel = next
        saveEasyPrefs()
    }
</script>

<div class="min-w-0" data-easy-helper-model={here ? 'here' : 'default'}>
    {#if locked}
        <p class="text-xs leading-relaxed text-textcolor2" data-easy-helper-locked>앱이 "레거시 모델 모드 고정"이라 모델 프리셋을 쓰지 않습니다. 앱의 보조 모델로 보냅니다.</p>
    {:else}
        <label class="flex min-w-0 flex-wrap items-center gap-2 text-xs">
            <span class="shrink-0 font-medium text-textcolor">{here ? '모델' : '기본 모델'}</span>
            <select class="min-w-[min(9rem,100%)] max-w-full flex-1 rounded-md border border-darkborderc bg-bgcolor px-2 py-1.5 text-xs text-textcolor" data-easy-helper-select
                value={known ? value : '__gone__'} onchange={(event) => choose(event.currentTarget.value === '__gone__' ? '' : event.currentTarget.value)}>
                {#if !known}<option value="__gone__">(없어진 모델 프리셋)</option>{/if}
                {#each options as option (option.value)}
                    <option value={option.value}>{option.label}</option>
                {/each}
            </select>
        </label>
    {/if}
    {#if showLine}
        <p class="mt-1 text-xs leading-relaxed" class:text-textcolor2={now.kind !== 'none'} class:text-red-400={now.kind === 'none'} data-easy-helper-line>{helperLine(now)}</p>
    {/if}
</div>
