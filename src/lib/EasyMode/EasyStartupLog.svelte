<script lang="ts">
    // 방주: 앱을 여는 데 걸린 시간과 받은 양의 기록을 보여 준다(간편 설정).
    //   두 가지가 있다.
    //   · 모든 기기: NAS에 모인 것(g40). 기기의 종류와 어느 길로 열었나(테일스케일·집 안 …)로 묶어 보고, 하나만 골라 본다. 14일 동안 남는다.
    //   · 이 기기: 이 브라우저에만 있는 것. 최근 30번까지(startupLog.ts).
    //   여기서는 읽어서 보여 주고, "기록 지우기"는 보고 있는 쪽만 지운다. 앱의 저장 자료는 건드리지 않는다.
    import { onMount } from 'svelte'
    import { alertConfirm } from 'src/ts/alert'
    import { STARTUP_LOG_KEY, parseRuns, runLine, runsSummary, type StartupRun } from 'src/ts/easyMode/startupLog'
    import { DEVICE_NAMES, ROUTE_NAMES, deviceOf, groupKey, routeOf, sharedGroups, sharedLine, type SharedRun } from 'src/ts/easyMode/startupShare'
    import { clearSharedRuns, readSharedRuns, sendStartupRuns } from 'src/ts/easyMode/startupSend'

    const SHOWN = 5
    function read(): StartupRun[] {
        try { return parseRuns(localStorage.getItem(STARTUP_LOG_KEY)) } catch { return [] }
    }
    let where = $state<'all' | 'here'>('all')
    let runs = $state(read())
    let shared = $state<SharedRun[]>([])
    let days = $state(14)
    let reading = $state<'reading' | 'read' | 'failed'>('reading')
    let only = $state('')
    let all = $state(false)

    // (g43) what this very device will be written down as: on a phone it tells at once whether the address in use counts as Tailscale
    const me = `${DEVICE_NAMES[deviceOf(navigator.userAgent, navigator.maxTouchPoints)]} · ${ROUTE_NAMES[routeOf(location.hostname)]}`
    const groups = $derived(sharedGroups(shared))
    const chosen = $derived(groups.some((group) => group.key === only) ? only : '')
    const sharedShown = $derived(chosen ? shared.filter((run) => groupKey(run) === chosen) : shared)
    const total = $derived(where === 'all' ? sharedShown.length : runs.length)
    const lines = $derived((where === 'all'
        ? sharedShown.map((run) => ({ key: `${run.at}:${groupKey(run)}:${run.totalMs}`, ...sharedLine(run) }))
        : runs.map((run) => ({ key: String(run.at), from: '', ...runLine(run) }))).slice(0, all ? undefined : SHOWN))
    const summary = $derived(runsSummary(runs))

    async function load() {
        reading = 'reading'
        // the start of just now may still be waiting to be sent
        await sendStartupRuns()
        const got = await readSharedRuns()
        if (got) { shared = got.runs; days = got.days || days; reading = 'read' } else reading = 'failed'
    }
    onMount(() => { void load() })

    function show(next: 'all' | 'here') {
        where = next
        all = false
    }
    async function clear() {
        if (where === 'all') {
            if (!await alertConfirm(`NAS에 모인 기록 ${shared.length}개를 모두 지울까요? 모든 기기의 것이 지워지고, 되돌릴 수 없어요. 각 기기에 있는 기록은 그대로예요.`)) return
            if (await clearSharedRuns()) { shared = []; only = '' } else reading = 'failed'
        } else {
            try { localStorage.removeItem(STARTUP_LOG_KEY) } catch { /* nothing to remove */ }
            runs = read()
        }
        all = false
    }
    const chip = 'rounded-full border px-3 py-1 text-sm'
    const small = 'rounded-md border border-darkborderc px-3 py-1.5 text-sm hover:border-borderc'
</script>

