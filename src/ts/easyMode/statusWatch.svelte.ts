// 방주(g50): 상태창 — 열려 있는 대화를 지켜보며 지금의 상태창을 옆 창과 폰의 한 줄에 건네고, 접기로 한 작품이면 대화 안의 것을 접는다.
//   찾는 규칙은 statusFind.ts, 작품마다 정한 것은 statusChoices.svelte.ts.
//   읽기만 한다. 대화의 글, 저장 자료, 모델에 보내는 글은 바꾸지 않는다. 접는 것도 화면의 표시(statusFold.css)뿐이다.
//   답 안에 없으면 대화 곁에 늘 떠 있는 것도 본다(g51): 작품이나 모듈이 대화 배경에 깐 것, 플러그인이 입력칸 위에 띄운 칸(setChatPanel).
//   플러그인이 화면에 직접 그린 것은 자리가 제각각이라 찾지 않는다.
//   마지막 답들은 이미 화면에 그려져 있는 것을 읽는다(다시 계산하지 않는다). 화면에 없는 앞 턴은 볼 때만 RisuBard의 글 푸는 함수(ParseMarkdown)로 풀어서 화면 밖의 따로 둔 문서에서 읽는다.
import './statusFold.css'
import { untrack } from 'svelte'
import { get } from 'svelte/store'
import { language } from 'src/lang'
import { buildChatTurnNavigation } from 'src/ts/chatTurnNavigation'
import { getFileSrc } from 'src/ts/globalApi.svelte'
import { getDistance, ParseMarkdown, postTranslationParse, risuChatParser, trimMarkdown, type CbsConditions, type simpleCharacterArgument } from 'src/ts/parser/parser.svelte'
import { doingChat } from 'src/ts/process/generationState'
import { getModuleAssets } from 'src/ts/process/modules'
import type { character, Message } from 'src/ts/storage/database.svelte'
import { alertStore, createSimpleCharacter, DBState, selectedCharID } from 'src/ts/stores.svelte'
import { getLLMCache, translateHTML } from 'src/ts/translator/translator'
import { backBlocks, findBeside, findStatus, formsOf, isStatusWord, linesOf, panelBlock, sameSign, statusBlocks, statusWords, type StatusBlock, type StatusSign } from './statusFind'
import { loadStatusChoices, statusChoiceOf, statusChoices } from './statusChoices.svelte'

export interface StatusShown {
    /** The message it stands in (-1: the first message; -2: in none, it stands beside the chat: sign.place says where). */
    idx: number
    /** RisuBard's number of that turn; 0: the first message. */
    turn: number
    html: string
    /** One line that says what stands in it. */
    words: string
    sign: StatusSign
    /** It is from the last answer. */
    last: boolean
}
export const easyStatus = $state<{ key: string; now: StatusShown | null; asked: boolean }>({
    /** The chat that is looked at. */
    key: '',
    now: null,
    /** Asked for by hand (작품 → 상태창): the tab is there although nothing was found. */
    asked: false,
})
/** The tab and the line are there only for a chat that has a status window (or when it was asked for). */
export const hasStatus = (): boolean => Boolean(easyStatus.now) || easyStatus.asked

const ANSWERS = 5
const PAST_MOST = 40
const FOLDED = '[data-bangju-fold]'
let host: HTMLElement | null = null
/** What was seen in each message of this chat: a page may show one turn alone, and what comes again can only be told from the others. */
let known = new Map<number, StatusSign[]>()
let opened = new Set<string>()
/** What was remembered when folding was turned on, in all the forms it has in this chat (formsOf). Not written down: that would be a write by itself, and make the app on another device an old one that may not save. */
let forms: StatusSign[] = []

interface Here { chara: character; messages: Message[]; key: string }
function here(): Here | null {
    const at = get(selectedCharID)
    const chara = at >= 0 ? DBState.db.characters?.[at] as character | undefined : undefined
    const chat = chara?.chats?.[chara.chatPage]
    if (!chara || !chat || chat._placeholder || !Array.isArray(chat.message)) return null
    return { chara, messages: chat.message, key: `${chara.chaId}/${chat.id ?? chara.chatPage}` }
}
const isAnswer = (message: Message | undefined): boolean => Boolean(message && message.role === 'char' && !message.isComment && !message.disabled)
const thoughts = () => [language.cot]

