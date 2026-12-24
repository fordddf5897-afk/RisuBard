<script lang="ts">
    // 방주(g48): 권한 한 줄 — 이름, 허용 · 묻기 · 막기, 설명. 플러그인 하나의 화면(EasyPluginEdit)과 여러 개를 한꺼번에 정하는 화면(EasyPluginPermissions)이 같이 쓴다.
    import type { Snippet } from 'svelte'
    import { CHOICE_NAMES, type PermissionChoice, type PermissionKind } from 'src/ts/easyMode/pluginPermissions'

    interface Props {
        item: PermissionKind
        /** What is chosen now; 'mixed': not the same for all, so none of the three is marked. */
        now: PermissionChoice | 'mixed'
        disabled?: boolean
        onChoose: (choice: PermissionChoice) => void
        /** The line under the description. */
        children?: Snippet
    }
    let { item, now, disabled = false, onChoose, children }: Props = $props()
    const CHOICES: PermissionChoice[] = ['allow', 'ask', 'block']
</script>

<li class="border-b border-darkborderc py-2.5 last:border-b-0" data-easy-permission={item.kind} data-easy-permission-now={now}>
    <div class="flex items-center gap-2">
        <span class="min-w-0 flex-1 text-sm font-semibold">{item.name}</span>
        <div class="flex shrink-0 rounded-full bg-darkbg p-0.5 text-xs" role="group" aria-label={item.name}>
            {#each CHOICES as choice}
                <button type="button" class="rounded-full px-2.5 py-1" class:is-block={choice === 'block'} class:is-picked={now === choice} aria-pressed={now === choice}
                    {disabled} data-easy-permission-choice={choice} onclick={() => onChoose(choice)}>{CHOICE_NAMES[choice]}</button>
            {/each}
        </div>
    </div>
    <p class="mt-1 text-xs leading-relaxed text-textcolor2">{item.what}</p>
    {@render children?.()}
</li>

<style>
    .is-picked {
        background: var(--color-primary);
        color: var(--color-accenttext);
        font-weight: 600;
    }
    .is-picked.is-block {
        background: var(--color-danger-bg);
        color: var(--color-draculared);
    }
</style>
