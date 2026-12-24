<script lang="ts">
    // 방주(g42): 옆 창의 "작품" 탭. 원래 RisuBard 사이드바의 윗줄 아이콘들이 여는 것을 여기 모았다(대화 화면에서만).
    //   위: 갤러리(대화 자리에 열린다), 배경음악(떠 있는 플레이어를 켜고 끈다), 독자 게시판(창을 켜고 끈다) — 원래 아이콘이 하는 일 그대로.
    //       (추가 에셋의 그림은 옆의 "이미지" 탭에 있다. EasySideAssets.svelte, g45)
    //   아래: 작품 설정(EasyWorkEditor)의 탭들. 고치는 값은 전부 RisuBard의 것이다.
    import { ActivityIcon, BookOpenTextIcon, ImagesIcon, MessagesSquareIcon, MusicIcon } from '@lucide/svelte'
    import { characterAssistantOpen, DBState, promptAssistantOpen, readerBoardOpen, risuBardGalleryOpen, selectedCharID } from 'src/ts/stores.svelte'
    import { chooseSideTab, easyAddons } from 'src/ts/easyMode/state.svelte'
    import { easyStatus } from 'src/ts/easyMode/statusWatch.svelte'
    import EasyWorkEditor from './EasyWorkEditor.svelte'

    interface Props {
        /** The big "작품 설정" window is open over the screen: the same settings are not drawn twice. */
        elsewhere?: boolean
        /** What was pressed opens over the chat (on a phone the panel gets out of its way). */
        onOpened?: () => void
    }
    let { elsewhere = false, onOpened }: Props = $props()

    const bot = $derived(DBState.db.characters[$selectedCharID])
    const music = $derived(Boolean(DBState.db.bgmPlayer?.enabled))

    function toggleGallery() {
        risuBardGalleryOpen.set(!$risuBardGalleryOpen)
        if ($risuBardGalleryOpen) onOpened?.()
    }
    function toggleMusic() {
        const player = DBState.db.bgmPlayer
        if (!player) return
        player.enabled = !player.enabled
        if (player.enabled) { player.collapsed = false; onOpened?.() }
    }
    function toggleBoard() {
        readerBoardOpen.set(!$readerBoardOpen)
        if ($readerBoardOpen) { promptAssistantOpen.set(false); characterAssistantOpen.set(false); onOpened?.() }
    }
</script>

<div class="flex shrink-0 flex-wrap gap-1.5 border-b border-darkborderc p-2" role="group" aria-label="바로 열기" data-easy-side-quick>
    {#if bot?.type === 'character'}
        <button type="button" class="easy-quick" class:is-on={$risuBardGalleryOpen} aria-pressed={$risuBardGalleryOpen} data-easy-quick="gallery" onclick={toggleGallery}><ImagesIcon size={16} />갤러리</button>
    {/if}
    <button type="button" class="easy-quick" class:is-on={music} aria-pressed={music} data-easy-quick="music" onclick={toggleMusic}><MusicIcon size={16} />배경음악</button>
    {#if bot?.type === 'character'}
        <button type="button" class="easy-quick" class:is-on={$readerBoardOpen} aria-pressed={$readerBoardOpen} data-easy-quick="board" onclick={toggleBoard}><MessagesSquareIcon size={16} />독자 게시판</button>
        <!-- (g50) 저절로 찾지 못한 작품에서도 상태 탭으로 들어가는 길 -->
        <button type="button" class="easy-quick" data-easy-quick="status" onclick={() => { easyStatus.asked = true; chooseSideTab('status') }}><ActivityIcon size={16} />상태창</button>
    {/if}
</div>
<div class="min-h-0 flex-1">
    {#if elsewhere}
        <p class="flex items-center gap-2 p-4 text-sm text-textcolor2"><BookOpenTextIcon size={16} />작품 설정이 큰 창으로 열려 있어요.</p>
    {:else}
        <EasyWorkEditor bind:tab={easyAddons.work} wrap />
    {/if}
</div>

<style>
    .easy-quick {
        display: flex;
        min-width: 0;
        flex: 1 1 auto;
        align-items: center;
        justify-content: center;
        gap: 0.4rem;
        padding: 0.45rem 0.4rem;
        border: 1px solid var(--color-darkborderc);
        border-radius: var(--risu-radius-lg);
        font-size: 0.8125rem;
        white-space: nowrap;
        color: var(--color-textcolor);
    }
    .easy-quick:hover {
        border-color: var(--color-borderc);
    }
    .easy-quick.is-on {
        background: var(--color-selected);
        border-color: var(--color-primary);
        font-weight: 600;
    }
</style>