interface Drawn { idx: number; id: string; root: HTMLElement }
interface Read extends Drawn { blocks: StatusBlock[] }
/** The answers that are drawn now, newest first. */
function drawn(at: Here): Drawn[] {
    const list: Drawn[] = []
    for (const box of host?.querySelectorAll<HTMLElement>('.risu-chat[data-chat-index]') ?? []) {
        const idx = Number(box.dataset.chatIndex)
        const root = box.querySelector<HTMLElement>('.chattext')
        if (!root || !Number.isInteger(idx) || (idx !== -1 && !isAnswer(at.messages[idx]))) continue
        list.push({ idx, id: `${idx}/${box.dataset.chatId ?? ''}`, root })
    }
    return list.sort((a, b) => b.idx - a.idx)
}

// (no name of its own: BackgroundDom.svelte's one box, straight under the box of the chat; statusFind.test.ts holds this against RisuBard's file)
export const BACKGROUND = '[data-chat-dock-workspace] > div > div.absolute.top-0.left-0.w-full.h-full'
export const PLUGIN_BOX = '[data-plugin-chat-panel]'
/** What stands beside the chat now, and can be seen. */
function beside(): StatusBlock[] {
    const blocks = [...host?.querySelectorAll(BACKGROUND) ?? []].flatMap(backBlocks)
    for (const box of host?.querySelectorAll<HTMLElement>(PLUGIN_BOX) ?? []) {
        const block = panelBlock(box, box.dataset.pluginChatPanel ?? '')
        if (block) blocks.push(block)
    }
    return blocks.filter((block) => block.nodes.some((node) => getComputedStyle(node).display !== 'none'))
}
const besideHtml = (block: StatusBlock): string => (block.sign.place === 'panel' ? block.nodes[0].innerHTML : block.nodes.map((node) => node.outerHTML).join(''))
const besideShown = (block: StatusBlock): StatusShown => ({ idx: -2, turn: 0, html: besideHtml(block), words: statusWords(linesOf(block.nodes, false)) || statusWords(block.lines), sign: block.sign, last: true })

/** What a folded one is given, so that it can be pressed. The work may have written the same names itself: what stood there is kept, and put back. */
const OURS = { role: 'button', tabindex: '0', 'aria-label': '접어 둔 상태창 펼치기' }
const theirs = new WeakMap<Element, Record<string, string | null>>()
function mark(node: Element): void {
    theirs.set(node, Object.fromEntries(Object.keys(OURS).map((name) => [name, node.getAttribute(name)])))
    node.setAttribute('data-bangju-fold', 'closed')
    for (const [name, value] of Object.entries(OURS)) node.setAttribute(name, value)
}
/** `on`: the node itself, or a copy of it. */
function unmark(node: Element, on: Element = node): void {
    on.removeAttribute('data-bangju-fold')
    for (const [name, had] of Object.entries(theirs.get(node) ?? {})) {
        // (drawn anew since then: what stands there now is the work's own)
        if (on.getAttribute(name) !== OURS[name as keyof typeof OURS]) continue
        if (had === null) on.removeAttribute(name)
        else on.setAttribute(name, had)
    }
    if (on === node) theirs.delete(node)
}
/** The block as it stands in the chat, with the work's own styles that came in the same answer. */
function htmlOf(block: StatusBlock, root: Element): string {
    const inside = (style: Element) => block.nodes.some((node) => node.contains(style))
    const styles = [...root.querySelectorAll('style')].filter((style) => !inside(style)).map((style) => style.outerHTML)
    const nodes = block.nodes.map((node) => {
        const copy = node.cloneNode(true) as Element
        if (copy.hasAttribute('data-bangju-fold')) unmark(node, copy)
        return copy.outerHTML
    })
    return [...styles, ...nodes].join('')
}
function shownOf(at: Here, idx: number, block: StatusBlock, root: Element): StatusShown {
    const turn = idx < 0 ? 0 : buildChatTurnNavigation(at.messages).turnByMessageIndex.get(idx) ?? 0
    return { idx, turn, html: htmlOf(block, root), words: statusWords(linesOf(block.nodes, false)) || statusWords(block.lines), sign: block.sign, last: idx === at.messages.findLastIndex(isAnswer) }
}
const put = (next: StatusShown | null) => {
    const now = easyStatus.now
    if (now && next && now.idx === next.idx && now.html === next.html && now.last === next.last && now.turn === next.turn) return
    if (now !== next) easyStatus.now = next
}

