<script lang="ts">
    // 방주(g47): 플러그인의 설정 · 권한(옆 창 안에서 열린다).
    //   권한: RisuBard가 플러그인에게 묻는 여덟 가지를 하나씩 "허용 · 묻기 · 막기"로 정해 둔다(pluginPermissions.ts).
    //   설정값: RisuBard의 플러그인 설정(PluginSettings)에 있는 칸들과 같은 값을 같은 모양으로 고친다. 고치는 대로 앱이 저장한다.
    import { onMount } from 'svelte'
    import EasyPanelPage from './EasyPanelPage.svelte'
    import CheckInput from 'src/lib/UI/GUI/CheckInput.svelte'
    import NumberInput from 'src/lib/UI/GUI/NumberInput.svelte'
    import OptionInput from 'src/lib/UI/GUI/OptionInput.svelte'
    import SelectInput from 'src/lib/UI/GUI/SelectInput.svelte'
    import TextAreaInput from 'src/lib/UI/GUI/TextAreaInput.svelte'
    import TextInput from 'src/lib/UI/GUI/TextInput.svelte'
    import { language } from 'src/lang'
    import { notifyError } from 'src/ts/alert'
    import { hasher } from 'src/ts/parser/parser.svelte'
    import type { PluginPermission, PluginPermissionState } from 'src/ts/plugins/apiV3/pluginPermissionCache'
    import { readPersistentJson } from 'src/ts/storage/persistentKv'
    import { DBState } from 'src/ts/stores.svelte'
    import { restartPlugins } from 'src/ts/easyMode/addonsApply'
    import { choiceAt, kindOf, kindsUsed, PERIOD_MS, standing, type PermissionChoice, type PermissionKind } from 'src/ts/easyMode/pluginPermissions'
    import { choosePermission, loadChoices, permissionChoices } from 'src/ts/easyMode/pluginPermissionsKept.svelte'
    import { easyPluginEdit } from 'src/ts/easyMode/state.svelte'

    const index = $derived((DBState.db.plugins ?? []).findIndex((item) => item.name === easyPluginEdit.name))
    const plugin = $derived(index >= 0 ? DBState.db.plugins[index] : null)
    const title = $derived(plugin?.displayName || plugin?.name || '')
    function shut() { easyPluginEdit.name = '' }
    $effect(() => { if (easyPluginEdit.name && !plugin) shut() })

    // ---- 권한 ----
    const asks = $derived(plugin?.version === '3.0')
    let code = $state('')
    /** What the app itself remembers of its own questions (read only). */
    let app = $state<PluginPermissionState['cache']>([])
    let clock = $state(Date.now())
    async function look() {
        clock = Date.now()
        try { app = (await readPersistentJson<PluginPermissionState>('cache/plugin-permissions/state.json'))?.cache ?? [] } catch { app = [] }
    }
    $effect(() => {
        const script = plugin?.script ?? ''
        let on = true
        void hasher(new TextEncoder().encode(script)).then((hash) => { if (on) code = hash })
        return () => { on = false }
    })
    onMount(() => {
        void loadChoices(true)
        void look()
        // (a question may be answered while this is open)
        const timer = setInterval(() => { void look() }, 5000)
        return () => clearInterval(timer)
    })
    function appMemory(kind: PluginPermission): { granted?: boolean; until?: number } | undefined {
        const granted = app.find(([key]) => key === `${code}_${kind}`)?.[1]
        if (typeof granted !== 'boolean') return undefined
        const at = app.find(([key]) => key === `${code}_${kind}_lastGrantTime`)?.[1]
        return { granted, ...(kindOf(kind)?.periodic ? { until: typeof at === 'number' ? at + PERIOD_MS : 0 } : {}) }
    }
    const kinds = $derived(kindsUsed(plugin?.script ?? '', Object.keys(permissionChoices.all[plugin?.name ?? ''] ?? {}) as PluginPermission[]))
    const chosen = (kind: PluginPermission): PermissionChoice => choiceAt(permissionChoices.all, plugin?.name ?? '', kind)?.choice ?? 'ask'
    const refused = (kind: PluginPermission) => permissionChoices.refused.includes(`${plugin?.name}\n${kind}\n${code}`)
    async function choose(items: readonly PermissionKind[], choice: PermissionChoice) {
        if (!plugin || !code) return
        const name = plugin.name
        try { for (const item of items) await choosePermission(name, item.kind, choice, code) }
        catch { notifyError('권한을 적지 못했습니다. 앱을 다시 열기 전까지만 듣습니다.') }
        // 한 번 건네받아 계속 쥐고 있는 것(앱 화면, 주고받는 글)은 플러그인을 다시 띄워야 정말 거두거나 줄 수 있다
        if (plugin?.enabled && items.some((item) => item.held)) restartPlugins()
        clock = Date.now()
    }
    const CHOICES: { value: PermissionChoice; name: string }[] = [{ value: 'allow', name: '허용' }, { value: 'ask', name: '묻기' }, { value: 'block', name: '막기' }]

    // ---- 설정값 ----
    const settings = $derived(Object.keys(plugin?.arguments ?? {}).filter((name) => !name.startsWith('hidden_')))
    const options = (text: string) => text.split(',').map((item) => ({ name: item.split('|').at(0) ?? '', value: item.split('|').at(-1) ?? '' }))
