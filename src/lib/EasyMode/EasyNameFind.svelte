<script lang="ts">
    // 방주: 이름으로 Realm에서 찾기 — 쓰는 작품용(둘째 단계). 보관함 화면의 같은 기능과 규칙이 같다(realmNameFind.ts).
    //   누를 때만 찾고, 이름이 완전히 같은 작품만 후보로 보여 주고, 체크한 것만 Realm 아이디 칸(비어 있을 때만)에 적는다.
    //   찾아 보고 적지 않은 작품은 이 브라우저에 적어 두어 다시 찾지 않는다("넘긴 작품 다시 찾기"로 되돌린다).
    // 나가는 것은 작품 이름뿐이다. 적는 값은 모델에 보내는 글에 들어가지 않는다.
    import { onDestroy } from 'svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { alertTOS } from 'src/ts/alert'
    import { listWorks } from 'src/ts/easyMode/works'
    import { undoMakers, type MakersUndo } from 'src/ts/easyMode/makersApply'
    import { NAME_FIND_BATCH, NAME_SKIP_KEY, nameFindSummary, nameFindTargets, readSkipped, realmPageUrl, realmPictureUrl, writeSkipped } from 'src/ts/easyMode/realmNameFind'
    import { applyNameFinds, findByName } from 'src/ts/easyMode/realmNameFindApply'
    import EasyImage from './EasyImage.svelte'

    const PAUSE_BETWEEN = 250
    const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })
    function loadSkipped(): Set<string> {
        try { return readSkipped(localStorage.getItem(NAME_SKIP_KEY)) } catch { return new Set() }
    }

    interface Row {
        chaId: string
        name: string
        image: string
        kind: 'found' | 'many'
        author: string
        sure: boolean
        cardId: string
        img: string
        authors: string[]
        checked: boolean
    }

    let skipped = $state(loadSkipped())
    /** Looked up in this visit (whatever came of it). */
    let looked = $state<string[]>([])
    let rows = $state<Row[]>([])
    let running = $state(false)
    let stopAsked = false
    let status = $state('')
    let lastUndo = $state<MakersUndo | null>(null)

    const waiting = $derived(nameFindTargets(DBState.db.characters, skipped))
    const left = $derived(waiting.filter((target) => !looked.includes(target.chaId)))
    const checkedCount = $derived(rows.filter((row) => row.kind === 'found' && row.checked).length)
    const images = $derived(new Map(listWorks(DBState.db.characters).map((work) => [work.chaId, work.image])))

    function passOver(ids: readonly string[]) {
        if (!ids.length) return
        // (read again: the archive page writes to the same place)
        const next = loadSkipped()
        for (const id of ids) next.add(id)
        skipped = next
        try { localStorage.setItem(NAME_SKIP_KEY, writeSkipped(next)) } catch { /* not remembered: looked up again next time */ }
    }

    async function run() {
        if (running) { stopAsked = true; return }
        const batch = left.slice(0, NAME_FIND_BATCH)
        if (!batch.length) return
        if (!(await alertTOS())) { status = '약관에 동의하지 않아 Realm에 묻지 않았습니다.'; return }
        running = true
        stopAsked = false
        const counts = { done: 0, found: 0, none: 0, many: 0 }
        let unreachable = 0
        status = `Realm에서 찾는 중입니다… 0 / ${batch.length}`
        try {
            for (const target of batch) {
                if (stopAsked) break
                let verdict
                try {
                    verdict = await findByName(target)
                    unreachable = 0
                } catch {
                    // not reached three times in a row: stop (pressing again goes on from here)
                    unreachable += 1
                    if (unreachable >= 3) break
                    continue
                }
                if (stopAsked) break
                looked = [...looked, target.chaId]
                counts.done += 1
                const base = { chaId: target.chaId, name: target.name, image: images.get(target.chaId) ?? '' }
                if (verdict.kind === 'none') counts.none += 1
                else if (verdict.kind === 'many') { counts.many += 1; rows = [...rows, { ...base, kind: 'many', author: '', sure: false, cardId: '', img: '', authors: verdict.authors, checked: false }] }
                else { counts.found += 1; rows = [...rows, { ...base, kind: 'found', author: verdict.author, sure: verdict.sure, cardId: verdict.cardId, img: verdict.img, authors: [], checked: verdict.sure }] }
                status = `Realm에서 찾는 중입니다… ${counts.done} / ${batch.length}`
                await sleep(PAUSE_BETWEEN)
            }
        } finally {
            running = false
        }
        status = nameFindSummary(counts, unreachable >= 3 ? 'unreachable' : stopAsked ? 'stopped' : 'done')
    }

    async function apply() {
        if (running) return
        const picks = rows.filter((row) => row.kind === 'found' && row.checked).map((row) => ({ chaId: row.chaId, author: row.author }))
        if (!picks.length) return
        const result = await applyNameFinds(picks)
        lastUndo = result.undo.before.length ? result.undo : null
        // what was looked up and not written is passed over from now on
        const written = new Set(picks.map((pick) => pick.chaId))
        passOver(looked.filter((id) => !written.has(id)))
        looked = []
        rows = []
        status = `이름으로 찾아 채우기: Realm 아이디를 적은 작품 ${result.changed}개${result.kept ? `, 이미 값이 있어 그대로 둔 작품 ${result.kept}개` : ''}. 체크한 작품에만 적었습니다.`
    }

    function undo() {
        if (!lastUndo) return
        const count = undoMakers(lastUndo)
        lastUndo = null
        status = `되돌렸습니다: 작품 ${count}개`
    }

    function lookAgain() {
        skipped = new Set()
        try { localStorage.removeItem(NAME_SKIP_KEY) } catch { /* nothing to forget */ }
        status = '넘긴 작품을 다시 찾을 수 있게 했습니다.'
    }

    // leaving the sheet: what was looked up and not written is passed over (like closing the window on the archive page)
    onDestroy(() => { stopAsked = true; passOver(looked) })