const readAnswers = (at: Here, most?: number): Read[] => drawn(at).slice(0, most).map((one) => ({ ...one, blocks: statusBlocks(one.root, thoughts()) }))
/** What was seen in the messages that are not among these. */
const elsewhere = (answers: readonly Read[]): StatusSign[][] => [...known].filter(([idx]) => !answers.some((one) => one.idx === idx)).map(([, signs]) => signs)

function look(): void {
    const at = here()
    if (!host || !at || !statusChoices.read) return
    if (at.key !== easyStatus.key) { easyStatus.key = at.key; easyStatus.now = null; easyStatus.asked = false; known = new Map(); opened = new Set(); forms = [] }
    const choice = statusChoiceOf(at.chara.chaId)
    const folds = choice.fold && !choice.off && !choice.pick ? $state.snapshot(choice.folds) as StatusSign | undefined : undefined
    // (one that is known by its labels alone may stand in other forms further up)
    const read: Read[] = readAnswers(at, folds && !folds.look ? undefined : ANSWERS)
    const answers = read.slice(0, ANSWERS)
    for (const one of answers) known.set(one.idx, one.blocks.map((block) => block.sign))
    for (const idx of known.keys()) if (idx >= at.messages.length) known.delete(idx)
    const now = easyStatus.now
    if (choice.off) put(null)
    else if (choice.pick?.place) {
        const block = findBeside(beside(), choice.pick)
        put(block ? besideShown(block) : null)
    } else {
        const others = elsewhere(answers)
        const last = at.messages.findLastIndex(isAnswer)
        const find = (chosen?: readonly StatusSign[]): StatusShown | null => {
            const found = findStatus(answers, chosen, now?.sign, others)
            // the one shown stands on another page of this chat, later than anything that is drawn here: it stays
            const kept = now && !now.sign.place && now.idx <= last && !answers.some((one) => one.idx === now.idx) && (!chosen || chosen.some((sign) => sameSign(now.sign, sign))) ? now : null
            if (found && !(kept && kept.idx > answers[found.at].idx)) return shownOf(at, answers[found.at].idx, found.block, answers[found.at].root)
            return kept && { ...kept, last: kept.idx === last }
        }
        if (folds) {
            const seen = new Map([...known, ...read.map((one) => [one.idx, one.blocks.map((block) => block.sign)] as const)])
            forms = formsOf(folds, [...seen].sort(([a], [b]) => a - b).map(([, signs]) => signs), () => findStatus(answers, undefined, now?.sign, others)?.block.sign)
        }
        // (the one that is folded in this chat goes before what looks most like one now; when it is nowhere, it is looked for as if none was remembered)
        const shown = choice.pick ? find([choice.pick]) : (folds ? find(forms) : null) ?? find()
        if (shown) put(shown)
        else {
            // none in the answers: one that stands beside the chat
            const block = choice.pick ? null : findBeside(beside(), undefined, now?.sign)
            put(block ? besideShown(block) : null)
        }
    }
    foldAll(read)
}

/** Something in the chat may never be still (a plugin's clock): it is looked at all the same, this long after the first change. */
const WAIT_MOST = 2000
let timer = 0
let waiting = 0
function lookSoon(delay = 150): void {
    const now = performance.now()
    waiting ||= now
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
        waiting = 0
        // (while an answer is being written it is not looked through again and again; it is when it is done)
        if (get(doingChat)) return
        try { look() } catch (error) { console.error('[Bangju] status window', error) }
    }, Math.max(0, Math.min(delay, waiting + WAIT_MOST - now)))
}

