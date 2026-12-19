<script lang="ts">
    // 방주: 변수를 쓰는 작품 세기 — 상태창 패널을 만들기 전에, 패널에 보여 줄 값(채팅 변수)이 있는 작품이 얼마나 되는지 본다.
    //   "세기"를 누를 때만 센다. 읽기만 한다: 봇도 채팅도 바꾸지 않고, 밖으로 나가는 것이 없고, 모델에 보내는 글도 없다.
    //   채팅에 든 값은 이 서버에 묻는다(이름과 개수만 온다) — 앱은 채팅 내용을 그 채팅을 열 때만 받기 때문이다. 서버가 답하지 못하면 세지 않는다.
    //   보관함에 있는 봇은 세지 않는다(쓰는 작품만).
    //   "결과 복사"에는 숫자와 이름(작품·모듈·변수)만 들어가고 변수의 값은 들어가지 않는다.
    import { onDestroy } from 'svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import {
        NAMES_SHOWN, defaultNames, isCounted, namesLine, orderFound, scanModule, scanWork, summaryText, totalsOf, unreadLine, workLine,
        type ModuleVars, type VarCharacterLike, type VarModuleLike, type WorkVars,
    } from 'src/ts/easyMode/statusVars'
    import { askChatVars } from 'src/ts/easyMode/statusVarsAsk'

    const SLICE_MS = 12
    const LIST_STEP = 30

    let running = $state(false)
    let stopAsked = false
    let done = $state(0)
    let total = $state(0)
    let found = $state<WorkVars[] | null>(null)
    let modules = $state<ModuleVars[]>([])
    let appDefaults = $state<string[]>([])
    let stopped = $state(false)
    let asking = $state(false)
    let failed = $state('')
    let unread = $state(0)
    let opened = $state<Record<string, boolean>>({})
    let shown = $state(LIST_STEP)
    let copyNote = $state('')
    let copiedText = $state('')

    const totals = $derived(found ? totalsOf(found) : null)
    const withVars = $derived(found ? orderFound(found).filter((work) => work.kind !== 'none') : [])
    const pause = () => new Promise<void>((resolve) => { setTimeout(resolve) })

    async function count() {
        if (running) { stopAsked = true; return }
        const characters = (DBState.db.characters ?? []) as unknown as (VarCharacterLike | null | undefined)[]
        const targets = characters.filter(isCounted)
        running = true
        stopAsked = false
        stopped = false
        failed = ''
        unread = 0
        found = null
        copyNote = ''
        copiedText = ''
        opened = {}
        shown = LIST_STEP
        done = 0
        total = targets.length
        const out: WorkVars[] = []
        try {
            // which stored chats hold values: only the server can read them
            asking = true
            const served = await askChatVars()
            asking = false
            if (stopAsked) { stopped = true; return }
            if (served.ok === false) { failed = served.reason; return }
            let sliceStart = performance.now()
            for (const character of targets) {
                if (stopAsked) break
                out.push(scanWork(character, served.answer.byId.get(character.chaId ?? '')))
                done = out.length
                if (performance.now() - sliceStart > SLICE_MS) { await pause(); sliceStart = performance.now() }
            }
            if (stopAsked) { stopped = true; return }
            const enabled = (DBState.db.enabledModules ?? []) as string[]
            modules = ((DBState.db.modules ?? []) as unknown as VarModuleLike[])
                .map((module) => scanModule(module, enabled))
                .filter((module): module is ModuleVars => !!module)
            appDefaults = defaultNames(DBState.db.templateDefaultVariables)
            unread = served.answer.unread
            found = out
        } finally {
            asking = false
            running = false
        }
    }
    onDestroy(() => { stopAsked = true })

    // Copying works without https too (a NAS is often opened over plain http, where the browser's clipboard API is not there).
    function copyTheOldWay(text: string): boolean {
        const box = document.createElement('textarea')
        box.value = text
        box.setAttribute('readonly', '')
        box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
        document.body.appendChild(box)
        box.select()
        let done = false
        try { done = document.execCommand('copy') } catch { done = false }
        box.remove()
        return done
    }
    async function copy() {
        if (!found) return
        const text = summaryText(found, modules, appDefaults, unread)
        copiedText = text
        let done = false
        try {
            await navigator.clipboard.writeText(text)
            done = true
        } catch {
            done = copyTheOldWay(text)
        }
        copyNote = done
            ? '복사했습니다. 아래가 복사한 글입니다. 숫자와 이름(작품·모듈·변수)만 들어 있고, 변수의 값은 들어 있지 않습니다.'
            : '이 브라우저에서는 자동으로 복사하지 못했습니다. 아래 글을 직접 골라 복사해 주세요. 숫자와 이름만 들어 있고, 변수의 값은 들어 있지 않습니다.'
    }
</script>

