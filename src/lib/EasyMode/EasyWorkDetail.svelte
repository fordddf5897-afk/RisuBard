<script lang="ts">
    import { ArchiveIcon, ArrowLeftIcon, CheckIcon, ChevronDownIcon, CopyPlusIcon, DownloadIcon, FolderIcon, HomeIcon, MessageCircleIcon, PencilIcon, PlayIcon, PuzzleIcon, SettingsIcon, SparklesIcon, TagsIcon, Trash2Icon, UserRoundCogIcon } from '@lucide/svelte'
    import { untrack } from 'svelte'
    import { DBState, openPersonaManager } from 'src/ts/stores.svelte'
    import type { character } from 'src/ts/storage/database.svelte'
    import { listStartSituations, readEasyMeta, startSituationText, toEasyWork, withEasyMeta, withStartTitle, type StartSituation } from 'src/ts/easyMode/works'
    import { defaultPersonaId, listPersonaChoices, saveWorkEdit } from 'src/ts/easyMode/chatStart'
    import { formatPreviewTime, toChatPreviewText } from 'src/ts/risubard/chatPreviewText'
    import { loadChatPreview } from 'src/ts/risubard/chatPreview'
    import { chatLineFor, chatLinesSummary } from 'src/ts/easyMode/chatLines'
    import { askChatLines, keepAppPreview, keptAppPreview } from 'src/ts/easyMode/chatLinesAsk'
    import { alertConfirm, alertInput, alertSelect, notifyError, notifySuccess } from 'src/ts/alert'
    import { NO_FOLDER, folderOfWorks, listFolders, moveWorkToFolder } from 'src/ts/easyMode/folders'
    import EasyImage from './EasyImage.svelte'
    import EasyNotes from './EasyNotes.svelte'
    import EasySheet from './EasySheet.svelte'
    import EasyTagManager from './EasyTagManager.svelte'
    import EasyMakers from './EasyMakers.svelte'
    import { makersLine } from 'src/ts/easyMode/makers'
    import { easyIntro, easyPrefs, openEasyAddons, setIntroNamesOnly } from 'src/ts/easyMode/state.svelte'
    import { BOT_MATERIAL_LIMIT, CAST_EDIT_HINT, CAST_SHOWN, castAsText, castMaterial, castSendingLine, readCastAnswer, readLineAnswer, type CastPerson } from 'src/ts/easyMode/botIntro'
    import { askBotCast, askBotLine } from 'src/ts/easyMode/botIntroAsk'
    import EasyHelperModel from './EasyHelperModel.svelte'
    import { helperNow } from 'src/ts/easyMode/helperModelNow'
    import { EXPORT_KINDS, assetSizes, exportAssetPaths, exportDoneLine, exportProgressLine, exportQuestion, exportRefusal, jsonAbout, jsonRefusal, type ExportKind } from 'src/ts/easyMode/cardExport'
    import { askAssetBytes, exportCardHere } from 'src/ts/easyMode/cardExportRun'
    import { isCharacterHasAssets } from 'src/ts/characterCards'
    import { botToModuleQuestion, countBotToModule, goneTies, isKeptShell } from 'src/ts/easyMode/addons'
    import { clearGoneTies, makeModuleFromBot } from 'src/ts/easyMode/addonsApply'

    interface Props {
        chaId: string
        onBack: () => void
        /** 방주: straight to the easy-mode home, whatever lies under this page. */
        onHome?: () => void
        onStart: (options: { fmIndex: number; personaId: string; title: string }) => void
        onOpenChat: (chatId: string) => void
        onEdit: () => void
        /** 방주: opens the site-prompt editor for a site-based work. */
        onEditSite?: () => void
    }

    let { chaId, onBack, onHome, onStart, onOpenChat, onEdit, onEditSite }: Props = $props()
    // 방주: this work's tags, edited in a sheet of their own.
    let editingTags = $state(false)
    let editingMakers = $state(false)
    // 방주: the buttons of the top row at the left end (간편 모드 설정 → 윗줄 버튼 자리).
    const topLeft = $derived(easyPrefs.topButtons === 'left')

    const chara = $derived(DBState.db.characters.find((item) => item?.chaId === chaId) as character | undefined)
    const work = $derived(chara ? toEasyWork(chara, DBState.db.characters.indexOf(chara)) : undefined)
    const userName = $derived(DBState.db.username || '나')
    const situations = $derived(chara ? listStartSituations(chara, { user: userName }) : [])
    // 방주(g36): 시작 상황 펼쳐 보기. 목록은 두 줄만 보여 줘서, 긴 시작 상황은 무슨 내용인지 알려면 대화를 새로 만들어야 했다.
    // 펼치면 그 첫 메시지 전체를 글로(꾸밈·그림 없이) 그 자리에서 보여 준다. 읽기만 한다: 고르는 것은 그대로 왼쪽 동그라미.
    let startOpen = $state<{ chaId: string; fmIndex: number } | null>(null)
    const startOpenText = $derived(startOpen && chara && startOpen.chaId === chaId ? startSituationText(chara, startOpen.fmIndex, { user: userName }) : '')
    const personas = $derived(listPersonaChoices(chara))
    // 방주: modules tied to this bot. An id whose module is no longer in the app is counted apart (it does nothing).
    const tiedIds = $derived(chara?.modules ?? [])
    const tiedGone = $derived(goneTies(tiedIds, DBState.db.modules).length)
    const tiedHere = $derived(tiedIds.length - tiedGone)
    // tied modules whose inside is in the archive: their shell is in the app, but they do nothing until they are brought back
    const tiedKept = $derived((DBState.db.modules ?? []).filter((module) => isKeptShell(module) && tiedIds.some((id) => id === module.id || id === module.namespace)))

    async function clearGone() {
        if (!tiedGone) return
        if (!await alertConfirm(`이 작품에 묶여 있지만 앱에 없는 모듈 ${tiedGone}개의 흔적을 지웁니다.\n\n지워진 모듈이라 지금도 작동하지 않으므로 대화에는 달라지는 것이 없습니다. 보관함에 있는 모듈은 해당하지 않습니다(껍데기가 앱에 남아 있습니다).\n\n지울까요?`)) return
        const cleared = clearGoneTies(chaId)
        if (cleared) notifySuccess(`없어진 모듈의 흔적 ${cleared}개를 지웠습니다.`)
    }

    async function toModule() {
        if (!chara) return
        if (!await alertConfirm(botToModuleQuestion(chara.name, countBotToModule(chara)))) return
        const made = makeModuleFromBot(chaId)
        if (made) notifySuccess(`모듈 "${made.name}"을(를) 만들었습니다. 꺼진 채로 모듈 목록에 있습니다.`)
        else notifyError('모듈로 만들지 못했습니다.')
    }

    // The work's folder (RisuAI's own folder list).
    const folders = $derived(work ? listFolders(DBState.db.characterOrder, [work]) : [])
    const folderId = $derived(folderOfWorks(DBState.db.characterOrder).get(chaId) ?? NO_FOLDER)
    const folderName = $derived(folders.find((item) => item.id === folderId)?.name ?? '')

    async function chooseFolder() {
        const options = [...folders.map((item) => (item.id === folderId ? `${item.name} (지금)` : item.name)), folderId === NO_FOLDER ? '폴더 없음 (지금)' : '폴더에서 빼기', '취소']
        const answer = await alertSelect(options, '폴더 고르기')
        // The dialog answers with the number of the chosen line; anything else means it was closed.
        if (!/^\d+$/.test(String(answer))) return
        const picked = Number(answer)
        if (picked > folders.length) return
        moveWorkToFolder(DBState.db, chaId, picked === folders.length ? NO_FOLDER : folders[picked].id)
    }

    let selectedStart = $state<number | null>(null)
    let selectedPersona = $state<string | null>(null)
    let notesExpanded = $state(false)
    let showAllChats = $state(false)

    const activeStart = $derived(
        selectedStart ?? situations.find((item) => item.isDefault)?.fmIndex ?? situations[0]?.fmIndex ?? -1
    )
    const activePersona = $derived(selectedPersona ?? defaultPersonaId(chara))
    const activeSituation = $derived(situations.find((item) => item.fmIndex === activeStart))

    // Chat history with the last message of each chat. Empty chats (for example the
    // one RisuAI makes when a card is imported) are left out, like on chat sites.
    //
    // 방주 (2026-12-18): 예전에는 대화마다 서버에 미리보기를 묻고 전부 올 때까지 아무것도 보여 주지 않았다. 사용자의 NAS에서
    // 메시지가 없는 대화 하나의 미리보기가 3초 넘게 걸려(서버가 저장 자료 전체를 다시 풀어 읽었다) 대화 기록과 "이어하기"가
    // 3~5초 늦게 떴다. 지금은:
    //   1) 앱이 내용을 들고 있는 대화는 바로 그린다.
    //   2) 나머지는 방주의 길에 한 번 묻는다(대화의 끝만 읽고, 느린 길로는 가지 않는다 — chatLines.ts).
    //   3) 그 길이 말해 주지 못한 대화만 RisuBard의 길로 하나씩 묻고, 오는 대로 목록에 넣는다(다른 줄을 붙잡지 않는다).
    // "이어하기"는 가장 최근 대화를 여는 버튼이라, 모든 대화를 알게 된 뒤에만 보인다(덜 알고 고르면 엉뚱한 대화가 열린다).
    interface HistoryRow { id: string; name: string; preview: string; time: number; order: number }
    let history = $state<HistoryRow[]>([])
    let historyLoaded = $state(false)

    $effect(() => {
        const target = chara
        if (!target) return
        const names = { user: userName, char: target.nickname || target.name }
        const entries = (target.chats ?? [])
            .map((chat, index) => ({ chat, index }))
            .filter(({ chat }) => !!chat?.id)
            .slice(0, 60)
        let alive = true
        const rows = new Map<string, HistoryRow>()
        // (when this runs again for the same work — a chat was just loaded, say — the lines already shown stay until the new answer comes)
        const shown = new Map(untrack(() => history).map((row) => [row.id, row]))
        const publish = () => {
            if (!alive) return
            history = [...rows.values()].sort((a, b) => (b.time - a.time) || (a.order - b.order))
        }
        const bare = (chat: (typeof entries)[number]['chat'], index: number): HistoryRow => ({ id: chat.id!, name: chat.name || '이름 없는 대화', preview: '', time: 0, order: index })
        const withLast = (row: HistoryRow, last: { role?: string; data?: string; time?: number }): HistoryRow => {
            const text = toChatPreviewText(last.data ?? '', names).replace(/\s+/g, ' ')
            return { ...row, preview: last.role === 'user' ? `나: ${text}` : text, time: last.time ?? 0 }
        }
        // RisuBard's own preview for one chat (from the app's memory when the chat is loaded, else from the server)
        const appRow = async (chat: (typeof entries)[number]['chat'], index: number): Promise<HistoryRow | null> => {
            const row = bare(chat, index)
            try {
                const preview = await loadChatPreview(target, chat, index)
                const last = preview?.lastMessage
                if (preview && !last) return null
                return last ? withLast(row, last) : row
            } catch {
                return row
            }
        }
        const settle = (pending: Array<Promise<void>>) => {
            void Promise.all(pending).then(() => { if (alive) historyLoaded = true })
        }

        // 1) chats the app holds: at once
        const waiting = entries.filter(({ chat }) => chat._placeholder)
        const loaded = entries.filter(({ chat }) => !chat._placeholder).map(async ({ chat, index }) => {
            const row = await appRow(chat, index)
            if (row) rows.set(row.id, row)
        })
        void Promise.all(loaded).then(async () => {
            for (const { chat } of waiting) { const before = shown.get(chat.id!); if (before) rows.set(before.id, before) }
            publish()
            if (!alive) return
            if (!waiting.length) { historyLoaded = true; return }
            // 2) the rest: one question
            const askedAt = performance.now()
            const answer = await askChatLines(target.chaId)
            if (!alive) return
            const slow: typeof waiting = []
            for (const item of waiting) {
                const verdict = chatLineFor(item.chat.id!, answer)
                if (verdict.kind === 'row') rows.set(item.chat.id!, withLast(bare(item.chat, item.index), verdict.last))
                else if (verdict.kind === 'leave-out') rows.delete(item.chat.id!)
                else slow.push(item)
            }
            publish()
            console.info(chatLinesSummary(waiting.map((item) => item.chat.id!), answer, performance.now() - askedAt))
            // 3) what could not be told: RisuBard's way, each into the list as it comes
            settle(slow.map(async ({ chat, index }) => {
                const key = `${target.chaId}\0${chat.id}`
                const before = keptAppPreview<HistoryRow | null>(key)
                const row = before ? before.value : await appRow(chat, index)
                if (!before) keepAppPreview(key, row)
                if (!alive) return
                if (row) rows.set(row.id, { ...row, order: index })
                else rows.delete(chat.id!)
                publish()
            }))
        })
        return () => { alive = false }
    })

    async function renameSituation(situation: StartSituation) {
        if (!chara) return
        const next = await alertInput('시작 상황 제목 (비우면 그대로 둡니다)', [], situation.hasCustomTitle ? situation.title : '')
        // The input dialog returns '' for both cancel and an empty answer.
        if (!next?.trim()) return
        chara.extentions = withStartTitle(chara, situation.fmIndex, next)
        saveWorkEdit(chara.chaId)
    }

    // ---- 방주: 카드 내보내기. 카드의 내용은 RisuBard의 내보내기(exportCharacterCard)가 만든다. 작품은 바꾸지 않는다. ----
    // 어떤 파일로 할지는 이 화면 안의 상자에서 고른다(RisuBard의 고르는 창은 "선택된 캐릭터"가 있어야 그려지고,
    // 공용 고르는 창은 긴 글을 줄바꿈하지 않아 글이 삐져나왔다). 파일은 바깥 페이지·팝업 없이 넘긴다(cardExportRun.ts).
    const exportBlocked = $derived(exportRefusal(chara?.license))
    // 방주(g37): 내보낼 수 없는 작품의 버튼은 흐리게 보이되 눌린다 — 누르면 까닭이 화면에 나온다.
    // (g36까지는 버튼이 꺼져 있고 까닭은 마우스를 올렸을 때 뜨는 글에만 있어서, 그냥 죽은 버튼으로 보였다. 2026-12-19 사용자)
    let exportWhy = $state(false)
    let exportOpen = $state(false)
    let exporting = $state('')
    let exportLine = $state('')
    let exportFailed = $state(false)
    const exportAsks = $derived(exportOpen && chara ? exportQuestion(isCharacterHasAssets(chara)) : '')
    // 방주(g36): JSON은 에셋을 전부 글자로 바꿔 한 덩어리에 넣어서, 에셋이 큰 작품은 다 읽은 끝에 실패한다.
    // 상자를 열 때 이 작품 에셋의 크기 합을 서버에 물어(크기만) 너무 크면 JSON 버튼을 누르기 전에 막고 까닭을 말한다.
    // 크기를 모르면(옛 서버, 연결 끊김) 막지 않는다. 그때 실패하면 까닭을 우리말로 말한다(cardExportRun.ts).
    let exportAssets = $state<{ chaId: string; bytes: number; known: number; byExt: Record<string, number> } | null>(null)
    $effect(() => {
        // asked anew each time the box is opened (the assets may have been changed in 작품 설정 meanwhile)
        if (!exportOpen) { exportAssets = null; return }
        const id = chaId
        // (only the few fields that name stored files are read, and reading them here does not tie this to the work's every change)
        const paths = untrack(() => (chara ? exportAssetPaths(chara) : null))
        if (!paths) return
        void askAssetBytes(paths).then((answer) => {
            if (answer && untrack(() => exportOpen) && chaId === id) exportAssets = { chaId: id, ...answer }
        })
    })
    // (앱의 "이미지 압축"이 켜져 있으면 png·jpg·gif·bmp는 들어가면서 줄어든다: 줄지 않는 것만으로 넘을 때만 막는다)
    const exportSizes = $derived(exportAssets && exportAssets.chaId === chaId ? assetSizes(exportAssets, DBState.db.imageCompression !== false) : null)
    const jsonBlocked = $derived(jsonRefusal(exportSizes))
    const jsonSays = $derived(jsonBlocked || jsonAbout(exportSizes))
    async function exportCard(kind: ExportKind) {
        if (exportBlocked || exporting) return
        if (kind.id === 'json' && jsonBlocked) return
        const now = (DBState.db.characters ?? []).find((item) => item?.chaId === chaId)
        if (!now) { notifyError('작품을 찾지 못했습니다. 그사이에 지워졌거나 옮겨졌습니다.'); return }
        exporting = kind.id
        exportFailed = false
        exportLine = exportProgressLine('', 0, 0)
        try {
            // A copy of this one work is handed over: the export empties fields of what it is given, and the work itself must stay as it is.
            const outcome = await exportCardHere($state.snapshot(now) as character, kind, (step, percent, bytes) => { exportLine = exportProgressLine(step, percent, bytes) })
            if (outcome.ok) {
                // (JSON: the app hands the file over itself and says so itself)
                exportLine = outcome.fileName ? exportDoneLine(outcome.fileName, outcome.bytes) : 'JSON 파일을 브라우저에 넘겼습니다. 브라우저의 다운로드 폴더에 있습니다.'
                if (outcome.fileName) notifySuccess(exportLine)
            } else {
                exportFailed = true
                exportLine = `카드를 내보내지 못했습니다${outcome.error ? `: ${outcome.error}` : '. 까닭은 방금 뜬 창에 있습니다.'}`
                if (!outcome.shown) notifyError(exportLine)
            }
        }
        catch (error) {
            exportFailed = true
            exportLine = `카드를 내보내지 못했습니다: ${error instanceof Error ? error.message : String(error)}`
            notifyError(exportLine)
        }
        finally { exporting = '' }
    }

    // AI 도우미에 쓸 모델을 아직 고르지 않았으면 "받기"를 누를 수 없다(상자의 맨 앞에서 고른다).
    const noHelper = $derived(helperNow().kind === 'none')

    // ---- 방주: AI 한 줄 소개·등장인물. 보조 모델에 가는 글은 botIntro.ts의 승인받은 지시문과 작품 설정의 일부뿐이다.
    //      답은 보여 주기만 하고, 사용자가 넣겠다고 할 때만 작품에 넣는다. ----
    let aiOpen = $state(false)
    // 무엇을 받을지 고르는 탭. 고르기만 하고 보내지 않는다 — 보내는 것은 "시작"(과 결과 뒤의 "다시 받기")뿐이다.
    let aiPick = $state<'line' | 'cast'>('line')
    let ai = $state<{ kind: 'line' | 'cast'; busy: boolean; text: string; people: CastPerson[]; error: string } | null>(null)
    let aiStopper: AbortController | null = null
    let castOpen = $state(false)
    const cast = $derived(chara ? readEasyMeta(chara).cast ?? [] : [])
    // what would go to the model for the cast (worked out only while the box is open)
    const castInfo = $derived(aiOpen && chara ? castMaterial(chara, BOT_MATERIAL_LIMIT, easyIntro.namesOnly) : null)
    async function askAi(kind: 'line' | 'cast') {
        if (!chara || ai?.busy) return
        const stopper = new AbortController()
        aiStopper = stopper
        ai = { kind, busy: true, text: '', people: [], error: '' }
        if (handEdit && handEdit.what !== 'cast') handEdit = null
        const bot = $state.snapshot(chara) as object
        const outcome = kind === 'line' ? await askBotLine(bot, stopper.signal) : await askBotCast(bot, stopper.signal, easyIntro.namesOnly)
        // (stopped, or the page moved on: this answer is not shown)
        if (aiStopper !== stopper || !ai?.busy || ai.kind !== kind) return
        ai = { kind, busy: false, text: 'text' in outcome && outcome.ok ? outcome.text : '', people: 'people' in outcome && outcome.ok ? outcome.people : [], error: outcome.ok ? '' : outcome.error }
    }
    function dropAi() {
        aiStopper?.abort()
        aiStopper = null
        ai = null
        if (handEdit && handEdit.what !== 'cast') handEdit = null
    }
    async function useAi() {
        const now = ai
        if (!chara || !now || now.busy || now.error) return
        if (now.kind === 'line') {
            if (!now.text) return
            const before = readEasyMeta(chara).subtitle?.trim() ?? ''
            if (before && before !== now.text && !await alertConfirm(`지금 한 줄 소개를 AI가 쓴 것으로 바꿉니다.\n\n지금: ${before}\n\n바꿀까요?`)) return
            chara.extentions = withEasyMeta(chara.extentions, { subtitle: now.text })
            saveWorkEdit(chara.chaId)
            ai = null
            notifySuccess('한 줄 소개에 넣었습니다.')
            return
        }
        if (!now.people.length) return
        if (cast.length && !await alertConfirm(`지금 적혀 있는 등장인물 ${cast.length}명을 새로 받은 ${now.people.length}명으로 바꿉니다.\n\n바꿀까요?`)) return
        chara.extentions = withEasyMeta(chara.extentions, { cast: now.people.map((person) => ({ name: person.name, note: person.note })) })
        saveWorkEdit(chara.chaId)
        ai = null
        notifySuccess(`등장인물 ${now.people.length}명을 넣었습니다.`)
    }
    // 방주(g36): 손으로 고치기(연필 버튼). 모델이 쓴 답을 넣기 전에 고치거나, 이미 넣어 둔 등장인물을 고친다.
    // 고친 글은 모델에게 가지 않는다. 등장인물은 "이름: 설명"을 한 줄에 한 명씩 적는 글로 고치고, 모델의 답을 읽을 때와 같은 규칙으로 다시 읽는다.
    let handEdit = $state<{ what: 'ai-line' | 'ai-cast' | 'cast'; text: string; note: string } | null>(null)
    function startHandEdit(what: 'ai-line' | 'ai-cast' | 'cast') {
        if (what === 'cast') handEdit = { what, text: castAsText(cast), note: '' }
        else if (ai && !ai.busy && !ai.error) handEdit = { what, text: what === 'ai-line' ? ai.text : castAsText(ai.people), note: '' }
    }
    function keepHandEdit() {
        const now = handEdit
        if (!now || !chara) return
        if (now.what === 'ai-line') {
            const line = readLineAnswer(now.text)
            if (!line) { handEdit = { ...now, note: '글이 비어 있습니다. 한 줄을 적어 주세요.' }; return }
            if (ai && ai.kind === 'line') ai = { ...ai, text: line }
            handEdit = null
            return
        }
        const people = readCastAnswer(now.text)
        if (!people.length) { handEdit = { ...now, note: now.what === 'cast' ? '한 명도 적혀 있지 않습니다. 모두 지우려면 "취소"를 누른 뒤 "등장인물 지우기"를 쓰세요.' : '한 명도 적혀 있지 않습니다.' }; return }
        if (now.what === 'ai-cast') {
            if (ai && ai.kind === 'cast') ai = { ...ai, people }
            handEdit = null
            return
        }
        chara.extentions = withEasyMeta(chara.extentions, { cast: people.map((person) => ({ name: person.name, note: person.note })) })
        saveWorkEdit(chara.chaId)
        handEdit = null
        notifySuccess(`등장인물 ${people.length}명으로 고쳤습니다.`)
    }
    async function clearCast() {
        if (!chara || !cast.length) return
        if (!await alertConfirm(`이 작품에 적어 둔 등장인물 ${cast.length}명을 지웁니다.\n\n작품의 설정(로어북, 설명)은 그대로입니다. 지울까요?`)) return
        chara.extentions = withEasyMeta(chara.extentions, { cast: undefined })
        saveWorkEdit(chara.chaId)
    }

    async function editSubtitle() {
        if (!chara) return
        const current = readEasyMeta(chara).subtitle ?? ''
        const next = await alertInput('한 줄 소개 (비우면 그대로 둡니다)', [], current)
        if (!next?.trim()) return
        chara.extentions = withEasyMeta(chara.extentions, { subtitle: next.trim() })
        saveWorkEdit(chara.chaId)
    }

    function start() {
        onStart({ fmIndex: activeStart, personaId: activePersona, title: activeSituation?.hasCustomTitle ? activeSituation.title : '' })
    }