</script>

<!-- 찾을 작품이 없을 때도 칸은 늘 보인다(어디 있는지 찾을 수 있게, 그리고 왜 할 것이 없는지 알 수 있게). -->
<div class="mt-1 flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-easy-name-find>
        <p class="text-sm font-semibold text-textcolor" data-easy-name-find-title>이름으로 Realm에서 찾기</p>
        {#if waiting.length > 0 || rows.length > 0}
            <p class="text-xs leading-relaxed text-textcolor2" data-easy-name-find-note>
                Realm 번호가 없고 Realm 아이디 칸이 빈 작품이 {waiting.length}개 있습니다(파일로 넣은 작품). 작품 이름으로 Realm을 검색해 by 뒤의 이름을 찾아 볼 수 있습니다.
                이름이 완전히 같은 작품만 후보로 보여 드리고, 체크한 것만 적습니다. "찾기"를 누르기 전에는 아무것도 나가지 않고, 나가는 것은 작품 이름뿐입니다.
            </p>
        {:else}
            <p class="text-xs leading-relaxed text-textcolor2" data-easy-name-find-note>
                Realm 번호가 없고 Realm 아이디 칸이 빈 작품이 0개입니다. 지금 쓰는 작품 가운데에는 이름으로 찾을 것이 없습니다{skipped.size > 0 ? '(찾아 보고 넘긴 작품은 아래 버튼으로 다시 찾을 수 있습니다)' : ''}.
                보관함에 있는 봇은 보관함 화면의 "이름으로 Realm에서 찾기"에서 찾습니다.
            </p>
        {/if}
        {#if rows.length > 0}
            <ul class="flex max-h-80 flex-col gap-1.5 overflow-y-auto" data-easy-name-find-list>
                {#each rows as row (row.chaId)}
                    {#if row.kind === 'many'}
                        <li class="text-xs leading-relaxed text-textcolor2" data-easy-name-find-many={row.chaId}>{row.name} — 같은 이름의 작품이 Realm에 여러 사람 것으로 있어 건너뜁니다 (by {row.authors.slice(0, 6).join(', by ')}{row.authors.length > 6 ? ' …' : ''})</li>
                    {:else}
                        <li class="flex items-center gap-2 rounded-md border border-darkborderc p-2" data-easy-name-find-row={row.chaId}>
                            <input type="checkbox" bind:checked={row.checked} aria-label={`${row.name} — by ${row.author}`} data-easy-name-find-check />
                            <EasyImage src={row.image} alt="" fallback={row.name} className="h-12 w-9 shrink-0 rounded object-cover text-sm" />
                            <span class="min-w-0 flex-1">
                                <span class="block truncate text-sm font-medium">{row.name}</span>
                                <span class="block text-xs" class:text-primary={row.sure} class:text-textcolor2={!row.sure} data-easy-name-find-mark>{row.sure ? '거의 확실 (이름과 설명이 같음)' : '이름만 같음 — 보고 고르세요'}</span>
                            </span>
                            {#if row.img}
                                <img src={realmPictureUrl(row.img)} alt="" loading="lazy" referrerpolicy="no-referrer" class="h-12 w-9 shrink-0 rounded object-cover" onerror={(event) => { (event.currentTarget as HTMLImageElement).style.visibility = 'hidden' }} />
                            {/if}
                            <span class="min-w-0 shrink-0 text-end">
                                <span class="block max-w-[9rem] truncate text-sm font-medium" data-easy-name-find-by>by {row.author}</span>
                                <a class="text-xs text-primary underline" href={realmPageUrl(row.cardId)} target="_blank" rel="noopener noreferrer">Realm에서 보기</a>
                            </span>
                        </li>
                    {/if}
                {/each}
            </ul>
        {/if}
        <div class="flex flex-wrap justify-end gap-2">
            {#if skipped.size > 0 && !running}
                <button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor2 hover:text-textcolor" data-easy-name-find-reset onclick={lookAgain}>넘긴 작품 {skipped.size}개 다시 찾기</button>
            {/if}
            {#if lastUndo}
                <button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor2 hover:text-textcolor" data-easy-name-find-undo onclick={undo}>방금 적은 것 되돌리기</button>
            {/if}
            <button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor hover:border-borderc disabled:opacity-50" data-easy-name-find-start disabled={!running && left.length === 0} onclick={run}>
                {running ? '멈추기' : `${looked.length ? '다음 ' : ''}${Math.min(NAME_FIND_BATCH, left.length)}개 찾기`}
            </button>
            <button type="button" class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-accenttext disabled:opacity-50" data-easy-name-find-apply disabled={!checkedCount || running} onclick={apply}>체크한 {checkedCount}개 적기</button>
        </div>
        {#if status}
            <p class="text-xs leading-relaxed text-textcolor" data-easy-name-find-status>{status}</p>
        {/if}
</div>
