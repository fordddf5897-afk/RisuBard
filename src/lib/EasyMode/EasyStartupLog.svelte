<script lang="ts">
    // 방주: 앱을 여는 데 걸린 시간과 받은 양의 기록을 보여 준다(간편 설정).
    //   기록은 이 기기(브라우저)에만 있다: 서버로 보내지 않고, 숫자만 적으며, 최근 30번까지만 남는다(startupLog.ts).
    //   여기서는 읽어서 보여 주고, "기록 지우기"를 누르면 이 기기의 기록만 지운다. 앱의 저장 자료는 건드리지 않는다.
    import { STARTUP_LOG_KEY, parseRuns, runLine, runsSummary, type StartupRun } from 'src/ts/easyMode/startupLog'

    const SHOWN = 5
    function read(): StartupRun[] {
        try { return parseRuns(localStorage.getItem(STARTUP_LOG_KEY)) } catch { return [] }
    }
    let runs = $state(read())
    let all = $state(false)
    const shown = $derived(all ? runs : runs.slice(0, SHOWN))
    const summary = $derived(runsSummary(runs))

    function clear() {
        try { localStorage.removeItem(STARTUP_LOG_KEY) } catch { /* nothing to remove */ }
        runs = read()
        all = false
    }
</script>

<div class="rounded-xl border border-darkborderc bg-darkbg p-3" data-easy-startup-log>
    {#if !runs.length}
        <p class="text-sm text-textcolor2" data-easy-startup-empty>아직 기록이 없어요. 다음에 앱을 열면 그때부터 한 줄씩 적어요.</p>
    {:else}
        <p class="text-sm font-semibold tabular-nums" data-easy-startup-summary>{summary}</p>
        <ul class="mt-2 flex flex-col divide-y divide-darkborderc text-sm tabular-nums">
            {#each shown as run (run.at)}
                {@const line = runLine(run)}
                <li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5" data-easy-startup-run>
                    <span class="w-28 shrink-0 text-textcolor2">{line.when}</span>
                    <span class="w-16 shrink-0 font-semibold">{line.took}</span>
                    <span class="min-w-0 flex-1 text-textcolor2">{line.got}{line.note ? ` · ${line.note}` : ''}</span>
                </li>
            {/each}
        </ul>
        <div class="mt-2 flex flex-wrap gap-2">
            {#if runs.length > SHOWN}
                <button type="button" class="rounded-md border border-darkborderc px-3 py-1.5 text-sm text-textcolor hover:border-borderc" data-easy-startup-more onclick={() => { all = !all }}>
                    {all ? '줄이기' : `${runs.length}번 모두 보기`}
                </button>
            {/if}
            <button type="button" class="rounded-md border border-darkborderc px-3 py-1.5 text-sm text-textcolor2 hover:border-borderc hover:text-textcolor" data-easy-startup-clear onclick={clear}>기록 지우기</button>
        </div>
    {/if}
</div>
