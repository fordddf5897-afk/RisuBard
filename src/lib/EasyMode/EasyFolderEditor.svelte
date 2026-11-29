<script lang="ts">
    // One folder: its name, which works are in it, and deleting it. Every change is
    // written to RisuAI's own folder list at once, so there is nothing to save on close.
    import { CheckIcon, SearchIcon, Trash2Icon, XIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { alertConfirm, alertNormal } from 'src/ts/alert'
    import { listWorks, matchesQuery, sortWorks, type EasyWorkSort } from 'src/ts/easyMode/works'
    import { NO_FOLDER, deleteFolder, folderNameProblem, folderOfWorks, listFolders, moveWorkToFolder, renameFolder } from 'src/ts/easyMode/folders'
    import { PICKER_VIEWS, defaultView, pickerCounts, pickerRows, takeSnapshot, tapTarget, type PickerSnapshot, type PickerView } from 'src/ts/easyMode/folderPicker'
    import { LIST_PAGE, nextLimit, onVisible } from 'src/ts/easyMode/visible'

    interface Props {
        folderId: string
        onDeleted: () => void
    }

    let { folderId, onDeleted }: Props = $props()

    const works = $derived(listWorks(DBState.db.characters))
    const folders = $derived(listFolders(DBState.db.characterOrder, works))
    const folder = $derived(folders.find((item) => item.id === folderId))
    const where = $derived(folderOfWorks(DBState.db.characterOrder))
    const folderNames = $derived(new Map(folders.map((item) => [item.id, item.name])))

    let query = $state('')
    let limit = $state(LIST_PAGE)
    let name = $state('')
    let nameLoadedFor = ''

    // 방주: the list comes in three parts (no folder / another folder / this folder), one shown at a time.
    // Where each work sat when the part was opened is kept, so a tapped row stays under the finger
    // instead of jumping to another place; switching parts takes a fresh look.
    let view = $state<PickerView>('none')
    let sort = $state<EasyWorkSort>('name')
    let snapshot = $state<PickerSnapshot>(new Map())
    const counts = $derived(pickerCounts(works, where, folderId))

    function showView(next: PickerView) {
        view = next
        snapshot = takeSnapshot(works, where)
        limit = LIST_PAGE
    }

    $effect(() => {
        // Once per folder: fill the name box (typing must not be overwritten by the list refreshing)
        // and open on the works without a folder when there are any.
        if (folder && nameLoadedFor !== folder.id) {
            nameLoadedFor = folder.id
            name = folder.name
            showView(defaultView(pickerCounts(works, where, folderId)))
        }
    })

    const rows = $derived(sortWorks(pickerRows(works, snapshot, where, folderId, view).filter((work) => matchesQuery(work, query)), sort))
    const drawn = $derived(rows.slice(0, limit))

    function resetList() {
        limit = LIST_PAGE
    }

    const SORTS: { value: EasyWorkSort; label: string }[] = [{ value: 'name', label: '이름순' }, { value: 'new', label: '새로 추가한 순' }]
    const viewHelp: Record<PickerView, string> = {
        none: '누르면 이 폴더에 넣습니다. 다시 누르면 뺍니다.',
        other: '누르면 지금 있는 폴더에서 이 폴더로 옮깁니다. 다시 누르면 원래 폴더로 돌려놓습니다.',
        inside: '누르면 이 폴더에서 뺍니다. 다시 누르면 다시 넣습니다.',
    }
    const emptyText: Record<PickerView, string> = {
        none: '폴더에 안 든 작품이 없어요.',
        other: '다른 폴더에 든 작품이 없어요.',
        inside: '이 폴더에 든 작품이 아직 없어요.',
    }

    /** What the second line of a row says: where the work is, or what the last tap did. */
    function rowNote(chaId: string, inside: boolean): string {
        const home = snapshot.get(chaId) ?? ''
        if (view === 'none') return inside ? '방금 넣음' : ''
        if (view === 'inside') return inside ? '' : '방금 뺌'
        const from = folderNames.get(home) ?? '다른'
        return inside ? `'${from}' 폴더에서 옮겨 옴` : `지금은 '${folderNames.get(where.get(chaId) ?? '') ?? from}' 폴더`
    }

    const nameProblem = $derived(folder && name.trim() !== folder.name ? folderNameProblem(DBState.db, name, folderId) : null)
    const nameChanged = $derived(!!folder && name.trim() !== folder.name)

    function saveName() {
        if (!folder || !nameChanged || nameProblem) return
        renameFolder(DBState.db, folderId, name)
    }

    function toggle(chaId: string) {
        const target = tapTarget(chaId, snapshot, where, folderId)
        // The folder it came from may have been deleted meanwhile: then it goes outside folders.
        if (!moveWorkToFolder(DBState.db, chaId, target) && target !== folderId) moveWorkToFolder(DBState.db, chaId, NO_FOLDER)
    }

    async function remove() {
        if (!folder) return
        const confirmed = await alertConfirm(`'${folder.name}' 폴더를 지울까요?\n작품 ${folder.count}개는 지워지지 않고 폴더 밖으로 나옵니다.`)
        if (!confirmed) return
        if (deleteFolder(DBState.db, folderId)) onDeleted()
        else alertNormal('폴더를 찾을 수 없어요.')
    }
</script>

{#if !folder}
    <p class="p-6 text-center text-sm text-textcolor2">폴더를 찾을 수 없어요.</p>
{:else}
    <div class="mx-auto flex max-w-2xl flex-col gap-6 p-4 pb-12" data-easy-folder-editor={folderId}>
        <section aria-labelledby="easy-folder-name-title">
            <h3 id="easy-folder-name-title" class="text-base font-bold">폴더 이름</h3>
            <div class="mt-2 flex gap-2">
                <input
                    class="h-11 min-w-0 flex-1 rounded-xl border border-darkborderc bg-darkbg px-3 text-sm text-textcolor outline-hidden focus:border-borderc"
                    bind:value={name}
                    maxlength="60"
                    aria-label="폴더 이름"
                    data-easy-folder-name
                    onkeydown={(event) => { if (event.key === 'Enter') saveName() }}
                />
                <button type="button" class="h-11 shrink-0 rounded-xl border border-darkborderc bg-darkbg px-4 text-sm font-semibold disabled:opacity-40" disabled={!nameChanged || !!nameProblem} data-easy-folder-rename onclick={saveName}>
                    이름 바꾸기
                </button>
            </div>
            {#if nameProblem === 'taken'}
                <p class="mt-1 text-xs text-draculared">같은 이름의 폴더가 이미 있어요.</p>
            {:else if nameProblem === 'empty'}
                <p class="mt-1 text-xs text-draculared">이름을 적어 주세요.</p>
            {/if}
        </section>

        <section aria-labelledby="easy-folder-works-title">
            <h3 id="easy-folder-works-title" class="text-base font-bold">
                작품 넣고 빼기 <span class="text-sm font-normal text-textcolor2">이 폴더에 {folder.count}개</span>
            </h3>
            <div class="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="작품 목록 나누어 보기" data-easy-folder-views>
                {#each PICKER_VIEWS as item (item.value)}
                    <button type="button" role="tab" aria-selected={view === item.value} class="easy-folder-view" class:is-active={view === item.value} data-easy-folder-view={item.value} onclick={() => showView(item.value)}>
                        {item.label} <span class="tabular-nums opacity-70">{counts[item.value]}</span>
                    </button>
                {/each}
            </div>
            <p class="mt-2 text-sm text-textcolor2" data-easy-folder-help>{viewHelp[view]} 누르는 즉시 적용돼요.</p>
            <label class="mt-3 flex h-11 items-center gap-2 rounded-full border border-darkborderc bg-darkbg px-4 focus-within:border-borderc">
                <SearchIcon size={18} class="shrink-0 text-textcolor2" />
                <input
                    class="min-w-0 flex-1 bg-transparent text-sm text-textcolor outline-hidden placeholder:text-textcolor2"
                    placeholder="작품 이름, 태그, 제작자 검색"
                    bind:value={query}
                    oninput={resetList}
                    type="search"
                    autocomplete="off"
                    data-easy-folder-search
                />
                {#if query}
                    <button type="button" class="text-textcolor2 hover:text-textcolor" aria-label="검색어 지우기" onclick={() => { query = ''; resetList() }}>
                        <XIcon size={16} />
                    </button>
                {/if}
            </label>
            <div class="mt-2 flex items-center gap-1 text-xs" role="radiogroup" aria-label="정렬" data-easy-folder-sort>
                {#each SORTS as item (item.value)}
                    <button type="button" role="radio" aria-checked={sort === item.value} class="rounded-full px-2.5 py-1" class:bg-selected={sort === item.value} class:text-textcolor={sort === item.value} class:text-textcolor2={sort !== item.value} data-easy-folder-sort-by={item.value} onclick={() => { sort = item.value; resetList() }}>
                        {item.label}
                    </button>
                {/each}
            </div>

            <div class="mt-3 flex flex-col overflow-hidden rounded-xl border border-darkborderc bg-darkbg">
                {#each drawn as work (work.chaId)}
                    {@const inside = where.get(work.chaId) === folderId}
                    {@const note = rowNote(work.chaId, inside)}
                    <button type="button" role="checkbox" aria-checked={inside} class="easy-folder-row" data-easy-folder-work={work.chaId} onclick={() => toggle(work.chaId)}>
                        <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border" class:border-primary={inside} class:bg-primary={inside} class:text-accenttext={inside} class:border-darkborderc={!inside}>
                            {#if inside}<CheckIcon size={13} />{/if}
                        </span>
                        <span class="min-w-0 flex-1">
                            <span class="block truncate text-sm">{work.name}</span>
                            {#if note}
                                <span class="block truncate text-xs text-textcolor2" data-easy-folder-note>{note}</span>
                            {/if}
                        </span>
                    </button>
                {:else}
                    <p class="p-6 text-center text-sm text-textcolor2" data-easy-folder-empty>{!works.length ? '아직 작품이 없어요.' : query ? '검색에 맞는 작품이 없어요.' : emptyText[view]}</p>
                {/each}
                {#if drawn.length < rows.length}
                    {#key limit}
                        <div class="p-3 text-center text-xs text-textcolor2" use:onVisible={() => { limit = nextLimit(limit, rows.length) }}>
                            {rows.length}개 중 {drawn.length}개 표시
                        </div>
                    {/key}
                {/if}
            </div>
        </section>

        <section aria-labelledby="easy-folder-delete-title">
            <h3 id="easy-folder-delete-title" class="text-base font-bold">폴더 지우기</h3>
            <p class="mt-1 text-sm text-textcolor2">폴더만 지워져요. 안에 있던 작품은 지워지지 않고 폴더 밖으로 나옵니다.</p>
            <button type="button" class="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-darkborderc bg-darkbg px-3.5 text-sm text-draculared hover:border-borderc" data-easy-folder-delete onclick={remove}>
                <Trash2Icon size={16} />
                이 폴더 지우기
            </button>
        </section>
    </div>
{/if}

<style>
    /* The box has its own clear button; the browser's second one is hidden. */
    input[type='search']::-webkit-search-cancel-button {
        display: none;
    }
    .easy-folder-row {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        min-height: 3rem;
        padding: 0.5rem 0.9rem;
        text-align: start;
    }
    .easy-folder-row + .easy-folder-row {
        border-top: 1px solid var(--color-darkborderc);
    }
    .easy-folder-row:hover {
        background: var(--color-selected);
    }
    .easy-folder-view {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        min-height: 2.25rem;
        padding: 0 0.9rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        background: var(--color-darkbg);
        color: var(--color-textcolor2);
        font-size: 0.875rem;
    }
    .easy-folder-view.is-active {
        border-color: var(--color-borderc);
        background: var(--color-selected);
        color: var(--color-textcolor);
        font-weight: 600;
    }
</style>