</script>

{#snippet permission(item: PermissionKind)}
    <li class="border-b border-darkborderc py-2.5 last:border-b-0" data-easy-permission={item.kind} data-easy-permission-now={chosen(item.kind)}>
        <div class="flex items-center gap-2">
            <span class="min-w-0 flex-1 text-sm font-semibold">{item.name}</span>
            <div class="flex shrink-0 rounded-full bg-darkbg p-0.5 text-xs" role="group" aria-label={item.name}>
                {#each CHOICES as choice (choice.value)}
                    <button type="button" class="rounded-full px-2.5 py-1" class:is-block={choice.value === 'block'} class:is-picked={chosen(item.kind) === choice.value} aria-pressed={chosen(item.kind) === choice.value}
                        disabled={!code} data-easy-permission-choice={choice.value} onclick={() => choose([item], choice.value)}>{choice.name}</button>
                {/each}
            </div>
        </div>
        <p class="mt-1 text-xs leading-relaxed text-textcolor2">{item.what}</p>
        <p class="mt-0.5 text-xs leading-relaxed" data-easy-permission-standing>{standing(choiceAt(permissionChoices.all, plugin?.name ?? '', item.kind), code, clock, appMemory(item.kind), refused(item.kind))}</p>
    </li>
{/snippet}

{#if plugin}
    <EasyPanelPage title={`플러그인: ${title}`} onBack={shut}>
        <div class="flex flex-col gap-6 p-3" data-easy-plugin-edit={plugin.name}>
            <section aria-labelledby="easy-plugin-permissions">
                <h3 id="easy-plugin-permissions" class="text-sm font-bold">권한</h3>
                {#if asks}
                    <p class="mt-1 text-xs leading-relaxed text-textcolor2">
                        허용은 묻지 않고 쓰게 하고, 막기는 묻지 않고 못 쓰게 합니다. 묻기는 원래대로 앱이 물어봅니다(대부분 3일마다).
                        플러그인이 업데이트되면 허용해 둔 것도 한 번은 다시 묻습니다. 만든 사람을 믿을 수 있는 플러그인만 허용해 주세요.
                    </p>
                    <div class="mt-2 flex flex-wrap gap-2">
                        <button type="button" class="easy-plugin-all" disabled={!code || !kinds.used.length} data-easy-permission-all="allow" onclick={() => choose(kinds.used, 'allow')}>아래를 모두 허용</button>
                        <button type="button" class="easy-plugin-all" disabled={!code || !kinds.used.length} data-easy-permission-all="ask" onclick={() => choose(kinds.used, 'ask')}>모두 묻기로</button>
                    </div>
                    {#if kinds.used.length}
                        <ul class="mt-2">{#each kinds.used as item (item.kind)}{@render permission(item)}{/each}</ul>
                    {:else}
                        <p class="mt-2 text-xs text-textcolor2">이 플러그인의 코드에는 권한이 필요한 것이 보이지 않습니다.</p>
                    {/if}
                    {#if kinds.others.length}
                        <details class="mt-2" data-easy-permission-others>
                            <summary class="cursor-pointer text-xs text-textcolor2">이 플러그인이 쓰지 않는 것으로 보이는 권한 {kinds.others.length}개</summary>
                            <ul class="mt-1">{#each kinds.others as item (item.kind)}{@render permission(item)}{/each}</ul>
                        </details>
                    {/if}
                {:else}
                    <p class="mt-1 text-xs leading-relaxed text-textcolor2" data-easy-permission-none>구형 플러그인(API V{plugin.version})이라 권한을 나눠 묻지 않습니다. 켜져 있는 동안 앱의 모든 것을 쓸 수 있으니, 거두려면 플러그인을 꺼야 합니다.</p>
                {/if}
            </section>

            <section aria-labelledby="easy-plugin-settings" data-easy-plugin-settings>
                <h3 id="easy-plugin-settings" class="text-sm font-bold">설정값</h3>
                {#if settings.length}
                    <div class="mt-1 flex flex-col">
                        {#each settings as name (name)}
                            {@const meta = plugin.argMeta?.[name]}
                            {@const type = plugin.arguments[name]}
                            {#if typeof meta?.divider === 'string'}
                                <div class="mt-5 flex items-center gap-2 text-xs text-textcolor2"><span class="h-px min-w-2 flex-1 bg-darkborderc"></span>{meta.divider}<span class="h-px min-w-2 flex-1 bg-darkborderc"></span></div>
                            {/if}
                            <div class="mt-3" data-easy-plugin-setting={name}>
                                <p class="text-sm break-words">{meta?.name || name}</p>
                                {#if meta?.description}<p class="mt-0.5 text-xs leading-relaxed break-words text-textcolor2">{meta.description}</p>{/if}
                                {#if Array.isArray(type)}
                                    <SelectInput className="mt-1.5 min-w-0 w-full max-w-full" bind:value={DBState.db.plugins[index].realArg[name] as string}>
                                        {#each type as item (item)}<OptionInput value={item}>{item}</OptionInput>{/each}
                                    </SelectInput>
                                {:else if meta?.radio}
                                    {#each options(meta.radio) as item (item.value)}
                                        {@const value = type === 'int' ? parseInt(item.value) : item.value}
                                        <CheckInput className="min-w-0 w-full max-w-full" margin={false} name={item.name} check={DBState.db.plugins[index].realArg[name] === value}
                                            onChange={(on) => { if (on) DBState.db.plugins[index].realArg[name] = value }} />
                                    {/each}
                                {:else if type === 'int' && meta?.checkbox}
                                    <CheckInput className="min-w-0 w-full max-w-full" margin={false} name={meta.checkbox === '1' ? language.enable : meta.checkbox} check={DBState.db.plugins[index].realArg[name] === '1'}
                                        onChange={(on) => { DBState.db.plugins[index].realArg[name] = on ? '1' : '0' }} />
                                {:else if type === 'int'}
                                    <NumberInput className="mt-1.5 min-w-0 w-full max-w-full" bind:value={DBState.db.plugins[index].realArg[name] as number} placeholder={meta?.placeholder} />
                                {:else if meta?.textarea}
                                    <TextAreaInput className="mt-1.5 min-w-0 w-full max-w-full" bind:value={DBState.db.plugins[index].realArg[name] as string} placeholder={meta?.placeholder} />
                                {:else}
                                    <TextInput className="mt-1.5 min-w-0 w-full max-w-full" bind:value={DBState.db.plugins[index].realArg[name] as string} placeholder={meta?.placeholder} />
                                {/if}
                            </div>
                        {/each}
                    </div>
                {:else}
                    <p class="mt-1 text-xs leading-relaxed text-textcolor2">앱에 적어 둔 설정값이 없습니다. 플러그인이 자기 창에서 따로 설정을 받는 경우가 많습니다(목록에서 이름을 누르면 나오는 버튼).</p>
                {/if}
            </section>
        </div>
    </EasyPanelPage>
{/if}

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
    .easy-plugin-all {
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        padding: 0.3rem 0.75rem;
        font-size: 0.75rem;
    }
    .easy-plugin-all:hover {
        border-color: var(--color-borderc);
    }
    .easy-plugin-all:disabled {
        opacity: 0.5;
    }
</style>