</script>

{#if !chara || !work}
    <div class="flex h-full flex-col items-center justify-center gap-3 text-textcolor2">
        <p>작품을 찾을 수 없어요.</p>
        <button type="button" class="rounded-full border border-darkborderc px-4 py-2" onclick={onBack}>홈으로</button>
    </div>
{:else}
<div class="relative flex h-full w-full flex-col" data-easy-detail={chaId}>
    <header class="absolute inset-x-0 top-0 z-10 flex h-14 items-center gap-2 px-2 md:static md:border-b md:border-darkborderc">
        <button type="button" class="flex h-10 w-10 items-center justify-center rounded-full bg-darkbg/80 backdrop-blur-sm hover:bg-selected md:bg-transparent" aria-label="뒤로" style:order={topLeft ? -2 : undefined} onclick={onBack}>
            <ArrowLeftIcon size={20} />
        </button>
        <!-- 방주(g36): 홈 버튼. 뒤로 버튼 바로 옆(윗줄 버튼을 왼쪽에 두었을 때는 뒤로와 "작품 설정" 사이). -->
        {#if onHome}
            <button type="button" class="flex h-10 w-10 items-center justify-center rounded-full bg-darkbg/80 backdrop-blur-sm hover:bg-selected md:bg-transparent" aria-label="간편 모드 홈으로" title="홈으로" style:order={topLeft ? -2 : undefined} data-easy-go-home onclick={onHome}>
                <HomeIcon size={20} />
            </button>
        {/if}
        <span class="hidden min-w-0 flex-1 truncate text-base font-semibold md:block">{work.name}</span>
        <span class="flex-1 md:hidden"></span>
        <!-- 방주: 윗줄 버튼 묶음. 설정에서 "왼쪽"을 고르면 뒤로 버튼 바로 옆으로 온다. -->
        <div class="flex shrink-0 items-center gap-2" style:order={topLeft ? -1 : undefined} data-easy-top-actions={topLeft ? 'left' : 'right'}>
        {#if work.siteBased && onEditSite}
            <!-- 방주: a site-based work is edited in the same fields it was made in. -->
            <button type="button" class="flex h-10 items-center gap-1.5 rounded-full bg-darkbg/80 px-3 text-sm backdrop-blur-sm hover:bg-selected" data-easy-edit-site onclick={onEditSite}>
                <PencilIcon size={16} />
                사이트 프롬 고치기
            </button>
        {/if}
        <button type="button" class="flex h-10 items-center gap-1.5 rounded-full bg-darkbg/80 px-3 text-sm backdrop-blur-sm hover:bg-selected" data-easy-work-settings onclick={onEdit}>
            <SettingsIcon size={16} />
            작품 설정
        </button>
        </div>
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-28" data-easy-detail-scroll>
        <div class="mx-auto w-full max-w-5xl md:grid md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:gap-8 md:px-6 md:pt-6">
            <div class="md:sticky md:top-6 md:self-start">
                <div class="relative w-full overflow-hidden bg-darkbg md:rounded-2xl md:border md:border-darkborderc">
                    <EasyImage src={work.image} alt={work.name} fallback={work.name} className="aspect-[4/3] max-h-[44vh] w-full object-cover text-6xl md:aspect-[3/4] md:max-h-none" />
                    <div class="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-bgcolor to-transparent md:hidden"></div>
                </div>
            </div>

            <div class="min-w-0 px-4 md:px-0">
                <h1 class="relative -mt-6 text-2xl font-bold leading-tight md:mt-0 md:text-3xl">{work.name}</h1>
                <button type="button" class="mt-1 flex max-w-full items-center gap-1 text-start text-sm text-textcolor2 hover:text-textcolor" onclick={editSubtitle}>
                    <span class="min-w-0 truncate">{work.subtitle || '한 줄 소개 추가'}</span>
                    <PencilIcon size={12} class="shrink-0 opacity-60" />
                </button>
                {#if work.creator}
                    <p class="mt-1 text-xs text-textcolor2">@{work.creator}</p>
                {/if}
                <!-- 방주: who made it (community id, Realm id), written down by the user. -->
                <button type="button" class="mt-1 flex max-w-full items-center gap-1 text-start text-xs text-textcolor2 hover:text-textcolor" data-easy-edit-makers onclick={() => { editingMakers = true }}>
                    <span class="min-w-0 truncate">{makersLine(work.makers) || '만든 사람 적기'}</span>
                    <PencilIcon size={11} class="shrink-0 opacity-60" />
                </button>
                {#if work.siteBased}
                    <p class="mt-2 inline-flex rounded-full border border-darkborderc px-2.5 py-0.5 text-xs text-textcolor2" data-easy-site-badge>사이트 기반</p>
                {/if}
                {#if folders.length}
                    <button type="button" class="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-darkborderc bg-darkbg px-3 py-1 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" data-easy-work-folder onclick={chooseFolder}>
                        <FolderIcon size={13} class="shrink-0" />
                        <span class="min-w-0 truncate">{folderName ? `폴더: ${folderName}` : '폴더에 넣기'}</span>
                    </button>
                {/if}
                <div class="mt-3 flex flex-wrap items-center gap-1.5" data-easy-work-tags>
                    {#each [...new Set(work.tags)] as tag (tag)}
                        <span class="rounded-full bg-darkbutton px-2.5 py-0.5 text-xs text-textcolor2">#{tag}</span>
                    {/each}
                    <!-- 방주: add or take away this work's tags. -->
                    <button type="button" class="inline-flex items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" data-easy-edit-tags onclick={() => { editingTags = true }}>
                        <TagsIcon size={12} class="shrink-0" />
                        {work.tags.length ? '태그 고치기' : '태그 넣기'}
                    </button>
                </div>

                <!-- 방주: 이 봇에 묶인 모듈(RisuBard의 봇별 모듈 목록)과, 이 작품으로 모듈 만들기. -->
                <div class="mt-2 flex flex-wrap items-center gap-1.5" data-easy-work-addons>
                    <!-- 방주: 이 작품을 캐릭터 카드 파일로 내보낸다(RisuBard의 내보내기를 그대로 부른다: 형식을 고르는 창이 뜬다). -->
                    <button type="button" class="inline-flex items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor disabled:opacity-50"
                        class:opacity-50={Boolean(exportBlocked)} aria-disabled={Boolean(exportBlocked)} aria-expanded={exportBlocked ? exportWhy : exportOpen} title={exportBlocked || '이 작품을 캐릭터 카드 파일(CHARX · PNG · JSON)로 내보냅니다. 어떤 파일로 할지는 아래에 열리는 상자에서 고릅니다. 작품은 바뀌지 않습니다.'} data-easy-work-export onclick={() => { if (exportBlocked) { exportWhy = !exportWhy; return } exportOpen = !exportOpen; if (!exportOpen && !exporting) exportLine = '' }}>
                        <DownloadIcon size={12} class="shrink-0" />
                        카드 내보내기
                    </button>
                    <button type="button" class="inline-flex items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" data-easy-work-modules onclick={() => openEasyAddons('modules')}>
                        <PuzzleIcon size={12} class="shrink-0" />
                        {tiedHere ? `묶인 모듈 ${tiedHere}개` : '모듈 묶기'}{tiedGone ? ` (없어진 모듈 ${tiedGone}개)` : ''}
                    </button>
                    {#if tiedGone}
                        <button type="button" class="inline-flex items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" title="지워진 모듈을 가리키는 묶음만 이 작품에서 지웁니다" data-easy-work-clear-gone onclick={clearGone}>
                            <Trash2Icon size={12} class="shrink-0" />
                            없어진 모듈 흔적 지우기
                        </button>
                    {/if}
                    {#if tiedKept.length}
                        <button type="button" class="inline-flex items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" title={`보관함에 있어서 지금은 작동하지 않습니다: ${tiedKept.map((module) => module.name || '(이름 없음)').join(', ')}`} data-easy-work-kept onclick={() => openEasyAddons('modules', true)}>
                            <ArchiveIcon size={12} class="shrink-0" />
                            보관 중인 모듈 {tiedKept.length}개 (작동 안 함)
                        </button>
                    {/if}
                    <button type="button" class="inline-flex items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" data-easy-work-to-module onclick={toModule}>
                        <CopyPlusIcon size={12} class="shrink-0" />
                        모듈로 만들기
                    </button>
                    <button type="button" class="inline-flex items-center gap-1 rounded-full border border-darkborderc bg-darkbg px-2.5 py-0.5 text-xs text-textcolor2 hover:border-borderc hover:text-textcolor" aria-expanded={aiOpen} data-easy-work-ai-open onclick={() => { aiOpen = !aiOpen; if (!aiOpen) dropAi() }}>
                        <SparklesIcon size={12} class="shrink-0" />
                        AI 소개
                    </button>
                </div>

                <!-- 방주: 카드 내보내기. 종류의 이름은 짧게, 설명은 그 아래 줄에(줄바꿈된다. 옆으로 밀리지 않는다). -->
                {#if exportBlocked && exportWhy}
                    <p class="mt-2 break-words rounded-md border border-darkborderc bg-darkbg p-3 text-xs leading-relaxed text-draculared" role="status" data-easy-work-export-blocked>{exportBlocked} 작품에는 아무 문제가 없습니다.</p>
                {/if}
                {#if exportOpen && !exportBlocked}
                    <div class="mt-2 rounded-md border border-darkborderc bg-darkbg p-3 text-xs" data-easy-work-export-box>
                        <p class="break-words text-textcolor2" data-easy-work-export-asks>{exportAsks}</p>
                        <div class="mt-2 flex flex-col gap-1.5">
                            {#each EXPORT_KINDS as kind (kind.id)}
                                <button type="button" class="w-full min-w-0 rounded-md border border-darkborderc px-3 py-2 text-left hover:border-borderc disabled:opacity-50" disabled={Boolean(exporting) || (kind.id === 'json' && Boolean(jsonBlocked))} data-easy-work-export-kind={kind.id} onclick={() => exportCard(kind)}>
                                    <span class="block break-words text-sm font-medium text-textcolor">{kind.name}{exporting === kind.id ? ' — 만드는 중' : ''}</span>
                                    <span class="mt-0.5 block break-words text-textcolor2">{kind.about}</span>
                                    {#if kind.id === 'json' && jsonSays}
                                        <span class="mt-0.5 block break-words {jsonBlocked ? 'text-draculared' : 'text-textcolor2'}" data-easy-work-export-json-says>{jsonSays}</span>
                                    {/if}
                                </button>
                            {/each}
                        </div>
                        {#if exportLine}
                            <p class="mt-2 break-words {exportFailed ? 'text-draculared' : 'text-textcolor'}" role="status" data-easy-work-export-line>{exportLine}</p>
                        {/if}
                        {#if exporting}
                            <p class="mt-1 text-textcolor2">그림이 많은 작품은 시간이 걸립니다. 끝날 때까지 이 화면에 머물러 주세요.</p>
                        {/if}
                        <div class="mt-2 flex justify-end">
                            <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc disabled:opacity-50" disabled={Boolean(exporting)} data-easy-work-export-close onclick={() => { exportOpen = false; exportLine = '' }}>닫기</button>
                        </div>
                    </div>
                {/if}

                <!-- 방주: 고른 모델(AI 도우미 모델)에게 한 줄 소개와 등장인물을 부탁한다. 답은 먼저 보여 주고, 넣겠다고 할 때만 넣는다. -->
                {#if aiOpen}
                    <div class="mt-2 rounded-md border border-darkborderc bg-darkbg p-3 text-xs" data-easy-work-ai>
                        <p class="text-textcolor2">아래에서 고른 모델에게 부탁합니다. 답은 먼저 보여 드리고, 넣겠다고 하실 때만 작품에 넣습니다.</p>
                        <!-- 맨 앞: 어느 모델에게 부탁할지. 결과가 마음에 안 들면 여기서 다른 모델로 바꿔 다시 받는다(기본값은 간편 설정에서 정한다). -->
                        <div class="mt-2"><EasyHelperModel here showLine /></div>
                        <!-- 둘째: 무엇을 받을지. 눌러도 보내지 않는다(고르기만 한다). -->
                        <div class="mt-2 flex flex-wrap items-center gap-2">
                            <span class="shrink-0 text-textcolor2">받을 것</span>
                            <div class="inline-flex max-w-full flex-wrap gap-1" role="tablist" aria-label="받을 것" data-easy-work-ai-picks>
                                <button type="button" role="tab" aria-selected={aiPick === 'line'} class="whitespace-nowrap rounded-md border px-2.5 py-1 {aiPick === 'line' ? 'border-borderc bg-selected text-textcolor' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}" disabled={Boolean(ai?.busy)} data-easy-work-ai-pick="line" onclick={() => { aiPick = 'line' }}>한 줄 소개</button>
                                <button type="button" role="tab" aria-selected={aiPick === 'cast'} class="whitespace-nowrap rounded-md border px-2.5 py-1 {aiPick === 'cast' ? 'border-borderc bg-selected text-textcolor' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}" disabled={Boolean(ai?.busy)} data-easy-work-ai-pick="cast" onclick={() => { aiPick = 'cast' }}>등장인물</button>
                            </div>
                            {#if aiPick === 'cast'}
                                <label class="inline-flex items-center gap-1 text-textcolor2" title="켜면 등장인물을 받을 때 로어북 항목의 내용은 보내지 않고 이름만 보냅니다. 모델이 내용 때문에 거절할 때 씁니다.">
                                    <input type="checkbox" checked={easyIntro.namesOnly} data-easy-work-ai-names-only onchange={(event) => setIntroNamesOnly(event.currentTarget.checked)} />
                                    항목 이름만 보내기
                                </label>
                            {/if}
                        </div>
                        <p class="mt-2 break-words text-textcolor2" data-easy-work-ai-sending>
                            {#if aiPick === 'line'}
                                보내는 것: 작품 이름, 설명의 앞부분, 첫 메시지의 앞부분(합쳐서 6,000자까지).
                            {:else}
                                보내는 것: 작품 이름과 {castInfo ? castSendingLine(castInfo, easyIntro.namesOnly) : ''} (합쳐서 6,000자까지. 첫 메시지와 대화는 보내지 않습니다.)
                            {/if}
                        </p>
                        <!-- 셋째: 시작. 이 버튼을 눌러야 모델로 나간다. -->
                        <div class="mt-2 flex flex-wrap items-center gap-2">
                            <button type="button" class="shrink-0 whitespace-nowrap rounded-md bg-selected px-4 py-1.5 text-sm font-medium text-textcolor hover:opacity-90 disabled:opacity-50" disabled={Boolean(ai?.busy) || noHelper || (aiPick === 'cast' && castInfo?.from === 'none')} data-easy-work-ai-start onclick={() => askAi(aiPick)}>시작</button>
                            <span class="min-w-[min(10rem,100%)] flex-1 break-words text-textcolor2" data-easy-work-ai-start-note>
                                {#if noHelper}위에서 모델을 골라야 시작할 수 있습니다.
                                {:else if aiPick === 'cast' && castInfo?.from === 'none'}보낼 것이 없어 시작할 수 없습니다(까닭은 바로 위 줄에).
                                {:else}<b>시작</b>을 눌러야 {aiPick === 'line' ? '한 줄 소개' : '등장인물'}를 부탁합니다. 위의 것들은 고르기만 합니다.{/if}
                            </span>
                        </div>
                        {#if ai}
                            <div class="mt-2 rounded-md border border-darkborderc p-2" data-easy-work-ai-box data-easy-work-ai-kind={ai.kind}>
                                {#if ai.busy}
                                    <div class="flex flex-wrap items-center gap-2">
                                        <span class="min-w-0 flex-1 text-textcolor2">모델의 답을 기다리는 중입니다.</span>
                                        <button type="button" class="shrink-0 rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-ai-stop onclick={dropAi}>그만</button>
                                    </div>
                                {:else if ai.error}
                                    <div class="flex flex-wrap items-center gap-2">
                                        <span class="min-w-0 flex-1 break-words text-textcolor2" data-easy-work-ai-error>{ai.kind === 'line' ? '한 줄 소개' : '등장인물'}를 받지 못했습니다: {ai.error}</span>
                                        <button type="button" class="shrink-0 rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc disabled:opacity-50" disabled={noHelper} data-easy-work-ai-again onclick={() => { if (ai) askAi(ai.kind) }}>다시 받기</button>
                                        <button type="button" class="shrink-0 rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" onclick={dropAi}>닫기</button>
                                    </div>
                                {:else}
                                    <p class="text-textcolor2">모델이 쓴 {ai.kind === 'line' ? '한 줄 소개' : `등장인물 ${ai.people.length}명`}입니다. 아직 어디에도 넣지 않았습니다.</p>
                                    {#if handEdit && handEdit.what !== 'cast'}
                                        <!-- 방주(g36): 넣기 전에 손으로 고치기 -->
                                        {#if handEdit.what === 'ai-cast'}<p class="mt-1 text-textcolor2">{CAST_EDIT_HINT}</p>{/if}
                                        <textarea class="mt-1 w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-sm text-textcolor" rows={handEdit.what === 'ai-line' ? 3 : Math.min(14, Math.max(4, handEdit.text.split('\n').length + 1))} aria-label={handEdit.what === 'ai-line' ? '한 줄 소개 고치기' : '등장인물 고치기'} data-easy-work-ai-edit-box bind:value={handEdit.text}></textarea>
                                        {#if handEdit.note}<p class="mt-1 text-draculared" role="status" data-easy-work-ai-edit-note>{handEdit.note}</p>{/if}
                                        <div class="mt-2 flex flex-wrap gap-2">
                                            <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-ai-edit-keep onclick={keepHandEdit}>고친 대로 두기</button>
                                            <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-ai-edit-cancel onclick={() => { handEdit = null }}>취소</button>
                                        </div>
                                    {:else}
                                    {#if ai.kind === 'line'}
                                        <p class="mt-1 whitespace-pre-wrap break-words text-sm text-textcolor" data-easy-work-ai-text>{ai.text}</p>
                                    {:else}
                                        <ul class="mt-1 max-h-60 space-y-0.5 overflow-y-auto text-sm text-textcolor" data-easy-work-ai-people>
                                            {#each ai.people as person, at (at)}
                                                <li class="break-words"><span class="font-medium">{person.name}</span>{#if person.note}{' '}<span class="text-textcolor2">— {person.note}</span>{/if}</li>
                                            {/each}
                                        </ul>
                                    {/if}
                                    <div class="mt-2 flex flex-wrap gap-2">
                                        <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-ai-use onclick={useAi}>{ai.kind === 'line' ? '한 줄 소개에 넣기' : '등장인물에 넣기'}</button>
                                        <button type="button" class="flex items-center gap-1 rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-ai-edit onclick={() => startHandEdit(ai?.kind === 'line' ? 'ai-line' : 'ai-cast')}><PencilIcon size={12} />고치기</button>
                                        <!-- 결과가 마음에 안 들 때: 맨 위에서 모델을 바꾸고 같은 것을 다시 받는다(지금 보이는 답은 버려진다. 아직 어디에도 넣지 않은 답이다). -->
                                        <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc disabled:opacity-50" disabled={noHelper} data-easy-work-ai-again onclick={() => { if (ai) askAi(ai.kind) }}>다시 받기</button>
                                        <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-ai-drop onclick={dropAi}>버리기</button>
                                    </div>
                                    {/if}
                                {/if}
                            </div>
                        {/if}
                    </div>
                {/if}

                {#if cast.length}
                    <section class="mt-6" data-easy-work-cast>
                        <h2 class="mb-2 flex items-center gap-2 text-base font-bold">등장인물 <span class="text-xs font-normal text-textcolor2">{cast.length}명</span>
                            {#if handEdit?.what !== 'cast'}
                                <button type="button" class="flex h-7 w-7 items-center justify-center rounded-full text-textcolor2 hover:bg-selected hover:text-textcolor" aria-label="등장인물 고치기" title="등장인물 고치기" data-easy-work-cast-edit onclick={() => startHandEdit('cast')}><PencilIcon size={14} /></button>
                            {/if}
                        </h2>
                        {#if handEdit?.what === 'cast'}
                            <p class="text-xs text-textcolor2">{CAST_EDIT_HINT} 작품의 설정(로어북, 설명)은 바뀌지 않습니다.</p>
                            <textarea class="mt-1 w-full rounded-md border border-darkborderc bg-bgcolor p-2 text-sm text-textcolor" rows={Math.min(16, Math.max(4, handEdit.text.split('\n').length + 1))} aria-label="등장인물 고치기" data-easy-work-cast-edit-box bind:value={handEdit.text}></textarea>
                            {#if handEdit.note}<p class="mt-1 text-xs text-draculared" role="status" data-easy-work-cast-edit-note>{handEdit.note}</p>{/if}
                            <div class="mt-2 flex flex-wrap gap-2 text-sm">
                                <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-cast-edit-save onclick={keepHandEdit}>저장</button>
                                <button type="button" class="rounded-md border border-darkborderc px-2.5 py-1 hover:border-borderc" data-easy-work-cast-edit-cancel onclick={() => { handEdit = null }}>취소</button>
                            </div>
                        {:else}
                        <ul class="space-y-1 text-sm leading-relaxed">
                            {#each (castOpen ? cast : cast.slice(0, CAST_SHOWN)) as person, at (at)}
                                <li class="break-words" data-easy-work-cast-person><span class="font-medium">{person.name}</span>{#if person.note}{' '}<span class="text-textcolor2">— {person.note}</span>{/if}</li>
                            {/each}
                        </ul>
                        <div class="mt-1 flex flex-wrap gap-4">
                            {#if cast.length > CAST_SHOWN}
                                <button type="button" class="text-sm font-medium text-primary" data-easy-work-cast-more onclick={() => { castOpen = !castOpen }}>{castOpen ? '접기' : `더 보기 (${cast.length - CAST_SHOWN}명)`}</button>
                            {/if}
                            <button type="button" class="text-sm text-textcolor2 hover:text-textcolor" data-easy-work-cast-clear onclick={clearCast}>등장인물 지우기</button>
                        </div>
                        {/if}
                    </section>
                {/if}

                {#if chara.creatorNotes?.trim()}
                    <section class="mt-6">
                        <h2 class="mb-2 text-base font-bold">작품 소개</h2>
                        <div class="relative overflow-hidden text-sm leading-relaxed" class:max-h-36={!notesExpanded}>
                            <EasyNotes value={chara.creatorNotes} />
                            {#if !notesExpanded}
                                <div class="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-bgcolor to-transparent"></div>
                            {/if}
                        </div>
                        <button type="button" class="mt-1 text-sm font-medium text-primary" onclick={() => { notesExpanded = !notesExpanded }}>
                            {notesExpanded ? '접기' : '더 보기'}
                        </button>
                    </section>
                {/if}

                <section class="mt-6" aria-labelledby="easy-start-title">
                    <h2 id="easy-start-title" class="mb-2 text-base font-bold">시작 상황 <span class="text-sm font-normal text-textcolor2">{situations.length}</span></h2>
                    <div class="flex flex-col gap-2" role="radiogroup" aria-labelledby="easy-start-title">
                        {#each situations as situation (situation.fmIndex)}
                            {@const checked = situation.fmIndex === activeStart}
                            {@const opened = startOpen?.chaId === chaId && startOpen.fmIndex === situation.fmIndex}
                            <div class="rounded-xl border bg-darkbg" class:border-primary={checked} class:border-darkborderc={!checked} data-easy-start={situation.fmIndex}>
                            <div class="flex items-stretch gap-1">
                                <button type="button" role="radio" aria-checked={checked} class="flex min-w-0 flex-1 items-start gap-3 p-3 text-start" onclick={() => { selectedStart = situation.fmIndex }}>
                                    <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border" class:border-primary={checked} class:bg-primary={checked} class:text-accenttext={checked} class:border-darkborderc={!checked}>
                                        {#if checked}<CheckIcon size={13} />{/if}
                                    </span>
                                    <span class="min-w-0 flex-1">
                                        <span class="flex items-center gap-1.5">
                                            <span class="truncate text-sm font-semibold">{situation.title}</span>
                                            {#if situation.isDefault}
                                                <span class="shrink-0 rounded-full bg-selected px-1.5 text-[10px] leading-4 text-textcolor2">기본</span>
                                            {/if}
                                        </span>
                                        {#if !opened}
                                            <span class="mt-0.5 line-clamp-2 block text-xs leading-snug text-textcolor2">{situation.description}</span>
                                        {/if}
                                    </span>
                                </button>
                                <button type="button" class="flex w-10 shrink-0 items-center justify-center text-textcolor2 hover:text-textcolor" aria-expanded={opened} aria-label="{situation.title} {opened ? '접기' : '전체 보기'}" title={opened ? '접기' : '첫 메시지 전체 보기'} data-easy-start-open onclick={() => { startOpen = opened ? null : { chaId, fmIndex: situation.fmIndex } }}>
                                    <ChevronDownIcon size={16} class={opened ? 'rotate-180' : ''} />
                                </button>
                                <button type="button" class="flex w-10 shrink-0 items-center justify-center text-textcolor2 hover:text-textcolor" aria-label="{situation.title} 제목 바꾸기" onclick={() => renameSituation(situation)}>
                                    <PencilIcon size={14} />
                                </button>
                            </div>
                            {#if opened}
                                <div class="border-t border-darkborderc px-3 py-2">
                                    <p class="max-h-96 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-textcolor" data-easy-start-full>{startOpenText || '빈 첫 메시지로 시작합니다.'}</p>
                                    <p class="mt-1.5 text-xs text-textcolor2">첫 메시지의 글만 보여 줍니다. 꾸밈과 그림은 대화를 시작하면 보입니다.</p>
                                </div>
                            {/if}
                            </div>
                        {/each}
                    </div>
                </section>

                <section class="mt-6" aria-labelledby="easy-persona-title">
                    <div class="mb-2 flex items-center">
                        <h2 id="easy-persona-title" class="flex-1 text-base font-bold">페르소나</h2>
                        <button type="button" class="flex items-center gap-1 text-xs text-textcolor2 hover:text-textcolor" onclick={() => openPersonaManager.set(true)}>
                            <UserRoundCogIcon size={14} />
                            관리
                        </button>
                    </div>
                    {#if personas.length}
                        <div class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0" role="radiogroup" aria-labelledby="easy-persona-title">
                            {#each personas as persona (persona.id)}
                                {@const checked = persona.id === activePersona}
                                <button type="button" role="radio" aria-checked={checked} class="flex w-20 shrink-0 flex-col items-center gap-1.5 rounded-xl border p-2" class:border-primary={checked} class:bg-selected={checked} class:border-transparent={!checked} onclick={() => { selectedPersona = persona.id }}>
                                    <EasyImage src={persona.icon} alt="" fallback={persona.name} className="h-12 w-12 rounded-full object-cover text-lg" />
                                    <span class="w-full truncate text-center text-xs">{persona.name}</span>
                                    {#if persona.scope === 'character'}
                                        <span class="-mt-1 text-[10px] text-textcolor2">이 작품 전용</span>
                                    {/if}
                                </button>
                            {/each}
                        </div>
                    {:else}
                        <p class="text-sm text-textcolor2">페르소나가 없어요. '관리'에서 만들 수 있어요.</p>
                    {/if}
                </section>

                {#if history.length}
                    <section class="mt-6" aria-labelledby="easy-chats-title">
                        <h2 id="easy-chats-title" class="mb-2 text-base font-bold">대화 기록 <span class="text-sm font-normal text-textcolor2">{history.length}</span></h2>
                        <ul class="divide-y divide-darkborderc overflow-hidden rounded-xl border border-darkborderc bg-darkbg">
                            {#each (showAllChats ? history : history.slice(0, 4)) as row (row.id)}
                                <li>
                                    <button type="button" class="flex w-full items-start gap-3 px-3 py-2.5 text-start hover:bg-selected" onclick={() => onOpenChat(row.id)}>
                                        <MessageCircleIcon size={18} class="mt-0.5 shrink-0 text-textcolor2" />
                                        <span class="min-w-0 flex-1">
                                            <span class="flex items-baseline gap-2">
                                                <span class="min-w-0 flex-1 truncate text-sm font-medium">{row.name}</span>
                                                {#if row.time}
                                                    <span class="shrink-0 text-[11px] text-textcolor2">{formatPreviewTime(row.time)}</span>
                                                {/if}
                                            </span>
                                            {#if row.preview}
                                                <span class="mt-0.5 block truncate text-xs text-textcolor2">{row.preview}</span>
                                            {/if}
                                        </span>
                                    </button>
                                </li>
                            {/each}
                        </ul>
                        {#if history.length > 4}
                            <button type="button" class="mt-2 text-sm font-medium text-primary" onclick={() => { showAllChats = !showAllChats }}>
                                {showAllChats ? '접기' : `전체 ${history.length}개 보기`}
                            </button>
                        {/if}
                    </section>
                {/if}
            </div>
        </div>
    </div>

    <footer class="absolute inset-x-0 bottom-0 border-t border-darkborderc bg-bgcolor/95 backdrop-blur-sm" style:padding-bottom="env(safe-area-inset-bottom)">
        <div class="mx-auto flex max-w-5xl gap-2 p-3 md:justify-end md:px-6">
            {#if historyLoaded && history.length}
                <button type="button" class="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-darkborderc bg-darkbg px-4 text-sm font-semibold hover:border-borderc" onclick={() => onOpenChat(history[0].id)}>
                    <MessageCircleIcon size={18} />
                    이어하기
                </button>
            {/if}
            <button type="button" class="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-6 text-sm font-bold text-accenttext hover:opacity-90 md:max-w-sm" onclick={start}>
                <PlayIcon size={18} />
                새로운 대화 시작
            </button>
        </div>
    </footer>
</div>
{#if editingTags}
    <EasySheet title="태그 고치기 · {work.name}" onClose={() => { editingTags = false }}>
        <EasyTagManager only={chaId} />
    </EasySheet>
{/if}
{#if editingMakers}
    <EasySheet title="만든 사람 · {work.name}" onClose={() => { editingMakers = false }}>
        <EasyMakers only={chaId} onDone={() => { editingMakers = false }} />
    </EasySheet>
{/if}
{/if}
