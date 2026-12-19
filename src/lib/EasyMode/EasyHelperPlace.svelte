<script lang="ts">
    // 방주(g37): RisuBard의 화면 하나(페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오의 번역 · 로어 분석)에서 쓸 모델 고르기.
    // 규칙은 src/ts/easyMode/helperModel.ts의 "RisuBard의 화면들". 고른 것은 화면마다 따로, 이 기기에 기억한다.
    // 고르지 않으면 AI 도우미 기본값을 따르고, 기본값도 없으면 이 화면은 전과 똑같이(열려 있는 채팅의 주 모델) 보낸다.
    // 모델 프리셋 자체(어느 모델, API 키)와 모델에 가는 글은 건드리지 않는다. 어느 모델이 받는지만 정한다.
    //
    // 이 파일은 RisuBard의 화면이 불러오므로 앱의 큰 부분을 끌어오지 않는다: 아는 것은 전부 helperPlaceLink.ts를 통해 받는다
    // (까닭은 그 파일에). 그 길이 걸려 있지 않으면 아무것도 그리지 않는다 — 그때 화면은 전과 똑같이 움직인다.
    import { placeLine, type HelperPlace } from 'src/ts/easyMode/helperModel'
    import { placeLink } from 'src/ts/easyMode/helperPlaceLink'

    interface Props {
        place: HelperPlace
        /** While the screen is busy with a request the choice cannot be changed. */
        disabled?: boolean
    }
    let { place, disabled = false }: Props = $props()

    const link = placeLink()
    const options = $derived(link ? link.options() : [])
    const value = $derived(link ? link.chosen(place) : '')
    const now = $derived(link ? link.now(place) : null)
    // a kept choice that is no longer among the choices is shown as such, not as the first line
    const shown = $derived(options.some((option) => option.value === value) ? value : '__gone__')
</script>

{#if link && now}
    <div class="min-w-0 rounded-md border border-darkborderc bg-darkbg/60 px-3 py-2" style="grid-column: 1 / -1" data-easy-helper-place={place}>
        <label class="flex min-w-0 flex-wrap items-center gap-2 text-xs">
            <span class="shrink-0 font-medium text-textcolor">이 화면에 쓸 모델</span>
            <select class="min-w-[min(9rem,100%)] max-w-full flex-1 rounded-md border border-darkborderc bg-bgcolor px-2 py-1.5 text-xs text-textcolor disabled:opacity-60" data-easy-helper-place-select
                value={shown} {disabled} onchange={(event) => link.choose(place, event.currentTarget.value === '__gone__' ? '' : event.currentTarget.value)}>
                {#if shown === '__gone__'}<option value="__gone__">(지금은 쓸 수 없는 모델)</option>{/if}
                {#each options as option (option.value)}
                    <option value={option.value}>{option.label}</option>
                {/each}
            </select>
        </label>
        <p class="mt-1 break-words text-xs leading-relaxed" class:text-textcolor2={now.kind !== 'gone'} class:text-draculared={now.kind === 'gone'} role={now.kind === 'gone' ? 'alert' : undefined} data-easy-helper-place-line>{placeLine(now)}</p>
    </div>
{/if}
