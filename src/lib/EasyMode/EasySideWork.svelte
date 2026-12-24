<script lang="ts">
    // 방주(g42): 옆 창의 "작품" 탭. 원래 RisuBard 사이드바의 윗줄 아이콘들이 여는 것을 여기 모았다(대화 화면에서만).
    //   위: 갤러리(대화 자리에 열린다), 배경음악(떠 있는 플레이어를 켜고 끈다), 독자 게시판(창을 켜고 끈다) — 원래 아이콘이 하는 일 그대로.
    //       추가 에셋(g44)은 아래 자리에 바로 펼친다(EasySideAssets).
    //   아래: 작품 설정(EasyWorkEditor)의 탭들. 고치는 값은 전부 RisuBard의 것이다.
    import { BookOpenTextIcon, FileImageIcon, ImagesIcon, MessagesSquareIcon, MusicIcon } from '@lucide/svelte'
    import { characterAssistantOpen, DBState, promptAssistantOpen, readerBoardOpen, risuBardGalleryOpen, selectedCharID } from 'src/ts/stores.svelte'
    import { easyAddons } from 'src/ts/easyMode/state.svelte'
    import EasySideAssets from './EasySideAssets.svelte'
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

<div class="easy-quick-box shrink-0 border-b border-darkborderc p-2">
<div class="easy-quick-row" role="group" aria-label="바로 열기" data-easy-side-quick>
    {#if bot?.type === 'character'}
        <button type="button" class="easy-quick" class:is-on={$risuBardGalleryOpen} aria-pressed={$risuBardGalleryOpen} data-easy-quick="gallery" onclick={toggleGallery}><ImagesIcon size={16} />갤러리</button>
    {/if}
    <button type="button" class="easy-quick" class:is-on={music} aria-pressed={music} data-easy-quick="music" onclick={toggleMusic}><MusicIcon size={16} />배경음악</button>
    {#if bot?.type === 'character'}
        <button type="button" class="easy-quick" class:is-on={$readerBoardOpen} aria-pressed={$readerBoardOpen} data-easy-quick="board" onclick={toggleBoard}><MessagesSquareIcon size={16} />독자 게시판</button>
        <button type="button" class="easy-quick" class:is-on={easyAddons.assets} aria-pressed={easyAddons.assets} data-easy-quick="assets" onclick={() => { easyAddons.assets = !easyAddons.assets }}><FileImageIcon size={16} />추가 에셋</button>
    {/if}
</div>
</div>
<div class="min-h-0 flex-1">
    {#if easyAddons.assets && bot?.type === 'character'}
        {#key bot.chaId}
            <EasySideAssets assets={bot.additionalAssets} onEdit={() => { easyAddons.assets = false; easyAddons.work = 1 }} />
        {/key}
    {:else if elsewhere}
        <p class="flex items-center gap-2 p-4 text-sm text-textcolor2"><BookOpenTextIcon size={16} />작품 설정이 큰 창으로 열려 있어요.</p>
    {:else}
        <EasyWorkEditor bind:tab={easyAddons.work} wrap />
    {/if}
</div>

<style>
    /* 두 줄에 둘씩. 창을 넓게 끌면 한 줄에 넷. */
    .easy-quick-box {
        container-type: inline-size;
    }
    .easy-quick-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.4rem;
    }
    @container (min-width: 34rem) {
        .easy-quick-row {
            grid-template-columns: repeat(4, 1fr);
        }
    }
    .easy-quick {
        display: flex;
        min-width: 0;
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