<div class="rounded-xl border border-darkborderc bg-darkbg p-3" data-easy-startup-log>
    <div class="flex flex-wrap gap-1.5" role="group" aria-label="어느 기록을 볼까">
        {#each [['all', '모든 기기'], ['here', '이 기기']] as const as [value, label] (value)}
            <button type="button" class={chip} class:border-primary={where === value} class:font-semibold={where === value} class:border-darkborderc={where !== value} class:text-textcolor2={where !== value}
                aria-pressed={where === value} data-easy-startup-where={value} onclick={() => show(value)}>{label}</button>
        {/each}
    </div>

    <p class="mt-3 text-sm text-textcolor2">지금 이 기기: <span class="font-semibold text-textcolor" data-easy-startup-me>{me}</span></p>

    {#if where === 'all'}
        {#if reading === 'failed'}
            <p class="mt-3 text-sm text-draculared" role="alert" data-easy-startup-trouble>NAS에 모인 기록을 읽지 못했어요. 이 기기의 기록은 볼 수 있어요.</p>
            <button type="button" class="{small} mt-2 text-textcolor" onclick={() => void load()}>다시 읽기</button>
        {:else if reading === 'reading' && !shared.length}
            <p class="mt-3 text-sm text-textcolor2">읽는 중이에요…</p>
        {:else if !shared.length}
            <p class="mt-3 text-sm text-textcolor2" data-easy-startup-empty>아직 모인 기록이 없어요. 어느 기기에서든 앱을 열면 한 줄씩 모여요.</p>
        {:else}
            <ul class="mt-3 flex flex-col gap-1.5" aria-label="기기와 길">
                {#each groups as group (group.key)}
                    <li>
                        <button type="button" class="w-full rounded-lg border px-3 py-2 text-left text-sm" class:border-primary={chosen === group.key} class:border-darkborderc={chosen !== group.key}
                            aria-pressed={chosen === group.key} data-easy-startup-group={group.key} onclick={() => { only = chosen === group.key ? '' : group.key; all = false }}>
                            <span class="font-semibold">{group.name}</span> <span class="text-textcolor2">{group.count}번</span>
                            <span class="mt-0.5 block text-textcolor2 tabular-nums">{group.line}</span>
                        </button>
                    </li>
                {/each}
            </ul>
            <p class="mt-3 text-xs text-textcolor2">{chosen ? '고른 것만 보는 중이에요. 한 번 더 누르면 전부 보여요.' : `위에서 하나를 누르면 그것만 보여요. ${days}일이 지난 기록은 저절로 지워져요.`}</p>
        {/if}
    {:else if !runs.length}
        <p class="mt-3 text-sm text-textcolor2" data-easy-startup-empty>아직 기록이 없어요. 다음에 앱을 열면 그때부터 한 줄씩 적어요.</p>
    {:else}
        <p class="mt-3 text-sm font-semibold tabular-nums" data-easy-startup-summary>{summary}</p>
    {/if}

    {#if lines.length && (where === 'here' || reading !== 'failed')}
        <ul class="mt-2 flex flex-col divide-y divide-darkborderc text-sm tabular-nums" aria-label="기록">
            {#each lines as line (line.key)}
                <li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5" data-easy-startup-run>
                    <span class="w-28 shrink-0 text-textcolor2">{line.when}</span>
                    <span class="w-16 shrink-0 font-semibold">{line.took}</span>
                    <span class="min-w-0 flex-1 basis-48 text-textcolor2">{line.from ? `${line.from} · ` : ''}{line.got}{line.note ? ` · ${line.note}` : ''}</span>
                </li>
            {/each}
        </ul>
        <div class="mt-2 flex flex-wrap gap-2">
            {#if total > SHOWN}
                <button type="button" class="{small} text-textcolor" data-easy-startup-more onclick={() => { all = !all }}>{all ? '줄이기' : `${total}번 모두 보기`}</button>
            {/if}
            <button type="button" class="{small} text-textcolor2 hover:text-textcolor" data-easy-startup-clear onclick={() => void clear()}>{where === 'all' ? 'NAS의 기록 지우기' : '기록 지우기'}</button>
        </div>
    {/if}
</div>