// ---- 대화에서는 접기 ----
function clearFold(root: Element): void {
    root.removeAttribute('data-bangju-fold-open')
    for (const node of root.querySelectorAll(FOLDED)) unmark(node)
}
/** Answers that are being copied off the screen: nothing is folded in them until that is done. */
const held = new Set<Element>()
function foldOne(at: Here, one: Drawn & Partial<Read>, signs: readonly StatusSign[]): void {
    clearFold(one.root)
    if (!signs.length || held.has(one.root) || (get(doingChat) && one.idx === at.messages.length - 1)) return
    const blocks = (one.blocks ?? statusBlocks(one.root, thoughts())).filter((block) => signs.some((sign) => sameSign(block.sign, sign)))
    if (!blocks.length) return
    if (opened.has(one.id)) { one.root.setAttribute('data-bangju-fold-open', ''); return }
    for (const { nodes: [first, ...rest] } of blocks) {
        mark(first)
        for (const node of rest) node.setAttribute('data-bangju-fold', 'gone')
    }
}
const foldSigns = (at: Here): StatusSign[] => {
    const choice = statusChoiceOf(at.chara.chaId)
    if (!choice.fold || choice.off) return []
    // (one that comes and goes: what is found now may be another box, while it is not in the last answers)
    const sign = choice.pick ?? choice.folds ?? easyStatus.now?.sign
    if (!sign || sign.place) return []
    return !choice.pick && choice.folds && at.key === easyStatus.key && forms[0] && sameSign(forms[0], choice.folds) ? forms : [sign]
}
/** What is remembered when folding is turned on: the one shown now, if it can be told again in another answer (it came again in this chat already, or it has labels to know it by). `found`: the one that is found without anything chosen, in place of the one shown. */
export function signToFold(found = false): StatusSign | undefined {
    const at = found ? here() : null
    const answers = at ? readAnswers(at, ANSWERS) : []
    const sign = found ? findStatus(answers, undefined, easyStatus.now?.sign, elsewhere(answers))?.block.sign : easyStatus.now?.sign
    if (!sign || sign.place) return undefined
    const times = [...known.values()].filter((signs) => signs.some((own) => sameSign(own, sign))).length
    return times >= 2 || sign.keys.filter(isStatusWord).length >= 2 ? sign : undefined
}
let folded = false
/** `read`: those of the answers that were read just now. */
function foldAll(read: readonly Read[] = []): void {
    const at = here()
    if (!at) return
    const signs = foldSigns(at)
    if (!signs.length && !folded) return
    folded = signs.length > 0
    for (const one of drawn(at)) foldOne(at, read.find((own) => own.root === one.root) ?? one, signs)
}
/** What was just drawn is folded before it is seen. */
function foldDrawn(records: readonly MutationRecord[]): void {
    const at = here()
    const signs = at ? foldSigns(at) : []
    if (!at || !signs.length || at.key !== easyStatus.key) return
    const roots = new Set<Element>()
    for (const record of records) {
        const on = record.target instanceof Element ? record.target : record.target.parentElement
        const root = on?.closest('.chattext')
        if (root) roots.add(root)
        else for (const node of record.addedNodes) if (node instanceof Element) for (const inner of node.matches('.chattext') ? [node] : node.querySelectorAll('.chattext')) roots.add(inner)
    }
    if (roots.size) for (const one of drawn(at)) if (roots.has(one.root)) foldOne(at, one, signs)
}
function turnFold(root: Element, open: boolean): void {
    const at = here()
    const one = at ? drawn(at).find((item) => item.root === root) : undefined
    if (!at || !one) return
    if (open) opened.add(one.id)
    else opened.delete(one.id)
    foldOne(at, one, foldSigns(at))
}
/** Whether a press is on a folded status window, or on the line that folds it again. */
function foldPress(event: Event): { root: Element; open: boolean } | null {
    const target = event.target instanceof Element ? event.target : null
    const closed = target?.closest(`${FOLDED}[data-bangju-fold='closed']`)
    if (closed) { const root = closed.closest('.chattext'); return root ? { root, open: true } : null }
    if (!target?.matches('.chattext[data-bangju-fold-open]') || !(event instanceof MouseEvent)) return null
    const line = parseFloat(getComputedStyle(target, '::after').height) || 0
    return event.clientY >= target.getBoundingClientRect().bottom - line - 2 ? { root: target, open: false } : null
}

