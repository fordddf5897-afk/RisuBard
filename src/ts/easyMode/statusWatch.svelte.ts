// 방주(g50): 상태창 — 열려 있는 대화를 지켜보며 지금의 상태창을 옆 창과 폰의 한 줄에 건네고, 접기로 한 작품이면 대화 안의 것을 접는다.
//   찾는 규칙은 statusFind.ts, 작품마다 정한 것은 statusChoices.svelte.ts.
//   읽기만 한다. 대화의 글, 저장 자료, 모델에 보내는 글은 바꾸지 않는다. 접는 것도 화면의 표시(statusFold.css)뿐이다.
//   답 안에 없으면 대화 곁에 늘 떠 있는 것도 본다(g51): 작품이나 모듈이 대화 배경에 깐 것, 플러그인이 입력칸 위에 띄운 칸(setChatPanel).
//   플러그인이 화면에 직접 그린 것은 자리가 제각각이라 찾지 않는다.
//   마지막 답들은 이미 화면에 그려져 있는 것을 읽는다(다시 계산하지 않는다). 화면에 없는 앞 턴은 볼 때만 RisuBard의 글 그리는 부품(ChatBody)으로 그려서 읽는다.
import './statusFold.css'
import { mount, unmount, untrack } from 'svelte'
import { get } from 'svelte/store'
import { language } from 'src/lang'
import ChatBody from 'src/lib/ChatScreens/ChatBody.svelte'
import { buildChatTurnNavigation } from 'src/ts/chatTurnNavigation'
import { risuChatParser } from 'src/ts/parser/parser.svelte'
import { doingChat } from 'src/ts/process/generationState'
import type { character, Message } from 'src/ts/storage/database.svelte'
import { createSimpleCharacter, DBState, selectedCharID } from 'src/ts/stores.svelte'
import { backBlocks, findBeside, findStatus, linesOf, panelBlock, sameSign, statusBlocks, statusWords, type StatusBlock, type StatusSign } from './statusFind'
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

