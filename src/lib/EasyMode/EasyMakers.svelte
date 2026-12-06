<script lang="ts">
    // 방주: 만든 사람 두 칸(커뮤 아이디, Realm 아이디).
    //   only가 있으면: 그 작품 하나의 두 칸을 적는다. 적는 대로 이미 쓴 값을 보여 주고, 누르면 칸이 채워진다.
    //   없으면: 태그로 달아 둔 아이디를 그 칸으로 옮긴다(쓰는 작품 전체에서 그 태그가 달린 작품에만).
    // 보관된 봇은 보관함 화면에서 같은 일을 한다. 값은 모델에 보내는 글에 들어가지 않는다.
    import { DBState } from 'src/ts/stores.svelte'
    import { listWorks, popularTags } from 'src/ts/easyMode/works'
    import { suggestTags } from 'src/ts/easyMode/tagEdit'
    import { MAKER_KINDS, MAKER_NAMES, knownMakers, type MakerKind } from 'src/ts/easyMode/makers'
    import { allWorkIds, applyMakers, undoMakers, type MakersUndo } from 'src/ts/easyMode/makersApply'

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
        const result = applyMakers(allWorkIds(), { fromTag: { tag: cleanTag, kind, drop }, overwrite })
        lastUndo = result.changed ? result.undo : null
        said = `태그 "${cleanTag}" → ${MAKER_NAMES[kind]}: 바뀐 작품 ${result.changed}개`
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
</script>

{#if only}
    <div class="flex flex-col gap-3 p-4" data-easy-makers="one">
        <p class="text-xs leading-relaxed text-textcolor2">어디서 받은 작품인지 적어 두는 칸입니다. 모델에 보내는 글에는 들어가지 않습니다. 홈과 보관함 화면에서 이 값으로 찾고 정렬할 수 있습니다.</p>
        {#each MAKER_KINDS as item (item)}
            <label class="flex flex-col gap-1 text-sm">
                <span class="font-semibold">{MAKER_NAMES[item]}</span>
                <input type="text" maxlength="60" autocomplete="off" class="rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-sm text-textcolor" placeholder={item === 'community' ? '받은 커뮤니티 사이트의 아이디' : 'realm.risuai.net의 by 뒤에 나오는 이름'} data-easy-maker-input={item} bind:value={typed[item]} />
            </label>
            {#if picksFor(item).length}
                <div class="-mt-1 flex flex-wrap gap-1.5" data-easy-maker-picks={item}>
                    {#each picksFor(item) as pick (pick.tag)}
                        <button type="button" class="rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" class:font-semibold={pick.match === 'start'} onclick={() => { typed[item] = pick.tag }}>
                            {pick.tag} <span class="opacity-60">{pick.count}</span>
                        </button>
                    {/each}
                </div>
            {/if}
        {/each}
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
    </div>
{/if}