/** RisuBard's "아카라이브용 복사" reads an answer the way it stands on the screen: until it is done, that answer stands unfolded. */
function holdForCopy(event: Event): void {
    const button = event.target instanceof Element ? event.target.closest('.button-icon-copy-arca') : null
    const at = button ? here() : null
    if (!button || !at || !foldSigns(at).length) return
    // (on a phone the button stands in a menu outside of the chat: it is for the answer whose menu is open)
    const message = button.closest('.risu-chat') ?? document.querySelector('.risu-chat .button-icon-menu[aria-expanded="true"]')?.closest('.risu-chat')
    const roots = drawn(at).map((one) => one.root).filter((root) => !message || message.contains(root))
    for (const root of roots) { held.add(root); clearFold(root) }
    // the app says that it is busy as long as it reads
    window.setTimeout(() => {
        let over = false
        const stop = alertStore.subscribe((alert) => {
            if (over || alert.type === 'wait') return
            over = true
            window.setTimeout(() => { stop(); for (const root of roots) held.delete(root); foldAll() })
        })
    })
}

/** For the box the chat stands in (EasyChat). */
export function watchStatus(node: HTMLElement): () => void {
    const observer = new MutationObserver((records) => { foldDrawn(records); lookSoon() })
    const press = (event: Event) => {
        const on = foldPress(event)
        if (!on) return
        // (a click on the text can open the app's editor: this one is not a click on the text)
        event.stopPropagation()
        if (event.type === 'click') { event.preventDefault(); turnFold(on.root, on.open) }
    }
    const key = (event: KeyboardEvent) => {
        if ((event.key !== 'Enter' && event.key !== ' ') || !(event.target instanceof Element) || !event.target.matches(`${FOLDED}[data-bangju-fold='closed']`)) return
        event.preventDefault()
        event.stopPropagation()
        const root = event.target.closest('.chattext')
        if (root) turnFold(root, true)
    }
    let quiet = () => {}
    untrack(() => {
        host = node
        observer.observe(node, { childList: true, subtree: true, characterData: true })
        for (const type of ['click', 'mousedown', 'pointerdown']) node.addEventListener(type, press, true)
        node.addEventListener('keydown', key, true)
        document.addEventListener('click', holdForCopy, true)
        quiet = doingChat.subscribe((busy) => { if (!busy) lookSoon() })
        void loadStatusChoices().then(() => lookSoon(0))
    })
    $effect(() => {
        const at = here()
        void $state.snapshot(at ? statusChoiceOf(at.chara.chaId) : null)
        void at?.key
        void at?.messages.length
        untrack(() => lookSoon(0))
    })
    return () => {
        observer.disconnect()
        quiet()
        window.clearTimeout(timer)
        waiting = 0
        for (const type of ['click', 'mousedown', 'pointerdown']) node.removeEventListener(type, press, true)
        node.removeEventListener('keydown', key, true)
        document.removeEventListener('click', holdForCopy, true)
        if (host === node) { host = null; easyStatus.now = null; easyStatus.key = ''; easyStatus.asked = false; folded = false }
    }
}

// ---- 옆 창이 쓰는 것 ----

