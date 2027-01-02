<script lang="ts">
    // 방주(g37): RisuBard의 화면들(페르소나 빌더 등)이 쓸 "지금 고른 모델"의 길을 건다(앱이 뜰 때 한 번. 까닭은 helperPlaceLink.ts).
    import 'src/ts/easyMode/helperPlacesNow'
    // Easy mode: home → work page → chat, in the order of character-chat sites.
    // Everything underneath is the regular RisuAI/RisuBard data and chat engine.
    import { flushSync, onMount } from 'svelte'
    import { get } from 'svelte/store'
    import { DBState, risuBardGalleryOpen, selectedCharID } from 'src/ts/stores.svelte'
    import { alertConfirm, alertSelect, notifyError } from 'src/ts/alert'
    import { changeChar, createNewCharacter } from 'src/ts/characters'
    import { importCharacter } from 'src/ts/characterCards'
    import { registerAppBack } from 'src/ts/mobileBack'
    import { easyAddons, easyPrefs, easyView, openChatBeside, type EasyPage } from 'src/ts/easyMode/state.svelte'
    import { findCharacterIndex, openEasyChat, startEasyChat } from 'src/ts/easyMode/chatStart'
    import EasyHome from './EasyHome.svelte'
    import EasyWorkDetail from './EasyWorkDetail.svelte'
    import EasyChat from './EasyChat.svelte'
    import EasySheet from './EasySheet.svelte'
    import EasyWorkEditor from './EasyWorkEditor.svelte'
    import EasySettings from './EasySettings.svelte'
    import EasySiteEditor from './EasySiteEditor.svelte'
    import EasyAddonsDock from './EasyAddonsDock.svelte'
    import SideChatList from '../SideBars/SideChatList.svelte'

    type Sheet = null | 'settings' | 'editor' | 'chats' | 'site'
    let sheet = $state<Sheet>(null)
    // 방주: the work the site editor has open ('' = a new one).
    let siteChaId = $state('')
    let editorTab = $state(0)

    interface HistoryEntry { page: EasyPage; chaId: string }

    function apply(page: EasyPage, chaId: string) {
        sheet = null
        // 방주(g42): the gallery takes the chat's place; it does not wait there for the next chat.
        risuBardGalleryOpen.set(false)
        if (page !== 'home' && findCharacterIndex(chaId) < 0) {
            page = 'home'
            chaId = ''
        }
        if (page === 'chat') {
            try {
                openEasyChat(chaId)
            } catch (cause) {
                notifyError(cause)
                page = 'detail'
            }
        }
        easyView.page = page
        easyView.chaId = chaId
        if (page !== 'chat' && get(selectedCharID) !== -1) {
            // Leaving the chat closes it, like the classic mobile back button.
            // 방주(g42): the chat's screen goes first, and only then the bot is let go. The other way round, the messages still on
            // the screen were asked to draw themselves for a bot that was no longer there (RisuBard 1.1.8 redraws them at once when
            // the modules in use change, as they do for a bot with modules of its own): that threw, and the screen stayed stuck.
            flushSync()
            selectedCharID.set(-1)
        }
    }

    // 방주(g36): 뒤로 가기와 홈.
    //
    // 화면의 뒤로 버튼은 언제나 한 단계 위로 간다 — 대화 → 작품 화면 → 홈. 홈 버튼은 어디서든 홈으로 간다.
    //
    // 전에는 "이 틀이 쌓은 기록의 수를 세어, 있으면 브라우저의 뒤로, 없으면 새로 쌓기"였다. 설정 화면에 다녀오면 이 틀이 새로
    // 떠서 그 수를 0으로 알게 되고, 그때부터 뒤로가 "작품 화면을 새로 쌓기 → 브라우저의 뒤로(대화로 돌아감)"를 번갈아 해서
    // 대화와 작품 화면만 오가고 홈으로는 가지 못했다(2026-12-19 사용자의 원본).
    //
    // 지금은 수를 세지 않는다. 기록을 쌓을 때 "이 기록 아래에 무엇이 있는지"(risuEasyTrail)를 그 기록 자체에 같이 적어 둔다.
    // 그러면 틀이 새로 떠도, 브라우저의 앞으로·뒤로로 옮겨 다녀도 지금 기록이 제 아래를 안다.
    //   · 바로 아래 기록이 가려는 곳이면 브라우저의 뒤로를 쓴다(기록이 깔끔하게 줄어든다).
    //   · 아니거나 모르면(휴대폰에서는 앱이 제 뒤로 가기용 기록을 위에 얹어서 모른다) 지금 기록을 가려는 곳으로 바꾼다.
    // 어느 쪽이든 가려는 곳에 닿는다: 브라우저의 뒤로를 쓴 뒤 도착한 기록이 무엇을 말하든, 또는 도착 신호가 오지 않아도.
    const same = (a: HistoryEntry, b: HistoryEntry) => a.page === b.page && a.chaId === b.chaId
    const here = (): HistoryEntry => ({ page: easyView.page, chaId: easyView.chaId })
    const TRAIL_MOST = 40
    /** What lies under the current history entry, bottom first ([] when it is not known). */
    function trailNow(): HistoryEntry[] {
        try {
            const trail = (history.state as { risuEasyTrail?: unknown } | null)?.risuEasyTrail
            if (!Array.isArray(trail)) return []
            return trail.filter((entry): entry is HistoryEntry => Boolean(entry) && typeof entry.page === 'string' && typeof entry.chaId === 'string')
        } catch {
            return []
        }
    }

    function go(page: EasyPage, chaId = '') {
        if (awaited) return
        const from = here()
        const trail = [...trailNow(), from].slice(-TRAIL_MOST)
        apply(page, chaId)
        try {
            history.pushState({ risuEasy: here(), risuEasyTrail: trail }, '')
        } catch {
            // History can be unavailable in embedded webviews.
        }
    }

    /** The current history entry becomes `want` (nothing is known about what lies under it any more). */
    function settle(want: HistoryEntry) {
        apply(want.page, want.chaId)
        try {
            history.replaceState({ ...(history.state ?? {}), risuEasy: here(), risuEasyTrail: [] }, '')
        } catch {
            // Ignore.
        }
    }

    // A walk down the browser's history that this shell asked for, until its popstate arrives.
    let awaited: { want: HistoryEntry; timer: number } | null = null
    function travel(steps: number, want: HistoryEntry) {
        // (no arrival within a moment: the history was not what the entry said. The place is reached anyway.)
        const timer = window.setTimeout(() => { awaited = null; settle(want) }, 700)
        awaited = { want, timer }
        try {
            history.go(steps)
        } catch {
            window.clearTimeout(timer)
            awaited = null
            settle(want)
        }
    }

    function back() {
        if (awaited) return
        const want: HistoryEntry = easyView.page === 'chat' ? { page: 'detail', chaId: easyView.chaId } : { page: 'home', chaId: '' }
        const below = trailNow().at(-1)
        if (below && same(below, want)) travel(-1, want)
        else settle(want)
    }

    // 홈 버튼. 아래에 홈 기록이 있는 줄 알면 거기까지 내려가고(기록이 줄어든다), 모르면 지금 기록을 홈으로 바꾼다.
    function goHome() {
        if (awaited || easyView.page === 'home') return
        const want: HistoryEntry = { page: 'home', chaId: '' }
        const trail = trailNow()
        const at = trail.findLastIndex((entry) => entry.page === 'home')
        if (at >= 0) travel(at - trail.length, want)
        else settle(want)
    }

    onMount(() => {
        // Settings replaces this shell while open; returning remounts it on the same page.
        if (easyView.page === 'chat' && get(selectedCharID) === -1) apply('detail', easyView.chaId)
        try {
            // (what the entry knows about the entries under it is kept: it is still true)
            history.replaceState({ ...(history.state ?? {}), risuEasy: here() }, '')
        } catch {
            // Ignore.
        }
        const onPop = (event: PopStateEvent) => {
            const entry = event.state?.risuEasy as HistoryEntry | undefined
            if (!awaited && siteUnsaved()) {
                // 방주(g58): 적던 사이트 프롬이 있으면 뒤로 가기도 먼저 묻는다. 화면은 그대로 있으므로, 지나온 기록을 도로 쌓아 둔다.
                if (entry && !same(entry, here())) {
                    try { history.pushState({ risuEasy: here(), risuEasyTrail: [...trailNow(), entry].slice(-TRAIL_MOST) }, '') } catch { /* Ignore. */ }
                }
                // (a moment later: RisuBard's own back handling looks at the same press, and would put a question that is already there away again)
                window.setTimeout(() => void closeSheet(), 0)
                return
            }
            if (awaited) {
                // this shell's own walk has arrived: it goes where it meant to, whatever the entry says
                const { want, timer } = awaited
                window.clearTimeout(timer)
                awaited = null
                if (entry && same(entry, want)) apply(want.page, want.chaId)
                else settle(want)
                return
            }
            apply(entry?.page ?? 'home', entry?.chaId ?? '')
        }
        window.addEventListener('popstate', onPop)
        // 방주(g58): 휴대폰의 뒤로 버튼. RisuBard가 "한 번 더 누르면 종료됩니다"로 넘어가지 않게, 묻는 동안은 여기서 받았다고 알린다.
        const releaseBack = registerAppBack(() => siteUnsaved())
        return () => {
            releaseBack()
            window.removeEventListener('popstate', onPop)
            if (awaited) { window.clearTimeout(awaited.timer); awaited = null }
        }
    })

    function openWork(chaId: string) {
        go('detail', chaId)
    }

    /** The chat given (상태창 찾기 names the one it looked at), or the one of the work that was open last. */
    function continueWork(chaId: string, chatId = '') {
        if (awaited) return
        const there = chatId && DBState.db.characters[findCharacterIndex(chaId)]?.chats?.some((chat) => chat?.id === chatId)
        try {
            if (there) openEasyChat(chaId, chatId)
            go('chat', chaId)
        } catch (cause) {
            notifyError(cause)
        }
    }

    function startChat(options: { fmIndex: number; personaId: string; title: string }) {
        // (a walk through the history is on its way: nothing is made that would not be shown)
        if (awaited) return
        try {
            startEasyChat(easyView.chaId, options)
            go('chat', easyView.chaId)
        } catch (cause) {
            notifyError(cause)
        }
    }

    function openExistingChat(chatId: string) {
        if (awaited) return
        try {
            openEasyChat(easyView.chaId, chatId)
            go('chat', easyView.chaId)
        } catch (cause) {
            notifyError(cause)
        }
    }

    function openEditor(tab: number) {
        const index = findCharacterIndex(easyView.chaId)
        if (index < 0) return
        // The classic editor edits the selected character.
        if (get(selectedCharID) !== index) changeChar(index)
        editorTab = tab
        sheet = 'editor'
    }

    // 방주: the site-prompt editor. It makes or rewrites the work only when its save button is pressed.
    function openSiteEditor(chaId: string) {
        siteChaId = chaId
        sheet = 'site'
    }

    function siteSaved(chaId: string) {
        sheet = null
        go('detail', chaId)
    }

    // 방주(g58): 사이트 프롬 화면만 저장 버튼이 따로 있다(다른 창은 고치는 대로 저장된다). Esc, 창 바깥, X, 뒤로 가기 어느 것으로 닫아도
    // 저장하지 않은 것이 있으면 먼저 묻는다. 전에는 묻지 않고 닫혀서, 길게 적은 설정이 한 번에 없어졌다(2026-12-30에 찾음).
    let siteEditor = $state<{ unsaved: () => boolean } | null>(null)
    let askingToClose = false
    let answeredAt = Number.NEGATIVE_INFINITY
    const siteUnsaved = () => sheet === 'site' && Boolean(siteEditor?.unsaved())

    async function closeSheet() {
        const closing = sheet
        // (the back button that puts the question away must not ask it again)
        if (askingToClose || performance.now() - answeredAt < 400) return
        if (siteUnsaved()) {
            askingToClose = true
            try {
                if (!await alertConfirm('아직 저장하지 않았습니다. 닫으면 여기서 적거나 고친 것이 없어집니다. 닫을까요?')) return
            } finally {
                askingToClose = false
                answeredAt = performance.now()
            }
            // (it was saved, or something else was opened, while the question stood there)
            if (sheet !== closing) return
        }
        sheet = null
        // The work page keeps no character selected, so its edits save like any other.
        if (closing === 'editor' && easyView.page !== 'chat') selectedCharID.set(-1)
    }

    async function addWork() {
        const choice = await alertSelect(['파일에서 가져오기 (.charx · .png · .json)', '빈 작품 새로 만들기', '챗봇 사이트 프롬으로 만들기 (에덴챗 · 루나톡)', '취소'], '작품 추가')
        const before = new Set(DBState.db.characters.map((item) => item?.chaId))
        if (choice === '0') await importCharacter()
        else if (choice === '1') createNewCharacter()
        else if (choice === '2') { openSiteEditor(''); return }
        else return
        const added = DBState.db.characters.filter((item) => item && !before.has(item.chaId))
        const target = added.at(-1)
        if (!target) return
        go('detail', target.chaId)
        if (choice === '1') openEditor(0)
    }
