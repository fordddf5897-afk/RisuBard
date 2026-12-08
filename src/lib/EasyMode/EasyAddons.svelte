<script lang="ts">
    // 방주: 옆 창 안의 모듈·플러그인 목록. 여기서는 켜고 끄기, 봇에 묶기, 모듈로 작품 만들기만 한다.
    // 새로 넣기·지우기·고치기는 RisuBard의 원래 관리 화면이 한다(아래의 "자세한 관리 열기").
    import { ArrowLeftIcon, ChevronDownIcon, ExternalLinkIcon, SearchIcon, XIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import type { character } from 'src/ts/storage/database.svelte'
    import { alertConfirm, notifyError, notifySuccess } from 'src/ts/alert'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { checkPersonaBinded } from 'src/ts/util'
    import { countModuleToBot, matchesQuery, moduleToBotQuestion, moduleWays, splitIds, waysText } from 'src/ts/easyMode/addons'
    import { makeBotFromModule, toggleModuleEverywhere, toggleModuleForBot, togglePlugin } from 'src/ts/easyMode/addonsApply'
    import ShSwitch from '../UI/GUI/ShSwitch.svelte'

    interface Props {
        tab?: 'modules' | 'plugins'
        /** The bot a module can be tied to. None on the home: then only "전체" is offered. */
        chaId?: string
        /** In the chat page the chat's own list and the persona tied to the chat count too. */
        inChat?: boolean
        /** Back to the menu this list was opened from (the chat menu). */
        onBack?: () => void
        onClose: () => void
    }

    let { tab = $bindable('modules'), chaId = '', inChat = false, onBack, onClose }: Props = $props()

    const STEP = 60
    let query = $state('')
    let onlyOn = $state(false)
    let opened = $state('')
    let limit = $state(STEP)

    const bot = $derived(chaId ? DBState.db.characters.find((item) => item?.chaId === chaId) as character | undefined : undefined)
    const persona = $derived((inChat ? checkPersonaBinded() : null) ?? DBState.db.personas?.[DBState.db.selectedPersona ?? 0])
    const scopes = $derived({
        globalIds: DBState.db.enabledModules,
        botIds: bot?.modules,
        chatIds: inChat ? bot?.chats?.[bot.chatPage]?.modules : undefined,
        personaIds: persona ? [...(persona.id ? DBState.db.personaEnabledModules?.[persona.id] ?? [] : []), persona.embeddedModule?.id] : undefined,
        presetIds: splitIds(DBState.db.moduleIntergration),
    })
    const moduleRows = $derived((DBState.db.modules ?? []).map((module) => ({
        module,
        ways: moduleWays(module, scopes),
        everywhere: (DBState.db.enabledModules ?? []).includes(module.id),
        forBot: (bot?.modules ?? []).includes(module.id),
    })))
    const shownModules = $derived(moduleRows.filter((row) => (!onlyOn || row.ways.length > 0) && matchesQuery([row.module.name, row.module.description], query)))
    const pluginRows = $derived((DBState.db.plugins ?? []).map((plugin, index) => ({ plugin, index })))
    const shownPlugins = $derived(pluginRows.filter((row) => (!onlyOn || row.plugin.enabled) && matchesQuery([row.plugin.displayName, row.plugin.name], query)))
    const total = $derived(tab === 'modules' ? moduleRows.length : pluginRows.length)
    const shown = $derived(tab === 'modules' ? shownModules.length : shownPlugins.length)

    function choose(next: 'modules' | 'plugins') {
        tab = next
        opened = ''
        limit = STEP
    }

    function manage() {
        const route = tab === 'modules' ? SettingsRoute.Module : SettingsRoute.Plugin
        onClose()
        openSettings(route)
    }

    async function toBot(moduleId: string) {
        const module = (DBState.db.modules ?? []).find((item) => item.id === moduleId)
        if (!module || module.mcp) return
        if (!await alertConfirm(moduleToBotQuestion(module.name, countModuleToBot(module)))) return
        const made = makeBotFromModule(moduleId)
        if (made) notifySuccess(`작품 "${made.name}"을(를) 만들었습니다. 홈에 있습니다.`)
        else notifyError('작품으로 만들지 못했습니다.')
    }
</script>

<div class="flex h-14 shrink-0 items-center gap-1 border-b border-darkborderc px-2" data-easy-addons={tab}>
    {#if onBack}
        <button type="button" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-selected" aria-label="메뉴로 돌아가기" data-easy-addons-back onclick={onBack}>
            <ArrowLeftIcon size={18} />
        </button>
    {/if}
    <div class="easy-addon-tabs" role="tablist" aria-label="모듈 · 플러그인">
        <button type="button" role="tab" aria-selected={tab === 'modules'} class:is-active={tab === 'modules'} data-easy-addons-tab="modules" onclick={() => choose('modules')}>모듈 {moduleRows.length}</button>
        <button type="button" role="tab" aria-selected={tab === 'plugins'} class:is-active={tab === 'plugins'} data-easy-addons-tab="plugins" onclick={() => choose('plugins')}>플러그인 {pluginRows.length}</button>
    </div>
    <span class="flex-1"></span>
    <button type="button" class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-selected" aria-label="닫기" data-easy-addons-close onclick={onClose}>
        <XIcon size={18} />
    </button>
</div>

<div class="shrink-0 border-b border-darkborderc p-3">
    <label class="flex h-10 items-center gap-2 rounded-full border border-darkborderc bg-darkbg px-3 focus-within:border-borderc">
        <SearchIcon size={16} class="shrink-0 text-textcolor2" />
        <input class="min-w-0 flex-1 bg-transparent text-sm text-textcolor outline-hidden placeholder:text-textcolor2" type="search" autocomplete="off"
            placeholder={tab === 'modules' ? '모듈 이름 · 설명 검색' : '플러그인 이름 검색'} bind:value={query} oninput={() => { limit = STEP }} data-easy-addons-search />
    </label>
    <div class="mt-2 flex items-center gap-2 text-xs text-textcolor2">
        <label class="inline-flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" bind:checked={onlyOn} data-easy-addons-only-on />켜진 것만
        </label>
        <span class="flex-1"></span>
        <span data-easy-addons-count>{shown === total ? `${total}개` : `${total}개 중 ${shown}개`}</span>
    </div>
    {#if tab === 'modules'}
        <p class="mt-2 text-xs leading-relaxed text-textcolor2" data-easy-addons-note>
            {#if bot}
                "전체"는 모든 봇에서 켭니다. "이 봇"은 <strong class="font-semibold text-textcolor">{bot.name}</strong>(으)로 대화할 때만 켭니다.
            {:else}
                "전체"는 모든 봇에서 켭니다. 봇 하나에만 켜려면 그 작품 화면이나 대화 화면에서 여세요.
            {/if}
        </p>
    {:else}
        <p class="mt-2 text-xs leading-relaxed text-textcolor2" data-easy-addons-note>끄면 그 플러그인을 바로 내리고, 켜면 다시 올립니다. 지워지지는 않습니다.</p>
    {/if}
</div>

<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-easy-addons-list>
    {#if tab === 'modules'}
        {#each shownModules.slice(0, limit) as row (row.module.id)}
            {@const name = row.module.name || '(이름 없음)'}
            <div class="easy-addon" data-easy-module={row.module.id} data-easy-module-on={row.ways.length > 0}>
                <button type="button" class="flex min-w-0 flex-1 items-center gap-1 text-start" aria-expanded={opened === row.module.id} data-easy-module-open onclick={() => { opened = opened === row.module.id ? '' : row.module.id }}>
                    <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-semibold">{name}</span>
                        <span class="block truncate text-xs" class:text-primary={row.ways.length > 0} class:text-textcolor2={row.ways.length === 0} data-easy-module-ways>
                            {row.ways.length ? `켜짐 · ${waysText(row.ways)}` : '꺼짐'}
                        </span>
                    </span>
                    <ChevronDownIcon size={14} class={`shrink-0 text-textcolor2 transition-transform ${opened === row.module.id ? 'rotate-180' : ''}`} />
                </button>
                <span class="easy-addon-switch" data-easy-module-everywhere>
                    <span>전체</span>
                    <ShSwitch size="sm" checked={row.everywhere} ariaLabel={`${name}: 모든 봇에서 켜기`} onCheckedChange={() => toggleModuleEverywhere(row.module.id)} />
                </span>
                {#if bot}
                    <span class="easy-addon-switch" data-easy-module-bot>
                        <span>이 봇</span>
                        <ShSwitch size="sm" checked={row.forBot} ariaLabel={`${name}: 이 봇에서만 켜기`} onCheckedChange={() => { toggleModuleForBot(chaId, row.module.id) }} />
                    </span>
                {/if}
            </div>
            {#if opened === row.module.id}
                <div class="easy-addon-more" data-easy-module-more>
                    <p class="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-textcolor2">{row.module.description?.trim() || '설명이 없습니다.'}</p>
                    <div class="mt-2 flex flex-wrap items-center gap-2">
                        <button type="button" class="easy-addon-action" disabled={Boolean(row.module.mcp)} data-easy-module-to-bot onclick={() => toBot(row.module.id)}>작품으로 만들기</button>
                        {#if row.module.mcp}
                            <span class="text-xs text-textcolor2">바깥 도구에 연결하는 모듈(MCP)은 작품으로 만들 수 없습니다.</span>
                        {/if}
                    </div>
                </div>
            {/if}
        {:else}
            <p class="p-6 text-center text-sm text-textcolor2" data-easy-addons-empty>
                {moduleRows.length ? '찾는 모듈이 없습니다.' : '모듈이 없습니다. 아래의 "자세한 관리 열기"에서 넣을 수 있습니다.'}
            </p>
        {/each}
        {#if shownModules.length > limit}
            <button type="button" class="easy-addon-more-button" data-easy-addons-more onclick={() => { limit += STEP }}>더 보기 ({shownModules.length - limit}개 남음)</button>
        {/if}
    {:else}
        {#each shownPlugins.slice(0, limit) as row (row.index)}
            {@const name = row.plugin.displayName || row.plugin.name || '(이름 없음)'}
            <div class="easy-addon" data-easy-plugin={row.plugin.name} data-easy-plugin-on={Boolean(row.plugin.enabled)}>
                <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm font-semibold">{name}</span>
                    <span class="block truncate text-xs" class:text-primary={row.plugin.enabled} class:text-textcolor2={!row.plugin.enabled} data-easy-plugin-state>
                        {row.plugin.enabled ? '켜짐' : '꺼짐'}{row.plugin.versionOfPlugin ? ` · v${row.plugin.versionOfPlugin}` : ''}
                    </span>
                </span>
                <span class="easy-addon-switch" data-easy-plugin-switch>
                    <ShSwitch size="sm" checked={Boolean(row.plugin.enabled)} ariaLabel={`${name}: 켜고 끄기`} onCheckedChange={() => { togglePlugin(row.index) }} />
                </span>
            </div>
        {:else}
            <p class="p-6 text-center text-sm text-textcolor2" data-easy-addons-empty>
                {pluginRows.length ? '찾는 플러그인이 없습니다.' : '플러그인이 없습니다. 아래의 "자세한 관리 열기"에서 넣을 수 있습니다.'}
            </p>
        {/each}
        {#if shownPlugins.length > limit}
            <button type="button" class="easy-addon-more-button" data-easy-addons-more onclick={() => { limit += STEP }}>더 보기 ({shownPlugins.length - limit}개 남음)</button>
        {/if}
    {/if}
</div>

<div class="shrink-0 border-t border-darkborderc p-2" style:padding-bottom="calc(0.5rem + env(safe-area-inset-bottom))">
    <button type="button" class="easy-addon-manage" data-easy-addons-manage onclick={manage}>
        <ExternalLinkIcon size={16} class="shrink-0" />
        <span class="min-w-0 flex-1">
            자세한 관리 열기
            <span class="block text-xs text-textcolor2">{tab === 'modules' ? '새로 넣기 · 지우기 · 내용 고치기' : '새로 넣기 · 지우기 · 설정값 바꾸기'}</span>
        </span>
    </button>
</div>

<style>
    .easy-addon-tabs {
        display: inline-flex;
        padding: 0.125rem;
        border-radius: 999px;
        background: var(--color-darkbg);
        font-size: 0.8125rem;
    }
    .easy-addon-tabs button {
        padding: 0.35rem 0.8rem;
        border-radius: 999px;
        color: var(--color-textcolor2);
        white-space: nowrap;
    }
    .easy-addon-tabs button.is-active {
        background: var(--color-selected);
        color: var(--color-textcolor);
        font-weight: 600;
    }
    .easy-addon {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-height: 3.25rem;
        padding: 0.5rem 0.75rem;
        border-bottom: 1px solid var(--color-darkborderc);
    }
    .easy-addon-switch {
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        gap: 0.2rem;
        flex-shrink: 0;
        font-size: 0.6875rem;
        color: var(--color-textcolor2);
        white-space: nowrap;
    }
    .easy-addon-more {
        padding: 0.6rem 0.9rem 0.8rem;
        border-bottom: 1px solid var(--color-darkborderc);
        background: var(--color-darkbg);
    }
    .easy-addon-action {
        padding: 0.3rem 0.8rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        font-size: 0.8125rem;
        background: var(--color-bgcolor);
    }
    .easy-addon-action:hover:not(:disabled) {
        border-color: var(--color-borderc);
    }
    .easy-addon-action:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
    .easy-addon-more-button {
        display: block;
        width: 100%;
        padding: 0.8rem;
        font-size: 0.8125rem;
        color: var(--color-primary);
    }
    .easy-addon-manage {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        width: 100%;
        min-height: 2.75rem;
        padding: 0.5rem 0.75rem;
        border-radius: var(--risu-radius-lg);
        font-size: 0.9rem;
        text-align: start;
    }
    .easy-addon-manage:hover {
        background: var(--color-selected);
    }
</style>
