// 방주(g51): "상태창 찾기" — 봇, 모듈, 플러그인에 상태창이 있는지 파일만 보고 가려내는 계산. 읽기만 한다.
//   대화를 열거나 모델을 부르지 않는다. "상태" 탭이 쓰는 것과 같은 규칙(statusFind.ts)으로 본다:
//     - 마지막 대화의 마지막 답들, 첫 메시지: 글을 그려 보고 찾는다.
//     - 답을 꾸미는 정규식: 나오는 모양(out)을 보고 찾는다. 작품의 정규식을 여기서 돌리지는 않는다(아주 오래 걸리는 것이 있을 수 있다).
//     - 대화 배경, 그리는 코드(Lua·트리거·플러그인), 상태창을 적으라는 말.
//   셋으로 나눈다: 있음(sure) · 있을 수도 있음(maybe: 코드로 그려서, 또는 적으라는 말뿐이라서 파일만으로는 모른다) · 없음(none).
//   봇의 재료는 서버가 모아 준다(server/node/bangju/status-read.cjs). 모듈의 재료는 여기서 같은 모양으로 만든다.
import markdownit from 'markdown-it'
import { ENOUGH, findStatus, isStatusWord, labelsOf, pairsOf, rate, statusBlocks, type StatusBlock } from './statusFind'

export type HuntLevel = 'sure' | 'maybe' | 'none'
/** Where it was seen: answer 예전 대화, script 정규식, first 첫 메시지, back 대화 배경, panel 입력칸 위, draw 화면에 직접, code 코드, told 적으라는 말, module 묶인 모듈, everywhere 전체에 켠 모듈. */
export type HuntHow = 'answer' | 'script' | 'first' | 'back' | 'panel' | 'draw' | 'code' | 'told' | 'module' | 'everywhere'
export interface HuntFinding {
    level: HuntLevel
    how: HuntHow[]
    /** Its labels ("장소", "호감도"), never what stands beside them. */
    labels: string[]
    /** It stands in the last chat: opening that chat shows it, without a new answer. */
    seen: boolean
}
export interface HuntScript { name: string; in: string; out: string; type: string }
export interface HuntMaterial {
    scripts: readonly HuntScript[]
    back: string
    first: readonly string[]
    answers: readonly string[]
    code: readonly string[]
    told: boolean
}
export const NOTHING: HuntFinding = { level: 'none', how: [], labels: [], seen: false }

const md = markdownit({ html: true, breaks: true, linkify: false })
/** The instructions tell the model to write one. (the same as in server/node/bangju/status-read.cjs) */
export const TOLD = /상태\s?창|스탯\s?창|상태\s?(?:표시|패널)|상태바(?=[를는가에의\s:：\]])|status\s?(?:window|panel|bar|board|block|interface|screen)|stat(?:s|us)?\s?box|info\s?(?:box|block|panel)|ステータス(?:ウィンドウ|画面|バー|欄)|状态栏|状態欄/i
const STATUS_NAME = /상태\s?창|스탯\s?창|status|ステータス|状态栏/i
const LABELS_MOST = 12
const PLUGIN_MOST = 4_000_000

