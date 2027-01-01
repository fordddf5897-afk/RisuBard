<script lang="ts">
    // 방주(g57): 옆 창의 "이미지" 탭에서, 그림이 많은 추가 에셋이나 모듈 하나를 캐릭터별 목록으로 보여 준다. 누르면 그 캐릭터의 그림만 나온다.
    //   누구의 그림인지는 에셋의 이름에서 읽는다(assetPeople.ts). 틀린 것은 "목록 고치기"로 고친다: 보이는 이름, 합치기, 나누기, 그 밖으로.
    //   고치는 것은 이 목록의 모양뿐이다. 에셋의 이름과 봇 · 모듈에는 아무것도 적지 않는다(assetPeopleKept.svelte.ts의 작은 파일에만 적는다).
    import { ChevronRightIcon, XIcon } from '@lucide/svelte'
    import { alertConfirm, notifyError } from 'src/ts/alert'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import { askName } from 'src/ts/easyMode/askName'
    import { heldApart, isEdited, joinedAgain, mergedInto, renamed, splitUp, takenOut, type PeopleEdits, type Person } from 'src/ts/easyMode/assetPeople'
    import { changePeople, peopleEditsOf } from 'src/ts/easyMode/assetPeopleKept.svelte'
    import { preview } from 'src/ts/easyMode/previews'

    interface Props {
        /** Whose list it is: "bot:…" or "module:…". */
        owner: string
        /** The rows that are drawn (the list is drawn a part at a time). */
        people: readonly Person[]
        /** How many there are in all, without the rest. */
        total: number
        editing: boolean
        /** The key of the one that is about to be put together with another; '' for none. */
        moving: string
        onMoving: (key: string) => void
        onOpen: (person: Person) => void
    }
    let { owner, people, total, editing, moving, onMoving, onOpen }: Props = $props()

    const movingName = $derived(people.find((person) => person.key === moving)?.name ?? '')
    const pictureOf = (person: Person) => person.parts[0]?.items[0]?.asset.path ?? ''

    async function change(how: (own: PeopleEdits) => PeopleEdits) {
        try { await changePeople(owner, how) }
        catch { notifyError('고친 것을 저장하지 못해서 이전 상태로 되돌렸어요.') }
    }
    async function rename(person: Person) {
        const name = await askName('이 목록에 보일 이름을 적어 주세요. 에셋의 이름은 바뀌지 않아요.', person.name)
        if (name && name !== person.name) await change((own) => renamed(heldApart(own, person), person.key, name, person.read))
    }
    function putInto(person: Person) {
        const key = moving
        const moved = people.find((one) => one.key === key)
        onMoving('')
        if (key && key !== person.key) void change((own) => mergedInto(heldApart(own, moved, person), key, person.key))
    }
    async function putBackAll() {
        if (await alertConfirm('이 목록에서 고친 것을 모두 되돌릴까요?\n\n에셋의 이름에서 읽은 처음 목록으로 돌아가요. 에셋과 작품은 그대로예요.')) await change(() => ({}))
    }
</script>