</script>

<!-- 방주: 옆 창이 옆에 서 있는 동안에는 그 폭만큼 자리를 내준다(창이 화면을 가리지 않는다).
     그동안에는 이 틀이 안의 "화면에 고정된" 것들(아래에 붙는 줄 등)의 기준이 된다: 그것들도 좁아진 틀 안에 놓인다. -->
<div
    class="flex h-full w-full flex-col overflow-hidden bg-bgcolor text-textcolor"
    data-easy-shell
    style:padding-top="env(safe-area-inset-top)"
    style:width={easyAddons.dockWidth ? `calc(100% - ${easyAddons.dockWidth}px)` : undefined}
    style:margin-left={easyAddons.dockWidth && easyPrefs.topButtons === 'left' ? `${easyAddons.dockWidth}px` : undefined}
    style:contain={easyAddons.dockWidth ? 'layout' : undefined}
>
    {#if easyView.page === 'home'}
        <EasyHome onOpenWork={openWork} onContinue={continueWork} onAddWork={addWork} onOpenSettings={() => { sheet = 'settings' }} />
    {:else if easyView.page === 'detail'}
        {#key easyView.chaId}
            <EasyWorkDetail
                chaId={easyView.chaId}
                onBack={back}
                onHome={goHome}
                onStart={startChat}
                onOpenChat={openExistingChat}
                onEdit={() => openEditor(0)}
                onEditSite={() => openSiteEditor(easyView.chaId)}
            />
        {/key}
    {:else if easyView.page === 'chat'}
        <EasyChat
            onBack={back}
            onHome={goHome}
            onNewChat={() => go('detail', easyView.chaId)}
            onOpenChats={() => { if (!openChatBeside()) sheet = 'chats' }}
            onOpenEditor={openEditor}
            onOpenSettings={() => { sheet = 'settings' }}
        />
    {/if}
</div>
<!-- 방주: 화면 가장자리의 손잡이와 옆 창(대화 · 작품 · 모듈 · 플러그인). 세 화면 모두에 있다. 창이 옆에 설 때는 위의 틀이 그만큼 좁아진다. -->
<EasyAddonsDock editing={sheet === 'editor'} />

{#if sheet === 'settings'}
    <EasySheet title="간편 모드 설정" onClose={closeSheet}>
        <EasySettings />
    </EasySheet>
{:else if sheet === 'editor' && $selectedCharID >= 0}
    <EasySheet title="작품 설정 · {DBState.db.characters[$selectedCharID]?.name ?? ''}" onClose={closeSheet} wide>
        <EasyWorkEditor bind:tab={editorTab} />
    </EasySheet>
{:else if sheet === 'site'}
    <EasySheet title={siteChaId ? '사이트 프롬으로 고치기' : '챗봇 사이트 프롬으로 만들기'} onClose={closeSheet} wide>
        {#key siteChaId}
            <EasySiteEditor bind:this={siteEditor} chaId={siteChaId} onSaved={siteSaved} />
        {/key}
    </EasySheet>
{:else if sheet === 'chats' && $selectedCharID >= 0}
    <EasySheet title="대화 목록 · 모델 · 채팅 설정" onClose={closeSheet}>
        <div class="p-3">
            <SideChatList bind:chara={DBState.db.characters[$selectedCharID]} />
        </div>
    </EasySheet>
{/if}