/** The text without what stands between two marks. (a search that goes to the end of the text for each opening without a closing would take minutes in a long, odd one: here a closing that is not there is looked for once) */
export function cut(text: string, open: RegExp, closeOf: (start: RegExpExecArray) => string): string {
    const opening = new RegExp(open.source, 'gi')
    const missing = new Set<string>()
    let left = ''
    let from = 0
    for (let start = opening.exec(text); start; start = opening.exec(text)) {
        const close = closeOf(start)
        if (missing.has(close)) continue
        const closing = new RegExp(close, 'gi')
        closing.lastIndex = opening.lastIndex
        if (!closing.exec(text)) { missing.add(close); continue }
        left += text.slice(from, start.index)
        from = opening.lastIndex = closing.lastIndex
    }
    return left + text.slice(from)
}
/** The text without RisuBard's {{…}} (a value stands there: "1") and without the places a script fills in ($1). */
export function plainText(text: string): string {
    let next = cut(text, /<(Thoughts|think|thinking)>/, ([, name]) => `</${name.toLowerCase()}>`)
    for (let round = 0; round < 12 && next.includes('{{'); round++) {
        const was = next
        next = next.replace(/\{\{([^{}]*)\}\}/g, (_, inside: string) => (/^\s*(#|\/|:|\?)/.test(inside) ? '' : /^\s*(user|char|persona)\s*$/i.test(inside) ? '이름' : '1'))
        if (next === was) break
    }
    return next.replace(/\$(?:\d{1,2}|&|<[^<>]*>)/g, '1').replace(/\$n/g, '\n')
}
const parse = (html: string): HTMLElement => new DOMParser().parseFromString(html, 'text/html').body
/** An answer as it would be drawn, but for the work's own scripts. (a document of its own: nothing in it is run or fetched) */
const drawText = (text: string): StatusBlock[] => statusBlocks(parse(md.render(plainText(text))))
const drawHtml = (html: string): StatusBlock[] => statusBlocks(parse(plainText(html)))

/** The labels that say it is one; never a whole line with what stands beside its label. */
const wordsOf = (lines: readonly string[]): string[] => {
    const named = pairsOf(lines).map((pair) => pair.label)
    const alone = labelsOf(lines).filter((label) => !/[:：=|]/.test(label) && !named.some((name) => label.startsWith(name)))
    return [...new Set([...named, ...alone])].filter(isStatusWord)
}
/** The same for what the model wrote in a chat: only what has a value beside it, and of that only the word that is a label. A short line of its own may be what somebody says there. */
const wordsInChat = (lines: readonly string[]): string[] => [...new Set(pairsOf(lines).flatMap(({ label }) => label.split(/\s+/).filter((word) => word.length <= 12 && isStatusWord(word)).slice(-1)))]
/** How much a block alone is like a status window: enough as it stands, or only when it comes again in each answer. */
function levelOf(block: StatusBlock): HuntLevel {
    const alone = rate(block, [])
    if (alone >= ENOUGH) return 'sure'
    return alone > 0 && rate(block, [[block.sign]]) >= ENOUGH ? 'maybe' : 'none'
}
const RANK: Record<HuntLevel, number> = { none: 0, maybe: 1, sure: 2 }
const best = (blocks: readonly StatusBlock[], words = wordsOf): { level: HuntLevel; labels: string[] } => {
    let level: HuntLevel = 'none'
    let labels: string[] = []
    for (const block of blocks) {
        const own = levelOf(block)
        if (RANK[own] > RANK[level]) { level = own; labels = words(block.lines) }
    }
    return { level, labels }
}

/** The longest piece of a script's pattern that stands in the text letter for letter ("\[상태\|(.+)" → "[상태|"); '' when it is too short to say anything. */
export function plainPiece(pattern: string): string {
    const pieces: string[] = []
    let piece = ''
    const end = () => { if (piece) pieces.push(piece); piece = '' }
    let inside = 0
    for (let at = 0; at < pattern.length; at++) {
        const one = pattern[at]
        if (one === '\\') {
            const next = pattern[++at] ?? ''
            if (!inside && next && !/[A-Za-z0-9]/.test(next)) piece += next
            else end()
            continue
        }
        if (inside) { if (one === ']') inside = 0; continue }
        if (one === '[') { end(); inside = 1; continue }
        // (what may be missing or may come again is not part of it)
        if ('*?{'.includes(one)) { piece = piece.slice(0, -1); end(); if (one === '{') while (at < pattern.length && pattern[at] !== '}') at++; continue }
        if ('().|^$+'.includes(one)) { end(); continue }
        piece += one
    }
    end()
    const longest = pieces.map((item) => item.trim()).sort((a, b) => b.length - a.length)[0] ?? ''
    return longest.length >= 3 && /\p{L}/u.test(longest) ? longest : ''
}

function judgeScript(script: HuntScript): { level: HuntLevel; labels: string[] } {
    if (/^@@(?!repeat_back|move_top|move_bottom)/.test(script.out)) return { level: 'none', labels: [] }
    const out = script.out.replace(/^@@\w+\s*/, '')
    const drawn = best(/<[a-z]/i.test(out) ? drawHtml(out) : drawText(out))
    if (drawn.level === 'sure') return drawn
    // what it takes in, or its name, says what it is for: the labels come with the model's own words
    const draws = /<[a-z]/i.test(out)
    const taken = [...new Set(pairsOf(script.in.replace(/\\(.)/g, '$1').split(/[|\n]/).map((part) => part.trim())).map((pair) => pair.label).filter(isStatusWord))]
    if (draws && (taken.length >= 2 || STATUS_NAME.test(script.in) || STATUS_NAME.test(script.name))) return { level: 'maybe', labels: taken.length ? taken : drawn.labels }
    return drawn
}

/** From a quotation mark to right before the one that closes it, or to where there can be none any more (the end of the line). */
const QUOTED: Record<string, RegExp> = { '"': /"(?:[^"\\\n]|\\.)*/y, "'": /'(?:[^'\\\n]|\\.)*/y, '`': /`(?:[^`\\]|\\.)*/y }
/** The texts written in a code: "…", '…', `…`, and Lua's [[…]] and [=[…]=]. */
export function literalsOf(code: string): string[] {
    const opening = /["'`]|\[=*\[/g
    const missing = new Set<string>()
    /** Up to here no closing mark of this kind is left. (a mark that stands before that place and was passed over was one written with a backslash: from there on the text reads the same. Looking again from each of them would take seconds in a long line) */
    const open: Record<string, number> = {}
    const list: string[] = []
    for (let start = opening.exec(code); start; start = opening.exec(code)) {
        const [mark] = start
        let end = -1
        if (mark[0] === '[') {
            const close = `]${mark.slice(1, -1)}]`
            const at = missing.has(close) ? -1 : code.indexOf(close, opening.lastIndex)
            if (at < 0) missing.add(close)
            else end = at + close.length
        } else if (start.index >= (open[mark] ?? 0)) {
            QUOTED[mark].lastIndex = start.index
            QUOTED[mark].test(code)
            const at = QUOTED[mark].lastIndex
            if (code[at] === mark) end = at + 1
            else open[mark] = at
        }
        if (end >= 0) list.push(code.slice(start.index, end))
        opening.lastIndex = end < 0 ? start.index + 1 : end
    }
    return list
}
/** Tags as line breaks. (what stands after the last ">" holds no whole tag) */
const untagged = (text: string): string => { const end = text.lastIndexOf('>') + 1; return text.slice(0, end).replace(/<[^>]*>/g, '\n') + text.slice(end) }
const DRAWS = /<(?:div|span|table|section|details|ul|p|b)\b|innerHTML|createElement|setInnerHTML/i
/** The labels a code writes: they stand in its texts, before a colon or between two tags. Too few of them say nothing. */
export function codeLabels(code: string): string[] {
    if (!DRAWS.test(code)) return []
    const labels = new Set<string>()
    for (const literal of literalsOf(code)) {
        if (literal.length < 4 || literal.length > 60000) continue
        const html = /<[a-z]/i.test(literal)
        const text = plainText(cut(literal.replace(/^(["'`]|\[=*\[)|(["'`]|\]=*\])$/g, '').replace(/\$\{[^{}]*\}/g, '1'), /<style\b/, () => '</style>')).replace(/\\n/g, '\n')
        // (many empty lines one after the other are one)
        for (const [, label] of untagged(text).replace(/\n\s+/g, '\n').matchAll(/(?:^|[\n|,·])\s*[^\p{L}\p{N}\n]{0,6}(\p{L}[\p{L} ]{0,15}?)\s*(?=[:：]|\n|$)/gu)) {
            // (an English word in a code is mostly not a label: only among tags)
            if (isStatusWord(label) && (html || !/^[a-z ]+$/i.test(label))) labels.add(label.trim())
        }
    }
    return labels.size >= 2 ? [...labels] : []
}

const merge = (into: HuntFinding, how: HuntHow, level: HuntLevel, labels: readonly string[] = [], seen = false): void => {
    if (level === 'none') return
    if (!into.how.includes(how)) into.how.push(how)
    if (RANK[level] > RANK[into.level]) { into.level = level; into.labels = [...labels] }
    else if (!into.labels.length) into.labels = [...labels]
    into.labels = [...new Set(into.labels)].slice(0, LABELS_MOST)
    into.seen ||= seen
}

/** Whether these files hold a status window, and how it is made. */
export function judge(material: HuntMaterial): HuntFinding {
    const found: HuntFinding = { ...NOTHING, how: [], labels: [] }
    const inChat = findStatus(material.answers.map((text) => ({ blocks: drawText(text) })))
    if (inChat) merge(found, 'answer', 'sure', wordsInChat(inChat.block.lines), true)
    for (const script of material.scripts) {
        const own = judgeScript(script)
        if (own.level === 'none') continue
        const piece = plainPiece(script.in)
        const seen = Boolean(piece) && material.answers.some((text) => text.includes(piece))
        merge(found, 'script', own.level, own.labels, seen)
    }
    const first = best(material.first.flatMap(drawText), wordsInChat)
    merge(found, 'first', first.level, first.labels)
    if (material.back.trim()) { const back = best(drawHtml(material.back)); merge(found, 'back', back.level, back.labels, back.level === 'sure') }
    for (const code of material.code) { const labels = codeLabels(code); if (labels.length) merge(found, 'code', 'maybe', labels) }
    if (material.told) merge(found, 'told', 'maybe')
    return found
}

type Plain = Record<string, unknown>
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '')
/** The same for a module, from its record. (server/node/bangju/status-read.cjs does this for a bot) */
export function moduleMaterial(module: Plain): HuntMaterial {
    const code: string[] = []
    for (const trigger of listOf(module.trigger) as Plain[]) for (const effect of listOf(trigger?.effect) as Plain[]) {
        if (effect?.type === 'triggerlua' || effect?.type === 'triggercode') code.push(textOf(effect.code))
        else for (const value of Object.values(effect ?? {})) if (typeof value === 'string' && /<[a-z]/i.test(value)) code.push(`${JSON.stringify(value)}\n`)
    }
    if (typeof module.cjs === 'string') code.push(module.cjs)
    const scripts = (listOf(module.regex) as Plain[]).filter((script) => script && (script.type === 'editdisplay' || script.type === 'editoutput') && textOf(script.out).trim().length > 3)
    return {
        scripts: scripts.map((script) => ({ name: textOf(script.comment), in: textOf(script.in), out: textOf(script.out), type: textOf(script.type) })),
        back: textOf(module.backgroundEmbedding), first: [], answers: [], code,
        told: (listOf(module.lorebook) as Plain[]).some((entry) => TOLD.test(textOf(entry?.content))),
    }
}

/** A plugin is code only, so never more than "maybe". It also tells where the plugin draws: only what it puts in an answer or in its box over the input line is found by the 상태 tab. */
export function judgePlugin(code: string, api: unknown): HuntFinding {
    const script = code.slice(0, PLUGIN_MOST)
    const labels = codeLabels(script)
    const box = /\bsetChatPanel\b/.test(script)
    const display = /addRisuScriptHandler\s*\(\s*["'`](?:edit)?display/i.test(script)
    // (a plugin of API 3 lives in a window of its own: its `document` is not the app's)
    const draw = /\bgetRootDocument\b/.test(script) || (!String(api ?? '').startsWith('3') && /\bdocument\s*\.\s*(?:body|createElement|querySelector)/.test(script))
    // (its settings page may say "상태" and "시간" too)
    if (labels.length < 3 || (!box && !display && !draw)) return { ...NOTHING }
    return { level: 'maybe', how: [...(display ? ['code' as const] : []), ...(box ? ['panel' as const] : []), ...(draw ? ['draw' as const] : [])], labels: labels.slice(0, LABELS_MOST), seen: false }
}

/** A work gets what a module tied to it has (what the module puts behind the chat is there as soon as the chat is opened). `modules`: findings by the module's id and namespace. */
export function withModules(own: HuntFinding, tied: readonly string[], modules: ReadonlyMap<string, HuntFinding>): HuntFinding {
    const found: HuntFinding = { ...own, how: [...own.how], labels: [...own.labels] }
    for (const id of tied) { const from = modules.get(id); if (from) merge(found, 'module', from.level, from.labels, from.seen) }
    return found
}

/** What the scripts of a module do that is on for all works: a script counts only for a work in whose last answers it has something to draw. (else every work would have one) */
export interface HuntPiece { piece: string; level: HuntLevel; labels: string[] }
export const piecesOf = (material: HuntMaterial): HuntPiece[] => material.scripts.map((script) => ({ piece: plainPiece(script.in), ...judgeScript(script) })).filter((one) => one.piece && one.level !== 'none')
export function withEverywhere(own: HuntFinding, answers: readonly string[], pieces: readonly HuntPiece[]): HuntFinding {
    const found: HuntFinding = { ...own, how: [...own.how], labels: [...own.labels] }
    for (const { piece, level, labels } of pieces) if (answers.some((text) => text.includes(piece))) merge(found, 'everywhere', level, labels, true)
    return found
}

const HOW_WORDS: Record<HuntHow, string> = {
    answer: '예전 대화에 있음', script: '정규식이 꾸밈', first: '첫 메시지에 있음', back: '대화 배경에 깔림', panel: '플러그인이 입력칸 위에 띄움',
    draw: '플러그인이 화면에 직접 그림', code: '코드로 그림', told: '상태창을 적으라는 말이 있음', module: '묶인 모듈에 있음', everywhere: '전체에 켠 모듈이 꾸밈',
}
export const howLine = (found: HuntFinding): string => found.how.map((how) => HOW_WORDS[how]).join(' · ')