{#if editing}
    <div class="easy-people-note" data-easy-people-note>
        <p>여기서 고치는 것은 이 목록에 보이는 이름과 묶음뿐이에요. 에셋의 이름과 작품은 바뀌지 않아요.{owner.startsWith('module:') ? ' 이 모듈을 쓰는 다른 작품에서도 이 목록으로 보여요.' : ''}</p>
        {#if isEdited(peopleEditsOf(owner))}<button type="button" class="easy-people-act" data-easy-people-reset onclick={putBackAll}>고친 것 모두 되돌리기</button>{/if}
    </div>
{/if}
{#if editing && moving}
    <div class="easy-people-note is-asking" data-easy-people-moving>
        <p><strong>{movingName}</strong>: 어느 캐릭터에 합칠지 눌러 주세요.</p>
        <button type="button" class="easy-people-act" data-easy-people-moving-stop onclick={() => onMoving('')}>그만두기</button>
    </div>
{/if}
<ul class="easy-people" data-easy-people={owner}>
    {#each people as person (person.key)}
        {@const target = editing && moving !== '' && person.key !== '' && person.key !== moving}
        <li class:is-moving={editing && moving !== '' && person.key === moving} data-easy-person={person.key}>
            <button type="button" class="easy-person" disabled={editing && !target} data-easy-person-open onclick={() => (target ? putInto(person) : onOpen(person))}>
                {#await getFileSrc(pictureOf(person)) then address}<img alt="" loading="lazy" use:preview={address} />{/await}
                <span class="min-w-0 flex-1">
                    <span class="easy-person-name" data-easy-person-name>{person.name}</span>
                    {#if editing && person.renamed}<span class="easy-person-small" data-easy-person-read>에셋의 이름: {person.read}</span>{/if}
                </span>
                {#if target}<span class="easy-person-small">여기에 합치기</span>{/if}
                <span class="easy-person-small">{person.count}장</span>
                {#if !editing}<ChevronRightIcon size={16} class="shrink-0 text-textcolor2" />{/if}
            </button>
            {#if editing && !moving}
                {#if person.merged.length}
                    <div class="easy-person-acts" data-easy-person-merged>
                        <span class="easy-person-small">{person.key ? '합친 것' : '그 밖으로 보낸 것'}</span>
                        {#each person.merged as one (one.key)}
                            <button type="button" class="easy-people-act" title="도로 따로 두기" aria-label="{one.name} 도로 따로 두기" data-easy-person-out={one.key} onclick={() => change((own) => takenOut(own, one.key))}>{one.name} {one.count}<XIcon size={12} class="-mt-0.5 ml-1 inline" /></button>
                        {/each}
                    </div>
                {/if}
                {#if person.key}
                    <div class="easy-person-acts">
                        <button type="button" class="easy-people-act" data-easy-person-rename onclick={() => rename(person)}>이름 바꾸기</button>
                        {#if person.renamed}<button type="button" class="easy-people-act" data-easy-person-name-back onclick={() => change((own) => renamed(own, person.key, '', person.read))}>이름 되돌리기</button>{/if}
                        {#if total > 1}<button type="button" class="easy-people-act" title="다른 캐릭터와 한 줄로 합칩니다" data-easy-person-merge onclick={() => onMoving(person.key)}>합치기</button>{/if}
                        {#if person.canSplit}<button type="button" class="easy-people-act" title="이름을 한 단어 더 읽어서 나눕니다(성이 같은 캐릭터)" data-easy-person-split onclick={() => change((own) => splitUp(heldApart(own, person), person.key))}>나누기</button>{/if}
                        {#if person.from}<button type="button" class="easy-people-act" title="나누기 전의 한 줄로 되돌립니다. 다시 자동으로 나뉘지 않습니다" data-easy-person-join onclick={() => change((own) => joinedAgain(own, person.from))}>나눈 것 되돌리기</button>{/if}
                        <button type="button" class="easy-people-act" title="캐릭터가 아닌 것을 맨 아래의 그 밖으로 보냅니다" data-easy-person-nobody onclick={() => change((own) => mergedInto(heldApart(own, person), person.key, ''))}>그 밖으로</button>
                    </div>
                {/if}
            {/if}
        </li>
    {/each}
</ul>

<style>
    .easy-people {
        display: flex;
        flex-direction: column;
    }
    .easy-people li {
        border-top: 1px solid var(--color-darkborderc);
    }
    .easy-people li:first-child {
        border-top: 0;
    }
    .easy-people li.is-moving {
        background: var(--color-selected);
    }
    .easy-person {
        display: flex;
        width: 100%;
        align-items: center;
        gap: 0.65rem;
        padding: 0.45rem 0.25rem;
        text-align: left;
        font-size: 0.875rem;
    }
    .easy-person:not(:disabled):hover,
    .easy-person:focus-visible {
        background: var(--color-selected);
    }
    .easy-person:disabled {
        cursor: default;
    }
    .easy-person img {
        width: 2.75rem;
        height: 2.75rem;
        flex-shrink: 0;
        border: 1px solid var(--color-darkborderc);
        border-radius: var(--risu-radius-lg);
        object-fit: cover;
        background: var(--color-darkbg);
    }
    .easy-person-name {
        display: block;
        overflow-wrap: anywhere;
    }
    .easy-person-small {
        flex-shrink: 0;
        font-size: 0.75rem;
        color: var(--color-textcolor2);
        overflow-wrap: anywhere;
    }
    .easy-person-acts {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.35rem;
        padding: 0 0.25rem 0.5rem 3.65rem;
    }
    .easy-people-act {
        border: 1px solid var(--color-darkborderc);
        border-radius: 999px;
        padding: 0.25rem 0.65rem;
        font-size: 0.75rem;
        overflow-wrap: anywhere;
    }
    .easy-people-act:hover {
        border-color: var(--color-borderc);
    }
    .easy-people-note {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
        margin-bottom: 0.5rem;
        font-size: 0.75rem;
        line-height: 1.6;
        color: var(--color-textcolor2);
    }
    .easy-people-note.is-asking {
        position: sticky;
        z-index: 1;
        top: -0.5rem;
        padding: 0.5rem;
        border: 1px solid var(--color-borderc);
        border-radius: var(--risu-radius-lg);
        background: var(--color-bgcolor);
        color: var(--color-textcolor);
    }
</style>