const OURS = ['data-bangju-fold', 'role', 'tabindex', 'aria-label']
/** The block as it stands in the chat, with the work's own styles that came in the same answer. */
function htmlOf(block: StatusBlock, root: Element): string {
    const inside = (style: Element) => block.nodes.some((node) => node.contains(style))
    const styles = [...root.querySelectorAll('style')].filter((style) => !inside(style)).map((style) => style.outerHTML)
    const nodes = block.nodes.map((node) => {
        const copy = node.cloneNode(true) as Element
        if (copy.hasAttribute('data-bangju-fold')) for (const name of OURS) copy.removeAttribute(name)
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

function look(): void {
    const at = here()
    if (!host || !at || !statusChoices.read) return
    if (at.key !== easyStatus.key) { easyStatus.key = at.key; easyStatus.now = null; easyStatus.asked = false; known = new Map(); opened = new Set() }
    const choice = statusChoiceOf(at.chara.chaId)
    const answers = drawn(at).slice(0, ANSWERS).map((one) => ({ ...one, blocks: statusBlocks(one.root, thoughts()) }))
    for (const one of answers) known.set(one.idx, one.blocks.map((block) => block.sign))
    for (const idx of known.keys()) if (idx >= at.messages.length) known.delete(idx)
    const now = easyStatus.now
    if (choice.off) put(null)
    else if (choice.pick?.place) {
        const block = findBeside(beside(), choice.pick)
        put(block ? besideShown(block) : null)
    } else {
        const others = [...known].filter(([idx]) => !answers.some((one) => one.idx === idx)).map(([, signs]) => signs)
        const found = findStatus(answers, choice.pick, now?.sign, others)
        const last = at.messages.findLastIndex(isAnswer)
        // the one shown stands on another page of this chat, later than anything that is drawn here: it stays
        const kept = now && !now.sign.place && now.idx <= last && !answers.some((one) => one.idx === now.idx) && (!choice.pick || sameSign(now.sign, choice.pick)) ? now : null
        if (found && !(kept && kept.idx > answers[found.at].idx)) put(shownOf(at, answers[found.at].idx, found.block, answers[found.at].root))
        else if (kept) put({ ...kept, last: kept.idx === last })
        else {
            // none in the answers: one that stands beside the chat
            const block = choice.pick ? null : findBeside(beside(), undefined, now?.sign)
            put(block ? besideShown(block) : null)
        }
    }
    foldAll()
}

let timer = 0
function lookSoon(delay = 150): void {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
        // (while an answer is being written it is not looked through again and again; it is when it is done)
        if (get(doingChat)) return
        try { look() } catch (error) { console.error('[Bangju] status window', error) }
    }, delay)
}

// ---- 대화에서는 접기 ----
function clearFold(root: Element): void {
    root.removeAttribute('data-bangju-fold-open')
    for (const node of root.querySelectorAll(FOLDED)) for (const name of OURS) node.removeAttribute(name)
}
function foldOne(at: Here, one: Drawn, sign: StatusSign | undefined): void {
    clearFold(one.root)
    if (!sign || (get(doingChat) && one.idx === at.messages.length - 1)) return
    const blocks = statusBlocks(one.root, thoughts()).filter((block) => sameSign(block.sign, sign))
    if (!blocks.length) return
    if (opened.has(one.id)) { one.root.setAttribute('data-bangju-fold-open', ''); return }
    for (const { nodes: [first, ...rest] } of blocks) {
        first.setAttribute('data-bangju-fold', 'closed')
        first.setAttribute('role', 'button')
        first.setAttribute('tabindex', '0')
        first.setAttribute('aria-label', '접어 둔 상태창 펼치기')
        for (const node of rest) node.setAttribute('data-bangju-fold', 'gone')
    }
}
const foldSign = (at: Here): StatusSign | undefined => {
    const choice = statusChoiceOf(at.chara.chaId)
    const sign = choice.pick ?? easyStatus.now?.sign
    return choice.fold && !choice.off && !sign?.place ? sign : undefined
}
let folded = false
function foldAll(): void {
    const at = here()
    if (!at) return
    const sign = foldSign(at)
    if (!sign && !folded) return
    folded = Boolean(sign)
    for (const one of drawn(at)) foldOne(at, one, sign)
}
/** What was just drawn is folded before it is seen. */
function foldDrawn(records: readonly MutationRecord[]): void {
    const at = here()
    const sign = at ? foldSign(at) : undefined
    if (!at || !sign || at.key !== easyStatus.key) return
    const roots = new Set<Element>()
    for (const record of records) {
        const on = record.target instanceof Element ? record.target : record.target.parentElement
        const root = on?.closest('.chattext')
        if (root) roots.add(root)
        else for (const node of record.addedNodes) if (node instanceof Element) for (const inner of node.matches('.chattext') ? [node] : node.querySelectorAll('.chattext')) roots.add(inner)
    }
    if (roots.size) for (const one of drawn(at)) if (roots.has(one.root)) foldOne(at, one, sign)
}
function turnFold(root: Element, open: boolean): void {
    const at = here()
    const one = at ? drawn(at).find((item) => item.root === root) : undefined
    if (!at || !one) return
    if (open) opened.add(one.id)
    else opened.delete(one.id)
    foldOne(at, one, foldSign(at))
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
        for (const type of ['click', 'mousedown', 'pointerdown']) node.removeEventListener(type, press, true)
        node.removeEventListener('keydown', key, true)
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

/** Draws a message that is not on the screen the way the chat would, out of sight, and reads it. */
async function readUnseen(at: Here, idx: number, sign: StatusSign): Promise<StatusShown | null> {
    // (in a group chat each message is drawn for whoever spoke: only what is on the screen is read there)
    if ((at.chara as { type?: string }).type === 'group') return null
    const first = Number.isFinite(at.chara.chats[at.chara.chatPage]?.fmIndex as number) ? at.chara.chats[at.chara.chatPage].fmIndex as number : -1
    const text = idx === -1 ? (first === -1 ? at.chara.firstMessage : at.chara.alternateGreetings?.[first]) : at.messages[idx]?.data
    if (!text?.trim()) return null
    const root = document.createElement('div')
    root.className = 'chattext prose'
    root.inert = true
    root.style.cssText = 'position:fixed;left:-20000px;top:0;width:600px;visibility:hidden'
    document.body.append(root)
    const body = mount(ChatBody, { target: root, props: {
        character: createSimpleCharacter(at.chara), idx, firstMessage: idx === -1, name: at.chara.name, role: 'char', translated: false, translating: false, retranslate: false, bodyRoot: root, modelShortName: '',
        msgDisplay: risuChatParser(text, { chara: at.chara.name, chatID: idx, rmVar: true, visualize: true, cbsConditions: { firstmsg: idx === -1, chatRole: 'char' } }),
    } })
    try {
        const until = Date.now() + 5000
        while (!root.querySelector('[data-painter-body]')?.childNodes.length && Date.now() < until) await new Promise((done) => setTimeout(done, 20))
        let block = statusBlocks(root, thoughts()).findLast((item) => sameSign(item.sign, sign))
        // (pictures get their addresses a moment later)
        if (block?.nodes.some((node) => node.querySelector('img'))) { await new Promise((done) => setTimeout(done, 300)); block = statusBlocks(root, thoughts()).findLast((item) => sameSign(item.sign, sign)) }
        return block ? shownOf(at, idx, block, root) : null
    } finally {
        void unmount(body)
        root.remove()
    }
}
/** The same status window in an earlier turn; null: there is none before. */
export async function earlierStatus(from: StatusShown): Promise<StatusShown | null> {
    const start = here()
    if (!start) return null
    let seen = 0
    for (let idx = from.idx - 1; idx >= -1 && seen < PAST_MOST; idx--) {
        const at = here()
        if (!at || at.key !== start.key) return null
        if (idx !== -1 && !isAnswer(at.messages[idx])) continue
        seen++
        const one = drawn(at).find((item) => item.idx === idx)
        const block = one ? statusBlocks(one.root, thoughts()).findLast((item) => sameSign(item.sign, from.sign)) : undefined
        const shown = one ? (block ? shownOf(at, idx, block, one.root) : null) : await readUnseen(at, idx, from.sign)
        if (shown) return shown
    }
    return null
}