<div class="space-y-4" data-easy-var-count>
    <p class="text-sm leading-relaxed text-textcolor2" data-easy-var-count-note>
        상태창 패널은 채팅의 <strong class="text-textcolor">변수 값</strong>을 보여 줍니다. 그래서 패널을 만들기 전에, 쓰는 작품 가운데 변수를 쓰는 작품이 얼마나 되는지 셉니다.
        읽기만 합니다: 봇도 채팅도 바꾸지 않고, 밖으로 나가는 것이 없습니다. 채팅에 든 값은 이 서버가 저장된 채팅 파일에서 이름만 읽어 줍니다. 보관함에 있는 봇은 세지 않습니다.
    </p>
    <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-accenttext" data-easy-var-count-start onclick={count}>
            {running ? '멈추기' : found ? '다시 세기' : '세기'}
        </button>
        {#if running}
            <span class="text-sm text-textcolor" data-easy-var-count-progress>{asking ? '저장된 채팅에 든 값을 서버에서 읽는 중…' : `작품 ${done} / ${total}개 보는 중…`}</span>
        {:else if failed}
            <span class="text-sm text-draculared" data-easy-var-count-failed>채팅에 든 값을 읽지 못해 세지 못했습니다: {failed}</span>
        {:else if stopped}
            <span class="text-sm text-textcolor2" data-easy-var-count-progress>멈췄습니다. 센 것은 버렸습니다.</span>
        {/if}
    </div>

    {#if found && totals}
        <div class="rounded-xl border border-darkborderc bg-darkbg p-4" data-easy-var-count-result>
            <p class="text-sm font-semibold">쓰는 작품 <span data-easy-var-count-works>{totals.works}</span>개 가운데</p>
            <ul class="mt-2 space-y-1.5 text-sm leading-relaxed">
                <li><strong class="text-primary" data-easy-var-count-live>{totals.live}개</strong> — 값이 들어 있는 작품. 채팅에 변수 값이 실제로 들어 있어, 패널에 바로 보여 줄 것이 있습니다.</li>
                <li><strong data-easy-var-count-writes>{totals.writes}개</strong> — 값은 아직 없지만 변수를 적는 작품. 대화를 하면 값이 생깁니다.</li>
                <li><strong data-easy-var-count-none>{totals.none}개</strong> — 변수를 쓰지 않는 작품. 패널에 보여 줄 값이 없습니다.
                    <span class="text-textcolor2">그 가운데 <span data-easy-var-count-html>{totals.noneWithHtml}개</span>는 메시지를 HTML로 꾸미는 정규식이 있습니다(상태창을 메시지 글 안에 그리는 봇일 수 있습니다. 그림을 띄우는 정규식도 여기에 들어가므로 어림입니다).</span>
                </li>
            </ul>
            <p class="mt-3 text-sm leading-relaxed" data-easy-var-count-modules>
                변수를 적는 모듈: <strong>{modules.length}개</strong>{#if modules.length}{' '}— {modules.map((module) => `${module.name}${module.on ? '(켜짐)' : ''}`).join(', ')}{/if}
                <span class="text-textcolor2">· 앱 전체 기본 변수: {appDefaults.length}개</span>
            </p>
            {#if unread > 0}
                <p class="mt-1 text-xs leading-relaxed text-textcolor2" data-easy-var-count-unread>{unreadLine(unread)}</p>
            {/if}
            <div class="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor hover:border-borderc" data-easy-var-count-copy onclick={copy}>결과 복사</button>
                {#if copyNote}<span class="text-xs leading-relaxed text-textcolor2" data-easy-var-count-copied>{copyNote}</span>{/if}
            </div>
            {#if copiedText}
                <textarea class="mt-2 h-40 w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-xs leading-relaxed text-textcolor" readonly data-easy-var-count-text onfocus={(event) => { event.currentTarget.select() }}>{copiedText}</textarea>
            {/if}
        </div>

        {#if withVars.length}
            <div data-easy-var-count-list>
                <h3 class="mb-2 text-sm font-semibold">변수를 쓰는 작품 {withVars.length}개</h3>
                <ul class="divide-y divide-darkborderc rounded-xl border border-darkborderc">
                    {#each withVars.slice(0, shown) as work (work.chaId)}
                        {@const names = work.kind === 'live' ? work.live : work.writes}
                        <li class="px-3 py-2.5" data-easy-var-count-work={work.chaId} data-kind={work.kind}>
                            <div class="flex flex-wrap items-baseline gap-x-2">
                                <span class="min-w-0 truncate text-sm font-medium">{work.name}</span>
                                <span class="text-xs" class:text-primary={work.kind === 'live'} class:text-textcolor2={work.kind !== 'live'} data-easy-var-count-line>{workLine(work)}</span>
                            </div>
                            {#if names.length}
                                <p class="mt-1 break-all text-xs leading-relaxed text-textcolor2" data-easy-var-count-names>
                                    {opened[work.chaId] ? names.join(', ') : namesLine(names)}
                                    {#if names.length > NAMES_SHOWN}
                                        <button type="button" class="ml-1 text-primary underline" data-easy-var-count-more onclick={() => { opened[work.chaId] = !opened[work.chaId] }}>{opened[work.chaId] ? '접기' : '모두 보기'}</button>
                                    {/if}
                                </p>
                            {/if}
                        </li>
                    {/each}
                </ul>
                {#if withVars.length > shown}
                    <button type="button" class="mt-2 rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor2 hover:text-textcolor" data-easy-var-count-next onclick={() => { shown += LIST_STEP }}>다음 {Math.min(LIST_STEP, withVars.length - shown)}개 더 보기</button>
                {/if}
            </div>
        {/if}
    {/if}
</div>