/** The nth button of the status window, pressed where it really stands: in the chat. False: that answer is not drawn now. */
export function pressInChat(shown: StatusShown, order: number): boolean {
    if (shown.sign.place) {
        const button = findBeside(beside(), shown.sign)?.nodes.flatMap((node) => [...node.querySelectorAll<HTMLElement>('[risu-btn], [risu-trigger]')])[order]
        button?.click()
        return Boolean(button)
    }
    const at = here()
    const one = at ? drawn(at).find((item) => item.idx === shown.idx) : undefined
    const block = one ? statusBlocks(one.root, thoughts()).findLast((item) => sameSign(item.sign, shown.sign)) : undefined
    const button = block?.nodes.flatMap((node) => [...node.querySelectorAll<HTMLElement>('[risu-btn], [risu-trigger]')])[order]
    button?.click()
    return Boolean(button)
}

export interface StatusCandidate { sign: StatusSign; html: string; words: string }
/** Everything in the latest answers and beside the chat that could be meant, for choosing by hand. */
export function statusCandidates(): StatusCandidate[] {
    const at = here()
    if (!at) return []
    const list: StatusCandidate[] = []
    for (const one of drawn(at).slice(0, 3)) {
        for (const block of statusBlocks(one.root, thoughts())) {
            if (list.length >= 8 || list.some((item) => sameSign(item.sign, block.sign))) continue
            list.push({ sign: block.sign, html: htmlOf(block, one.root), words: statusWords(block.lines) })
        }
    }
    for (const block of beside()) if (list.length < 12 && !list.some((item) => sameSign(item.sign, block.sign))) list.push({ sign: block.sign, html: besideHtml(block), words: statusWords(block.lines) })
    return list
}

/** Where a message that is not on the screen is read: a document of its own. Nothing in it is shown, fetched or run, and the boxes to choose from in it are no part of those in the chat. */
let aside: Document | null = null
const UNSEEN_MOST = 5000

