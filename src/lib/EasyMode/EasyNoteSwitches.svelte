<script lang="ts">
    // 방주(S8): 프리셋 노트의 스위치. 사이트 기반 작품에 적어 둔 글쓰기 지시를 이 채팅에서 켜고 끈다.
    // 켜고 끈 상태는 이 채팅의 변수(RisuAI 채팅 변수)에 두고, 켜져 있는 노트의 내용만 모델에 간다.
    // 바꾸는 것은 그 변수뿐이다. 노트의 내용은 작품의 "사이트 프롬 고치기"에서 고친다.
    import { NotebookPenIcon } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import type { character } from 'src/ts/storage/database.svelte'
    import { setChatVar } from 'src/ts/parser/chatVar.svelte'
    import { requestImmediateSave, trackChatForSave } from 'src/ts/globalApi.svelte'
    import { noteIsOn, noteVariable, readSiteWork, usableNotes } from 'src/ts/easyMode/siteWork'
    import ShSwitch from '../UI/GUI/ShSwitch.svelte'
    import EasySheet from './EasySheet.svelte'

    const chara = $derived($selectedCharID >= 0 ? DBState.db.characters[$selectedCharID] as character | undefined : undefined)
    const chat = $derived(chara?.chats?.[chara.chatPage])
    const notes = $derived.by(() => {
        const work = readSiteWork(chara)
        return work ? usableNotes(work) : []
    })
    // Reads the chat's own state, so the switches follow the chat that is open.
    // (Read straight from the chat: RisuAI's own reader creates the state object when it is missing, which a screen must not do while drawing.)
    const states = $derived(notes.map((note) => {
        const value = chat?.scriptstate?.[`$${noteVariable(note.id)}`]
        return noteIsOn(note, value === undefined || value === null ? null : String(value))
    }))
    const onCount = $derived(states.filter(Boolean).length)

    let open = $state(false)

    function setNote(id: string, on: boolean) {
        if (!chara || !chat) return
        if (!setChatVar(noteVariable(id), on ? '1' : '0', chat)) return
        if (chara.chaId && chat.id) trackChatForSave(chara.chaId, chat.id)
        void requestImmediateSave()
    }
</script>

{#if notes.length}
    <button type="button" class="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-selected" aria-label="프리셋 노트 ({onCount}개 켜짐)" title="프리셋 노트" data-easy-notes-open onclick={() => { open = true }}>
        <NotebookPenIcon size={19} />
        {#if onCount}
            <span class="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-accenttext" data-easy-notes-count>{onCount}</span>
        {/if}
    </button>
{/if}

{#if open}
    <EasySheet title="프리셋 노트" onClose={() => { open = false }}>
        <div class="mx-auto flex max-w-2xl flex-col gap-3 p-4" data-easy-notes>
            <p class="text-sm text-textcolor2">켜 둔 노트의 내용이 다음 답부터 AI에게 전달됩니다. 이 채팅에만 적용되고, 다른 채팅은 그대로입니다.</p>
            {#each notes as note, at (note.id)}
                <div class="flex items-start gap-3 rounded-xl border border-darkborderc bg-darkbg p-3" data-easy-note={note.id}>
                    <div class="min-w-0 flex-1">
                        <p class="text-sm font-semibold" data-easy-note-name>{note.name}</p>
                        <p class="mt-1 whitespace-pre-wrap break-words text-xs text-textcolor2" data-easy-note-content>{note.content}</p>
                    </div>
                    <ShSwitch checked={states[at]} ariaLabel={note.name} onCheckedChange={(value) => setNote(note.id, value)} />
                </div>
            {/each}
            <p class="text-xs text-textcolor2">노트를 더하거나 고치려면 작품 화면의 "사이트 프롬 고치기 → 프리셋 노트"로 갑니다.</p>
        </div>
    </EasySheet>
{/if}
