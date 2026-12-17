<script lang="ts">
    // 방주: 만든 사람 두 칸(커뮤 아이디, Realm 아이디).
    //   only가 있으면: 그 작품 하나의 두 칸을 적는다. 적는 대로 이미 쓴 값을 보여 주고, 누르면 칸이 채워진다.
    //   없으면: 태그로 달아 둔 아이디를 그 칸으로 옮긴다(쓰는 작품 전체에서 그 태그가 달린 작품에만).
    // 보관된 봇은 보관함 화면에서 같은 일을 한다. 값은 모델에 보내는 글에 들어가지 않는다.
    import { DBState } from 'src/ts/stores.svelte'
    import { listWorks, popularTags } from 'src/ts/easyMode/works'
    import { suggestTags } from 'src/ts/easyMode/tagEdit'
    import { MAKER_KINDS, MAKER_NAMES, knownMakers, knownPairs, makersOf, pairFills, pairFor, pairOf, planMakers, type MakerKind, type Makers, type MakersChange } from 'src/ts/easyMode/makers'
    import { loadArchivedMakers } from 'src/ts/easyMode/archivedMakers'
    import { onMount } from 'svelte'
    import { allWorkIds, applyMakers, undoMakers, type MakersUndo } from 'src/ts/easyMode/makersApply'
    import { realmCandidates } from 'src/ts/easyMode/realmFill'
    import { fillRealmMakers } from 'src/ts/easyMode/realmFillApply'
    import { alertTOS } from 'src/ts/alert'
    import EasyNameFind from './EasyNameFind.svelte'

    interface Props {
        /** chaId: write just this work's two values. */
        only?: string
        onDone?: () => void
    }

    let { only = '', onDone }: Props = $props()

    const works = $derived(listWorks(DBState.db.characters))
    const single = $derived(only ? works.find((work) => work.chaId === only) : undefined)
    const allMakers = $derived(works.map((work) => work.makers))

    // --- one work
    let typed = $state<Record<MakerKind, string>>({ community: '', realm: '' })
    let loaded = ''
    $effect(() => {
        // The boxes start with what the work has now (once per work).
        if (single && loaded !== single.chaId) {
            loaded = single.chaId
            typed = { community: single.makers.community, realm: single.makers.realm }
        }
    })
    // 짝: 둘 다 적힌 다른 작품에서 알아낸 "이 Realm 아이디와 이 커뮤 아이디는 같은 사람". 한 칸에 적은 아이디의 짝이 하나로
    // 정해져 있고 다른 칸이 비어 있으면, 적는 순간 그 칸도 채워 보여 준다(저장 전이라 고칠 수 있다). 짝이 정해지지 않으면 채우지 않는다.
    // (보관된 봇에만 적혀 있는 짝도 알 수 있게, 보관함 서버가 읽어 주는 목록을 같이 쓴다.)
    let archivedMakers = $state<Makers[]>([])
    onMount(() => { void loadArchivedMakers().then((list) => { archivedMakers = list }) })
    const pairs = $derived(knownPairs([...works.filter((work) => work.chaId !== only).map((work) => work.makers), ...archivedMakers]))
    let autoFilled: { kind: MakerKind; value: string } | null = null
    let pairedNote = $state('')
    function wrote(kind: MakerKind) {
        const other: MakerKind = kind === 'realm' ? 'community' : 'realm'
        // What was filled for an earlier spelling of this id is taken back, unless the user changed it since.
        if (autoFilled && autoFilled.kind === other && typed[other] === autoFilled.value) typed[other] = ''
        autoFilled = null
        pairedNote = ''
        const partner = pairOf(pairs, kind, typed[kind])
        if (partner && !typed[other].trim()) {
            typed[other] = partner
            autoFilled = { kind: other, value: partner }
            pairedNote = `짝으로 같이 채웠습니다: ${MAKER_NAMES[other]} "${partner}". 다르면 고친 뒤 저장하세요.`
        } else if (!partner && !typed[other].trim() && typed[kind].trim()) {
            // an id written with two or more partners: nothing is chosen, and the reason is said
            const id = typed[kind].trim().replace(/\s+/g, ' ')
            const partners = [...new Set([...works.filter((work) => work.chaId !== only).map((work) => work.makers), ...archivedMakers]
                .filter((makers) => makers[kind] === id && makers[other]).map((makers) => makers[other]))]
            if (partners.length > 1) pairedNote = `${MAKER_NAMES[kind]} "${id}"는 ${MAKER_NAMES[other]} ${partners.slice(0, 4).map((name) => `"${name}"`).join(', ')}와 같이 적혀 있어, ${MAKER_NAMES[other]} 칸은 채우지 않았습니다.`
        }
    }
    const picksFor = (kind: MakerKind) => suggestTags(knownMakers(allMakers, kind), typed[kind], 12).filter((item) => item.tag !== typed[kind].trim())
    const dirty = $derived(Boolean(single) && (typed.community.trim() !== single!.makers.community || typed.realm.trim() !== single!.makers.realm))

    function save() {
        if (!single) return
        applyMakers([single.chaId], { set: { community: typed.community, realm: typed.realm } })
        onDone?.()
    }

    // --- a tag moved into one of the two values, in every work in use
    let tag = $state('')
    let kind = $state<MakerKind | ''>('')
    let drop = $state(false)
    let overwrite = $state(false)
    let said = $state('')
    let lastUndo = $state<MakersUndo | null>(null)
    const knownTags = $derived(popularTags(works, Number.MAX_SAFE_INTEGER))
    const tagPicks = $derived(suggestTags(knownTags, tag, 24))
    const cleanTag = $derived(tag.trim().replace(/^#+/, '').trim())

    function move() {
        if (!cleanTag || !kind) return
        const partner = pairOf(allPairs, kind, cleanTag)
        const pairs = pairFor(allPairs, kind, cleanTag)
        const other: MakerKind = kind === 'realm' ? 'community' : 'realm'
        const change: MakersChange = pairs ? { fromTag: { tag: cleanTag, kind, drop }, overwrite, pairs } : { fromTag: { tag: cleanTag, kind, drop }, overwrite }
        // counted before it is written: works whose other box is empty now and holds the pair's id afterwards
        const paired = partner ? DBState.db.characters.filter((item) => item && !makersOf(item)[other] && planMakers(item, change).makers[other]).length : 0
        const result = applyMakers(allWorkIds(), change)
        lastUndo = result.changed ? result.undo : null
        said = `태그 "${cleanTag}" → ${MAKER_NAMES[kind]}: 바뀐 작품 ${result.changed}개`
            + (paired ? `, 짝인 ${MAKER_NAMES[other]} "${partner}"도 같이 채운 작품 ${paired}개` : '')
            + (result.kept ? `, 이미 다른 값이 있어 그대로 둔 작품 ${result.kept}개` : '')
            + (result.changed || result.kept ? (drop ? '. 그 태그는 뺐습니다.' : '. 태그는 그대로 두었습니다.') : ' (이 태그가 달린 작품이 없거나 이미 옮겨져 있습니다)')
        tag = ''
    }

    function undo() {
        if (!lastUndo) return
        const restored = undoMakers(lastUndo)
        lastUndo = null
        said = `되돌렸습니다: 작품 ${restored}개`
    }

    // --- pairs for the works that are there already: shown first, filled only when pressed.
    const allPairs = $derived(knownPairs([...allMakers, ...archivedMakers]))
    const waitingForPair = $derived(pairFills(works, allPairs))
    const pairLines = $derived.by(() => {
        const counts = new Map<string, { text: string; count: number }>()
        for (const fill of waitingForPair) {
            const key = `${fill.from}\n${fill.id}`
            const text = fill.from === 'realm' ? `Realm "${fill.id}" → 커뮤 "${fill.fill}"` : `커뮤 "${fill.id}" → Realm "${fill.fill}"`
            counts.set(key, { text, count: (counts.get(key)?.count ?? 0) + 1 })
        }
        return [...counts.values()]
    })
    function fillPairs() {
        if (!waitingForPair.length) return
        const result = applyMakers(waitingForPair.map((fill) => fill.work.chaId), { pairs: allPairs })
        lastUndo = result.changed ? result.undo : null
        said = `짝으로 채우기: 채운 작품 ${result.changed}개`
    }

    // --- Realm ids by the Realm number: works downloaded from Realm inside the app that have no Realm id written.
    // The home fills these by itself once the terms of use were accepted in this browser; here they can be accepted
    // (the app's own window, the one it shows before a Realm download) and the works filled at once.
    const realmWaiting = $derived(realmCandidates(DBState.db.characters, {}, 0).length)
    let realmFilling = $state(false)
    let realmSaid = $state('')
    async function fillFromRealm() {
        if (realmFilling) return
        realmFilling = true
        try {
            if (!(await alertTOS())) { realmSaid = '약관에 동의하지 않아 Realm에 묻지 않았습니다.'; return }
            const result = await fillRealmMakers({ again: true, limit: 200 })
            realmSaid = result.refused ? 'Realm에 묻지 못했습니다: 이 서버가 앱의 로그인을 확인하지 못해 거절했습니다. 앱을 새로 고쳐 다시 로그인한 뒤 눌러 주세요. 아무 작품도 "찾지 못함"으로 적지 않았습니다.'
                : result.unreachable && !result.asked ? 'Realm에 연결하지 못했습니다. 잠시 뒤에 다시 눌러 주세요.'
                : `Realm 아이디 채우기: 채운 작품 ${result.filled}개`
                    + (result.missed ? `, Realm에서 찾지 못한 작품 ${result.missed}개` : '')
                    + (result.unreachable ? ' (연결이 끊겨 중간에 멈췄습니다. 다시 누르면 이어서 합니다)' : '')
        } finally {
            realmFilling = false
        }
    }
</script>

{#if only}
    <div class="flex flex-col gap-3 p-4" data-easy-makers="one">
        <p class="text-xs leading-relaxed text-textcolor2">어디서 받은 작품인지 적어 두는 칸입니다. 모델에 보내는 글에는 들어가지 않습니다. 홈과 보관함 화면에서 이 값으로 찾고 정렬할 수 있습니다.</p>
        {#each MAKER_KINDS as item (item)}
            <label class="flex flex-col gap-1 text-sm">
                <span class="font-semibold">{MAKER_NAMES[item]}</span>
                <input type="text" maxlength="60" autocomplete="off" class="rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-sm text-textcolor" placeholder={item === 'community' ? '받은 커뮤니티 사이트의 아이디' : 'realm.risuai.net의 by 뒤에 나오는 이름'} data-easy-maker-input={item} bind:value={typed[item]} oninput={() => wrote(item)} />
            </label>
            {#if picksFor(item).length}
                <div class="-mt-1 flex flex-wrap gap-1.5" data-easy-maker-picks={item}>
                    {#each picksFor(item) as pick (pick.tag)}
                        <button type="button" class="rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" class:font-semibold={pick.match === 'start'} onclick={() => { typed[item] = pick.tag; wrote(item) }}>
                            {pick.tag} <span class="opacity-60">{pick.count}</span>
                        </button>
                    {/each}
                </div>
            {/if}
        {/each}
        {#if pairedNote}
            <p class="text-xs leading-relaxed text-textcolor2" data-easy-maker-paired>{pairedNote}</p>
        {/if}
        <div class="flex justify-end gap-2">
            <button type="button" class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-accenttext disabled:opacity-50" data-easy-makers-save disabled={!dirty} onclick={save}>저장</button>
        </div>
    </div>
{:else}
    <div class="flex flex-col gap-3 p-4" data-easy-makers="move">
        <p class="text-xs leading-relaxed text-textcolor2">태그로 달아 둔 아이디를 만든 사람 칸으로 옮깁니다. 쓰는 작품 전체에서 그 태그가 달린 작품에만 적습니다. 보관된 봇은 보관함 화면의 "태그 → 만든 사람"에서 옮깁니다. 작품 하나의 값은 그 작품 화면의 이름 아래에서 적습니다.</p>
        <input type="text" autocomplete="off" class="rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-sm text-textcolor" placeholder="옮길 태그 (몇 글자 치고 아래에서 고르기)" data-easy-makers-tag bind:value={tag} />
        {#if tagPicks.length}
            <div class="-mt-1 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto" data-easy-makers-tag-picks>
                {#each tagPicks as pick (pick.tag)}
                    <button type="button" class="rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" class:font-semibold={pick.match === 'start'} onclick={() => { tag = pick.tag }}>
                        {pick.tag} <span class="opacity-60">{pick.count}</span>
                    </button>
                {/each}
            </div>
        {/if}
        <div class="flex gap-2" role="radiogroup" aria-label="어느 칸으로">
            {#each MAKER_KINDS as item (item)}
                <button type="button" role="radio" aria-checked={kind === item} class="flex-1 rounded-md border border-darkborderc px-3 py-2 text-sm" class:bg-primary={kind === item} class:text-accenttext={kind === item} data-easy-makers-kind={item} onclick={() => { kind = item }}>{MAKER_NAMES[item]}로</button>
            {/each}
        </div>
        <label class="flex items-center gap-2 text-xs text-textcolor2"><input type="checkbox" data-easy-makers-drop bind:checked={drop} /> 옮긴 뒤 그 태그는 작품에서 빼기</label>
        <label class="flex items-center gap-2 text-xs text-textcolor2"><input type="checkbox" data-easy-makers-over bind:checked={overwrite} /> 그 칸에 이미 다른 값이 있는 작품도 바꾸기</label>
        <div class="flex items-center justify-end gap-2">
            {#if lastUndo}
                <button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor2 hover:text-textcolor" data-easy-makers-undo onclick={undo}>방금 것 되돌리기</button>
            {/if}
            <button type="button" class="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-accenttext disabled:opacity-50" data-easy-makers-move disabled={!cleanTag || !kind} onclick={move}>옮기기</button>
        </div>
        {#if said}
            <p class="text-xs leading-relaxed text-textcolor" data-easy-makers-said>{said}</p>
        {/if}
        {#if waitingForPair.length}
            <div class="mt-1 flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-easy-makers-pairs>
                <p class="text-xs leading-relaxed text-textcolor2">한쪽 아이디만 적힌 작품 {waitingForPair.length}개의 빈 칸을 짝으로 채울 수 있습니다. 짝은 두 아이디가 다 적힌 작품에서 알아낸 것이고, 하나로 정해지지 않는 아이디는 채우지 않습니다. 값이 있는 칸은 건드리지 않습니다.</p>
                <ul class="list-disc pl-5 text-xs leading-relaxed text-textcolor">
                    {#each pairLines.slice(0, 30) as line (line.text)}
                        <li>{line.text} — 채울 작품 {line.count}개</li>
                    {/each}
                    {#if pairLines.length > 30}<li>… 그 밖의 짝 {pairLines.length - 30}개</li>{/if}
                </ul>
                <div class="flex justify-end">
                    <button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor hover:border-borderc" data-easy-makers-pairs-fill onclick={fillPairs}>작품 {waitingForPair.length}개 채우기</button>
                </div>
            </div>
        {/if}
        {#if realmWaiting > 0 || realmSaid}
            <div class="mt-1 flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-easy-makers-realm>
                {#if realmWaiting > 0}
                    <p class="text-xs leading-relaxed text-textcolor2">Realm에서 받은 작품 가운데 Realm 아이디가 비어 있는 작품이 {realmWaiting}개 있습니다. Realm에 물어 by 뒤의 이름을 채울 수 있습니다. 작품 번호로만 찾고, 적어 둔 값은 건드리지 않습니다. 처음에는 Realm의 이용 약관 동의를 묻습니다.</p>
                {/if}
                <div class="flex justify-end">
                    <button type="button" class="rounded-md border border-darkborderc px-3 py-2 text-sm text-textcolor hover:border-borderc disabled:opacity-50" data-easy-makers-realm-fill disabled={realmFilling || realmWaiting === 0} onclick={fillFromRealm}>{realmFilling ? 'Realm에 묻는 중…' : 'Realm 아이디 채우기'}</button>
                </div>
                {#if realmSaid}
                    <p class="text-xs leading-relaxed text-textcolor" data-easy-makers-realm-said>{realmSaid}</p>
                {/if}
            </div>
        {/if}
        <!-- 방주: Realm 번호가 없는 작품을 이름으로 찾기(누를 때만, 체크한 것만 적는다) -->
        <EasyNameFind />
    </div>
{/if}