/** The translation the chat would show, when it was made before; null: there is none, and none is asked for (going back over many turns would ask a model for each of them). */
async function keptTranslation(data: string, chara: simpleCharacterArgument, idx: number, conditions: CbsConditions): Promise<string | null> {
    const db = DBState.db
    if (!db.autoTranslate || !db.translator || db.translatorType !== 'llm') return null
    const plain = Boolean(db.translateBeforeHTMLFormatting)
    const asked = plain ? data : await ParseMarkdown(data, chara, db.legacyTranslation ? 'notrim' : 'pretranslate', idx, conditions)
    if (await getLLMCache(asked) === null) return null
    const done = await translateHTML(asked, false, chara, idx)
    if (plain) return ParseMarkdown(done, chara, 'notrim', idx, conditions)
    return db.legacyTranslation ? done : postTranslationParse(done)
}
/** Pictures named by an asset alone: RisuBard gives them their address after it has drawn them (checkImg in ChatBody.svelte, with its new way of handling pictures only). */
async function findPictures(root: Element, chara: character): Promise<void> {
    if (!DBState.db.newImageHandlingBeta) return
    const named = [...root.querySelectorAll('img[src]:not([noimage])')].filter((picture) => { const name = picture.getAttribute('src') ?? ''; return name.length > 2 && name.length <= 200 && !/^\/|:/.test(name) })
    if (!named.length) return
    const assets = getModuleAssets().concat(chara.additionalAssets ?? []).map(([name, path]) => ({ name: name.toLocaleLowerCase(), path }))
    for (const picture of named) {
        const name = (picture.getAttribute('src') ?? '').toLocaleLowerCase()
        const stem = name.slice(0, Math.max(0, name.lastIndexOf('.')))
        const like = assets.findLast((asset) => asset.name === name) ?? assets.filter((asset) => asset.name.startsWith(stem)).map((asset) => ({ ...asset, far: getDistance(name, asset.name) })).sort((a, b) => a.far - b.far)[0]
        if (like) picture.setAttribute('src', await getFileSrc(like.path))
    }
}
/** A message that is not on the screen, the way the chat would draw it. `translated`: with the translation that is there already. */
async function drawUnseen(at: Here, idx: number, translated: boolean): Promise<{ root: HTMLElement; translated: boolean } | null> {
    const chat = at.chara.chats[at.chara.chatPage]
    const first = Number.isFinite(chat?.fmIndex as number) ? chat.fmIndex as number : -1
    const text = idx === -1 ? (first === -1 ? at.chara.firstMessage : at.chara.alternateGreetings?.[first]) : at.messages[idx]?.data
    if (!text?.trim()) return null
    const chara = createSimpleCharacter(at.chara)
    const conditions: CbsConditions = { firstmsg: idx === -1, chatRole: 'char' }
    const data = risuChatParser(text, { chara: at.chara.name, chatID: idx, rmVar: true, visualize: true, cbsConditions: conditions })
    const kept = translated ? await keptTranslation(data, chara, idx, conditions) : null
    const root = (aside ??= document.implementation.createHTMLDocument('')).createElement('div')
    root.innerHTML = trimMarkdown(kept ?? await ParseMarkdown(data, chara, 'notrim', idx, conditions))
    await findPictures(root, at.chara)
    return { root, translated: kept !== null }
}
/** One that never comes to an end is given up. */
const inTime = <T>(work: Promise<T>): Promise<T | null> => Promise.race([
    work.catch((error) => { console.warn('[Bangju] an earlier turn could not be drawn', error); return null }),
    new Promise<null>((done) => { window.setTimeout(() => done(null), UNSEEN_MOST) }),
])
async function readUnseen(at: Here, idx: number, signs: readonly StatusSign[]): Promise<StatusShown | null> {
    // (in a group chat each message is drawn for whoever spoke: only what is on the screen is read there)
    if ((at.chara as { type?: string }).type === 'group') return null
    for (const translated of [true, false]) {
        const seen = await inTime(drawUnseen(at, idx, translated))
        const block = seen && statusBlocks(seen.root, thoughts()).findLast((item) => signs.some((sign) => sameSign(item.sign, sign)))
        if (block) return shownOf(at, idx, block, seen.root)
        if (!seen?.translated) return null
    }
    return null
}
/** The signs it can be known by in an earlier turn. Translated in the chat, its labels are others than the ones the model wrote, and turns that were never translated have those. */
async function signsOf(at: Here, shown: StatusShown): Promise<StatusSign[]> {
    if (!DBState.db.translator) return [shown.sign]
    const read = (root: Element | undefined) => (root ? statusBlocks(root, thoughts()).map((block) => block.sign) : [])
    const plain = read((await inTime(drawUnseen(at, shown.idx, false)))?.root)
    if (plain.some((sign) => sameSign(sign, shown.sign))) return [shown.sign]
    // the same place among those of its kind: a translation leaves as many of them, one after the other
    const alike = plain.filter((sign) => sign.kind === shown.sign.kind)
    if (alike.length === 1) return [shown.sign, alike[0]]
    const own = read(drawn(at).find((one) => one.idx === shown.idx)?.root ?? (await inTime(drawUnseen(at, shown.idx, true)))?.root).filter((sign) => sign.kind === shown.sign.kind)
    const place = own.length === alike.length ? own.findLastIndex((sign) => sameSign(sign, shown.sign)) : -1
    return place < 0 ? [shown.sign] : [shown.sign, alike[place]]
}
/** The same status window in an earlier turn; null: there is none before. */
export async function earlierStatus(from: StatusShown): Promise<StatusShown | null> {
    const start = here()
    if (!start) return null
    let seen = 0
    let signs: StatusSign[] | null = null
    for (let idx = from.idx - 1; idx >= -1 && seen < PAST_MOST; idx--) {
        const at = here()
        if (!at || at.key !== start.key) return null
        if (idx !== -1 && !isAnswer(at.messages[idx])) continue
        seen++
        const one = drawn(at).find((item) => item.idx === idx)
        const block = one ? statusBlocks(one.root, thoughts()).findLast((item) => (signs ?? [from.sign]).some((sign) => sameSign(item.sign, sign))) : undefined
        const shown = one ? (block ? shownOf(at, idx, block, one.root) : null) : await readUnseen(at, idx, signs ??= await signsOf(at, from))
        if (shown) return shown
    }
    return null
}
