<script lang="ts">
    // 방주(g48): 고른 플러그인 여러 개의 권한을 한 화면에서 같이 정한다(옆 창 안에서 열린다. 플러그인 목록에서 여러 개를 고르고 아래의 "권한").
    //   권한마다 한 줄이고, 그 줄은 고른 것 가운데 코드가 그 권한을 쓰는 플러그인에만 듣는다(쓰지 않는 플러그인에는 아무것도 주지 않는다).
    //   누가 받는지는 줄마다 이름으로 보이고, "모두 허용"은 전부 적어 보여 주고 한 번 묻는다. 정한 뒤에 듣는 방식은 하나씩 정한 것과 같다(pluginPermissions.ts).
    import EasyPanelPage from './EasyPanelPage.svelte'
    import EasyPermissionRow from './EasyPermissionRow.svelte'
    import { alertConfirm, notifyError } from 'src/ts/alert'
    import { hasher } from 'src/ts/parser/parser.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { restartPlugins } from 'src/ts/easyMode/addonsApply'
    import { allowAllQuestion, sharedPermissions, whoLine, type PermissionChoice, type SharedPermission } from 'src/ts/easyMode/pluginPermissions'
    import { choosePermissions, loadChoices, permissionChoices } from 'src/ts/easyMode/pluginPermissionsKept.svelte'
    import { easyPluginEdit } from 'src/ts/easyMode/state.svelte'

    const picked = $derived(easyPluginEdit.many.length ? (DBState.db.plugins ?? []).filter((item) => easyPluginEdit.many.includes(item.name)) : [])
    const labelOf = (item: { name: string; displayName?: string }) => item.displayName || item.name
    // (a plugin of the older API is not asked anything: there is nothing to choose for it)
    const plugins = $derived(picked.filter((item) => item.version === '3.0').map((item) => ({ name: item.name, label: labelOf(item), script: item.script, enabled: Boolean(item.enabled) })))
    const older = $derived(picked.filter((item) => item.version !== '3.0').map(labelOf))
    const shared = $derived(sharedPermissions(plugins, permissionChoices.all))
    const quiet = $derived(plugins.filter((plugin) => !shared.some((one) => one.who.some((who) => who.name === plugin.name))).map((plugin) => plugin.label))
    function shut() { easyPluginEdit.many = [] }
    $effect(() => { if (easyPluginEdit.many.length && !picked.length) shut() })
    const open = $derived(picked.length > 0)
    $effect(() => { if (open) void loadChoices(true) })

    /** The hash of each plugin's code: a yes is given to that code only. */
    let codes = $state<Record<string, string>>({})
    $effect(() => {
        const list = plugins.map(({ name, script }) => ({ name, script }))
        let on = true
        void Promise.all(list.map(async ({ name, script }) => [name, await hasher(new TextEncoder().encode(script))] as const)).then((made) => { if (on) codes = Object.fromEntries(made) })
        return () => { on = false }
    })
    const ready = $derived(plugins.every((plugin) => codes[plugin.name]))

    async function choose(rows: readonly SharedPermission[], choice: PermissionChoice) {
        if (!ready) return
        const items = rows.flatMap((row) => row.who.map((who) => ({ plugin: who.name, kind: row.item.kind, code: codes[who.name] })))
        const running = new Set(plugins.filter((plugin) => plugin.enabled).map((plugin) => plugin.name))
        const again = rows.some((row) => row.item.held && row.who.some((who) => running.has(who.name)))
        try { await choosePermissions(items, choice) }
        catch { notifyError('권한을 저장하지 못했습니다. 지금은 적용되지만 곧 이전 상태로 돌아갈 수 있습니다. 잠시 뒤에 다시 눌러 주세요.') }
        if (again) restartPlugins()
    }
    async function allowAll() {
        // (what was shown is what is allowed, even if something changes while the question is open)
        const rows = shared
        if (await alertConfirm(allowAllQuestion(rows, plugins.length - quiet.length).replaceAll('||', '│'))) await choose(rows, 'allow')
    }
</script>

{#if picked.length}
    <EasyPanelPage title={`플러그인 ${picked.length}개의 권한`} onBack={shut}>
        <div class="p-3" data-easy-plugin-permissions>
            <p class="text-xs leading-relaxed text-textcolor2">
                고른 플러그인마다, 그 플러그인의 코드가 쓰는 권한만 바꿉니다. 허용은 묻지 않고 쓰게 하고, 묻기는 원래대로 앱이 물어보고, 막기는 묻지 않고 못 쓰게 합니다.
                앱에서 업데이트하면 허용해 둔 권한이 그대로 이어집니다. 파일로 새로 넣으면 한 번 다시 물을 수 있습니다. 만든 사람을 믿을 수 있는 플러그인만 허용해 주세요.
            </p>
            {#if shared.length}
                <div class="mt-2 flex flex-wrap gap-2">
                    <button type="button" class="easy-plugin-all" disabled={!ready} data-easy-permission-all="allow" onclick={() => { void allowAll() }}>아래를 모두 허용</button>
                    <button type="button" class="easy-plugin-all" disabled={!ready} data-easy-permission-all="ask" onclick={() => choose(shared, 'ask')}>모두 묻기로</button>
                    <button type="button" class="easy-plugin-all" disabled={!ready} data-easy-permission-all="block" onclick={() => choose(shared, 'block')}>모두 막기</button>
                </div>
                <ul class="mt-2">
                    {#each shared as row (row.item.kind)}
                        <EasyPermissionRow item={row.item} now={row.now} disabled={!ready} onChoose={(choice) => choose([row], choice)}>
                            <p class="mt-0.5 break-words text-xs leading-relaxed" data-easy-permission-who>쓰는 플러그인 {row.who.length}개: {whoLine(row)}</p>
                        </EasyPermissionRow>
                    {/each}
                </ul>
            {:else}
                <p class="mt-3 text-xs text-textcolor2" data-easy-permission-none>고른 플러그인 가운데 권한을 정할 것이 없습니다.</p>
            {/if}
            {#if quiet.length}
                <p class="mt-3 break-words text-xs leading-relaxed text-textcolor2" data-easy-permission-quiet>권한이 필요한 것이 코드에 보이지 않는 플러그인: {quiet.join(', ')}</p>
            {/if}
            {#if older.length}
                <p class="mt-3 break-words text-xs leading-relaxed text-textcolor2" data-easy-permission-older>구형 플러그인이라 권한을 나눠 정할 수 없습니다. 권한을 취소하려면 플러그인을 꺼야 합니다: {older.join(', ')}</p>
            {/if}
        </div>
    </EasyPanelPage>
{/if}

<style>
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
