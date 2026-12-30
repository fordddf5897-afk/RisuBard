// 방주(g50): 대화의 글에서 상태창을 찾기. 화면에 그려진 글(DOM)을 읽기만 하는 계산이다.
//   상태창은 만드는 방법이 작품마다 다르다: 정규식이 꾸민 상자, 모델이 쓴 글 상자(코드), 표, "장소: … / 시간: …" 같은 줄.
//   그래서 만드는 방법을 보지 않고, 다 그려진 답에서 "글이 아닌 덩어리"를 골라 상태창다운지 점수를 매긴다:
//     - 상태창에 쓰는 말(장소, 시간, 호감도, 소지품 …)이 **이름표 자리**에 있는가. 이야기 글 속의 말은 세지 않는다.
//     - 답마다 같은 모양으로 되풀이되는가. 답의 맨 앞이나 맨 뒤인가.
//   상태창이 없는 대화에서 아무것도 나오지 않는 것이 먼저라서, 이름표에 그런 말이 하나도 없으면 저절로 고르지는 않는다(직접 고를 수는 있다).
//   지켜보고 접는 일은 statusWatch.svelte.ts, 작품마다 고른 것은 statusChoices.svelte.ts.

export type StatusKind = 'box' | 'code' | 'table' | 'text'
/** How a status window is known again in another answer: how it is built, and what its labels are. */
export interface StatusSign {
    kind: StatusKind
    /** The tag, the classes and the outer style: the same each time when a script draws it. '' when that says nothing (a code box). */
    look: string
    keys: string[]
    /** Its first line, when that is a heading ("상태창"). Only where `look` is '': there is nothing else that stays the same when the labels change. */
    title?: string
    /** Not in an answer but beside the chat all the time: in its background, or in a box a plugin keeps over the input line. */
    place?: StatusPlace
}
export type StatusPlace = 'back' | 'panel'
export interface StatusBlock {
    /** The elements it is made of: one, or a few that stand one after the other (a heading and its list). */
    nodes: Element[]
    sign: StatusSign
    lines: string[]
    /** Stands at the start or the end of the answer. */
    edge: boolean
    score: number
}

const SKIPPED = new Set(['STYLE', 'SCRIPT', 'LINK', 'META', 'TEMPLATE', 'BR', 'HR', 'AUDIO', 'VIDEO', 'IFRAME', 'IMG', 'SVG'])
const TEXTS = new Set(['P', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'SPAN', 'MARK', 'A', 'CODE', 'I', 'U', 'S', 'SMALL', 'X-EM'])
const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'CODE', 'EM', 'FONT', 'I', 'LABEL', 'MARK', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'U', 'X-EM', 'BUTTON', 'PROGRESS', 'METER', 'INPUT'])
/** Boxes the app itself puts among the text. */
const NOT_THE_WORK = '.x-risu-tool-call, [data-inlay-id], [data-inlay-image-id], .x-risu-risu-inlay-image'

const WORDS = [
    /(상태|스탯|스테이터스|체력|생명력|마나|기력|스태미나|호감|애정도|신뢰도|친밀|욕망|욕구|흥분|피로|스트레스|기분|감정|컨디션|건강|날짜|요일|시간|시각|장소|위치|날씨|계절|소지품|소지금|인벤|골드|재화|잔고|복장|의상|옷차림|착장|차림|속마음|속내|관계|목표|퀘스트|임무|진행도|레벨|경험치|자세)/,
    /\b(status|stats?|hp|mp|sp|exp|xp|lv|level|health|mana|stamina|affection|affinity|trust|mood|emotions?|feelings?|condition|date|day|time|location|place|weather|season|inventory|gold|money|outfit|cloth(?:es|ing)|attire|posture|thoughts?|relationship|goals?|quests?|objective|arousal|stress|fatigue)\b/i,
    /(状態|ステータス|体力|魔力|好感度|信頼|気分|感情|日付|時間|時刻|場所|天気|所持|服装|関係|目標|状态|时间|地点|心情|好感|衣着|天气|日期)/,
]
/** "📍 골목 | 🕐 저녁": small pictures that stand where a label stands, and the label each is read as. */
const PICTURES: readonly (readonly [string, RegExp])[] = [
    ['장소', /^[\u{1F4CD}\u{1F4CC}\u{1F5FA}\u{1F3E0}\u{1F3E1}\u{1F3D9}\u{1F9ED}]/u], ['시간', /^[\u{1F550}-\u{1F567}\u{23F0}\u{231A}\u{1F570}\u{23F3}\u{231B}]/u], ['날짜', /^[\u{1F4C5}\u{1F4C6}\u{1F5D3}]/u],
    ['날씨', /^[\u{2600}\u{2601}\u{26C5}\u{26C8}\u{2744}\u{1F324}-\u{1F32C}\u{1F319}\u{1F321}\u{2614}]/u], ['호감', /^[\u{2764}\u{2665}\u{1F493}-\u{1F49E}\u{1F5A4}\u{1F90D}\u{1F9E1}]/u], ['소지금', /^[\u{1F4B0}\u{1FA99}\u{1F4B5}\u{1F4B4}]/u],
    ['복장', /^[\u{1F455}\u{1F454}\u{1F457}\u{1F458}\u{1F9E5}\u{1F45A}]/u], ['소지품', /^[\u{1F392}\u{1F4E6}\u{1F45C}]/u], ['속마음', /^\u{1F4AD}/u], ['기력', /^[\u{1F50B}\u{26A1}]/u],
]
export const isStatusWord = (label: string): boolean => WORDS.some((words) => words.test(label))

/** "시간: 밤⏎장소: 집" straight in a box: lines of their own (the box keeps them so by its style, which is not looked at here). */
const listed = (text: string): boolean => text.includes('\n') && text.split('\n').filter((part) => /^[^\p{L}\p{N}]*\p{L}[^:：\n]{0,23}[:：]\s*\S/u.test(part)).length >= 2
/** The text of these elements, line by line as it stands on the screen. */
export function linesOf(nodes: readonly Node[], withButtons = true): string[] {
    const lines: string[] = []
    let line = ''
    const end = () => { const clean = line.replace(/[\u200b-\u200d\u2060\u180e\ufeff]/g, '').replace(/\s+/g, ' ').trim(); if (clean) lines.push(clean); line = '' }
    const walk = (node: Node, code: boolean) => {
        if (node.nodeType === 3) {
            const text = node.nodeValue ?? ''
            if (!code && !listed(text)) { line += text; return }
            const parts = text.split('\n')
            parts.forEach((part, at) => { line += part; if (at < parts.length - 1) end() })
            return
        }
        if (!(node instanceof Element)) return
        const tag = node.tagName.toUpperCase()
        if (tag === 'BR') { end(); return }
        if (SKIPPED.has(tag) || (!withButtons && node.matches('button, label[for], [risu-btn], [risu-trigger], summary'))) return
        // (the cells of a table's row are one line: "장소 | 항구")
        const cell = tag === 'TD' || tag === 'TH'
        const block = !INLINE.has(tag) && !cell
        if (block) end()
        else line += cell && line ? ' | ' : ' '
        for (const child of node.childNodes) walk(child, code || tag === 'PRE')
        if (block) end()
        else line += ' '
    }
    for (const node of nodes) walk(node, false)
    end()
    return lines
}

export interface StatusPair { label: string; value: string }
/** "장소: 항구 | 시간: 밤" → its labels with their values. What has no label is left out. */
export function pairsOf(lines: readonly string[]): StatusPair[] {
    const pairs: StatusPair[] = []
    for (const line of lines) {
        const cells = line.split(/\s*[|│┃]\s*/).map((cell) => cell.trim()).filter(Boolean)
        const read = (text: string) => {
            const match = /^[^\p{L}\p{N}]*(\p{L}[^:：=]{0,23}?)\s*[:：=]\s*(\S.*)$/u.exec(text)
            if (match) { pairs.push({ label: match[1].replace(/[^\p{L}\p{N}]+$/u, ''), value: match[2] }); return true }
            // "호감도 34 / 100", "HP 72"
            const number = /^[^\p{L}\p{N}]*(\p{L}[^\d:：=]{0,23}?)\s*[([]?\s*([+-]?\d.*)$/u.exec(text)
            const picture = PICTURES.find(([, look]) => look.test(text))
            const said = picture ? text.replace(/^[\p{Extended_Pictographic}\ufe0f\u200d\s]+/u, '') : ''
            if (picture && said && said.length <= 60) { pairs.push({ label: picture[0], value: said }); return true }
            if (number && text.length <= 48) { pairs.push({ label: number[1].replace(/[^\p{L}\p{N}]+$/u, ''), value: number[2] }); return true }
            return false
        }
        const found = cells.map(read)
        // (a table's row, or "기분 · 두근거림": a name and what it is)
        if (!found.some(Boolean)) {
            const two = cells.length === 2 ? cells : line.split(/\s+[·•‧–—-]\s+/)
            if (two.length === 2 && two[0].length <= 16 && /\p{L}/u.test(two[0])) pairs.push({ label: two[0].replace(/^[^\p{L}\p{N}]+/u, ''), value: two[1] })
        }
    }
    return pairs
}
/** What stands where a label stands: before a value, or as a short line of its own ("장소" over "항구"). */
export function labelsOf(lines: readonly string[]): string[] {
    const labels = pairsOf(lines).map((pair) => pair.label)
    for (const line of lines) if (line.length <= 14 && /\p{L}/u.test(line) && !/[.!?。…"“”]$/.test(line)) labels.push(line.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    return [...new Set(labels.filter(Boolean))]
}

/** A look may be long (a box with all its styles written on it) and is kept with the choices of the work: the rest of a long one is told by a number, the same each time. */
const LOOK_MOST = 600
function shortLook(look: string): string {
    if (look.length <= LOOK_MOST) return look
    let one = 0xdeadbeef
    let two = 0x41c6ce57
    for (let at = 0; at < look.length; at++) {
        const code = look.charCodeAt(at)
        one = Math.imul(one ^ code, 2654435761)
        two = Math.imul(two ^ code, 1597334677)
    }
    return `${look.slice(0, LOOK_MOST - 40)}#${look.length}#${(one >>> 0).toString(36)}${(two >>> 0).toString(36)}`
}
function lookOf(node: Element): string {
    const tag = node.tagName.toUpperCase()
    const classes = [...node.classList].filter((name) => !name.startsWith('hljs') && !name.startsWith('language-')).sort()
    // (numbers in a style may be the very values it shows: a bar's width)
    const style = (node.getAttribute('style') ?? '').toLowerCase().replace(/\s+/g, '').replace(/[\d.]+(%|px|rem|em|vw)/g, '#$1')
    const first = [...node.children].filter((child) => child.tagName.toUpperCase() !== 'STYLE').slice(0, 1).map((child) => `${child.tagName.toUpperCase()}.${[...child.classList].sort().join('.')}`).join()
    if (!classes.length && !style) return ''
    return shortLook(`${tag}.${classes.join('.')}|${style}|${first}`)
}
const overlap = (a: readonly string[], b: readonly string[]): number => {
    if (!a.length || !b.length) return 0
    const other = new Set(b)
    const both = a.filter((key) => other.has(key)).length
    return both / (new Set([...a, ...b]).size)
}
/** The same status window, as it stands in another answer. */
export function sameSign(a: StatusSign, b: StatusSign): boolean {
    if (a.kind !== b.kind || a.place !== b.place) return false
    if (a.look && a.look === b.look) return true
    return overlap(a.keys, b.keys) >= 0.5
}
export function cleanSign(raw: unknown): StatusSign | undefined {
    const sign = raw as Partial<StatusSign> | null | undefined
    if (!sign || typeof sign !== 'object' || !['box', 'code', 'table', 'text'].includes(String(sign.kind))) return undefined
    const keys = Array.isArray(sign.keys) ? sign.keys.filter((key): key is string => typeof key === 'string').slice(0, 24).map((key) => key.slice(0, 40)) : []
    const look = typeof sign.look === 'string' ? sign.look.slice(0, LOOK_MOST) : ''
    const title = typeof sign.title === 'string' && sign.title ? { title: sign.title.slice(0, TITLE_MOST) } : {}
    const place = sign.place === 'back' || sign.place === 'panel' ? { place: sign.place } : {}
    return look || keys.length ? { kind: sign.kind as StatusKind, look, keys, ...title, ...place } : undefined
}

/** The labels by which it is known again: those before a colon when there are some, else all. */
function keysOf(lines: readonly string[]): string[] {
    const pairs = pairsOf(lines).map((pair) => pair.label)
    return [...new Set(pairs.length >= 2 ? pairs : labelsOf(lines))].slice(0, 24)
}

const TITLE_MOST = 24
/** "[상태창]" over the lines with the values. */
function titleOf(lines: readonly string[]): string {
    const first = (lines.length > 1 ? lines[0] : '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    return first.length <= TITLE_MOST && /\p{L}/u.test(first) && !pairsOf([lines[0]]).length ? first : ''
}

const textLength = (node: Node) => (node.textContent ?? '').replace(/\s+/g, '').length

/** Mostly sentences: a box around the story, not a box beside it. */
const isStory = (part: Element): boolean => {
    const lines = linesOf([part])
    const story = lines.filter((line) => line.length > 40 && !pairsOf([line]).length).join('').length
    return story > lines.join('').length * 0.5
}

/** The parts of an answer, as they stand one after the other (what only wraps them is looked through). */
function partsOf(root: Element): Element[] {
    const parts: Element[] = []
    for (const child of root.children) {
        if (child.matches('[data-painter-body], [data-inline-run]')) parts.push(...partsOf(child))
        else parts.push(child)
    }
    return parts
}

/** Every block in this answer that could be a status window. `skip`: the titles of folded parts the app adds (the model's thoughts). */
export function statusBlocks(root: Element, skip: readonly string[] = []): StatusBlock[] {
    const all = textLength(root)
    const blocks: StatusBlock[] = []
    const add = (nodes: Element[], kind: StatusKind, edge: boolean) => {
        const lines = linesOf(nodes)
        if (lines.join('').length < 3) return
        const sign: StatusSign = { kind, look: kind === 'box' || kind === 'table' ? lookOf(nodes[0]) : '', keys: keysOf(lines) }
        if (!sign.look && !sign.keys.length) return
        const title = sign.look ? '' : titleOf(lines)
        if (title) sign.title = title
        blocks.push({ nodes, sign, lines, edge, score: 0 })
    }
    const read = (parts: Element[], depth: number) => {
        const shown = parts.filter((part) => !SKIPPED.has(part.tagName.toUpperCase()) && textLength(part) > 0)
        let run: Element[] = []
        const flush = (last: boolean) => {
            if (run.length) {
                const lines = linesOf(run)
                const pairs = pairsOf(lines)
                const labels = new Set(pairs.map((pair) => pair.label))
                // lines of talk look alike ("미카: 안녕"): there the same names come again, or what is said stands in quotes
                const talk = pairs.some((pair) => /^["“'‘「『]/.test(pair.value)) || labels.size < pairs.length
                if (labels.size >= 3 && !talk && pairs.reduce((sum, pair) => sum + pair.value.length, 0) / pairs.length <= 60) add(run, 'text', last || run[0] === shown[0])
            }
            run = []
        }
        for (const [at, part] of shown.entries()) {
            const tag = part.tagName.toUpperCase()
            if (part.matches(NOT_THE_WORK) || (tag === 'DETAILS' && skip.includes((part.querySelector('summary')?.textContent ?? '').trim()))) { flush(false); continue }
            const edge = at === 0 || at === shown.length - 1
            if (TEXTS.has(tag)) {
                const lines = linesOf([part])
                const pairs = pairsOf(lines)
                const title = lines.length === 1 && lines[0].length <= 24 && isStatusWord(lines[0]) && !pairs.length
                if (title) { flush(false); run = [part] }
                else if (pairs.length && pairs.length >= lines.length * 0.6) run.push(part)
                else flush(false)
                continue
            }
            flush(false)
            // one box around the whole answer: the status window may be inside
            if (depth < 3 && tag !== 'PRE' && tag !== 'TABLE' && part.children.length > 1 && textLength(part) > all * 0.6 && isStory(part)) { read([...part.children], depth + 1); continue }
            add([part], tag === 'PRE' || part.querySelector(':scope > pre') ? 'code' : tag === 'TABLE' ? 'table' : 'box', edge)
        }
        flush(true)
    }
    read(partsOf(root), 0)
    return blocks
}

const SEEN_TWICE = 3
/** At least this much, to be taken for one without being asked. */
export const ENOUGH = 4.5
/** How much this block is like a status window. `others`: the signs of the blocks in the other answers looked at. */
export function rate(block: StatusBlock, others: readonly (readonly StatusSign[])[]): number {
    const words = labelsOf(block.lines).filter(isStatusWord).length
    if (!words) return 0
    const pairs = pairsOf(block.lines)
    const length = block.lines.join('').length
    const repeated = others.some((signs) => signs.some((sign) => sameSign(sign, block.sign)))
    const controls = block.nodes.reduce((sum, node) => sum + node.querySelectorAll('button, [risu-btn], [risu-trigger]').length, 0)
    return (repeated ? SEEN_TWICE : 0) + Math.min(words, 3) * 1.5 + Math.min(pairs.length, 4) * 0.5 + (pairs.some((pair) => /\d/.test(pair.value)) ? 0.5 : 0) + (block.edge ? 1 : 0)
        - (length > 1500 ? 2 : 0) - (block.sign.kind === 'text' ? 1 : 0) - (controls >= 3 && pairs.length < 2 ? 3 : 0)
}

export interface StatusAnswer { blocks: StatusBlock[] }
/**
 * The status window among the latest answers (newest first): the block that was chosen for this work (by any of these signs), or else the one that is most like one.
 * `at`: in which of the answers it stands last.
 */
export function findStatus(answers: readonly StatusAnswer[], chosen?: readonly StatusSign[], before?: StatusSign, known: readonly (readonly StatusSign[])[] = []): { at: number; block: StatusBlock } | null {
    const newest = (signs: readonly StatusSign[]) => {
        for (const [at, answer] of answers.entries()) {
            const block = answer.blocks.findLast((item) => signs.some((sign) => sameSign(item.sign, sign)))
            if (block) return { at, block }
        }
        return null
    }
    if (chosen) return newest(chosen)
    let best: StatusBlock | null = null
    for (const [at, answer] of answers.slice(0, 3).entries()) {
        const others = [...answers.filter((_, index) => index !== at).map((item) => item.blocks.map((block) => block.sign)), ...known]
        for (const block of answer.blocks) {
            // (the one shown until now stays, unless another is clearly more like one)
            block.score = rate(block, others) + (before && sameSign(before, block.sign) ? 1 : 0)
            if (block.score >= ENOUGH && (!best || block.score > best.score)) best = block
        }
    }
    return best ? newest([best.sign]) : null
}

/** The last words of its labels: "미카의 호감도" → "호감도". They stay when it tells of somebody else. */
const endsOf = (sign: StatusSign): string[] => [...new Set(sign.keys.map((key) => (key.split(/\s+/).at(-1) ?? '').toLowerCase()).filter(Boolean))]
/** A last word that names what a status window tells. Not so in a line that only has such a word somewhere ("지금 시간 돼"). */
const NAMED = [new RegExp(`${WORDS[0].source}(?:[^\\s이가을를은는의에로와과]|수치|지수|목록|단계|점수)?$`), new RegExp(`${WORDS[1].source}$`, 'i'), new RegExp(`${WORDS[2].source}\\S?$`)]
const isName = (word: string): boolean => NAMED.some((named) => named.test(word))
const isHeading = (title: string): boolean => isStatusWord(title) || /정보|현황|프로필|info|profile|hud/i.test(title)
/** The answers looked at for this, at most (each with everything in it is held against each other one). */
const FOLLOWED_MOST = 40
/**
 * The status window that is folded, in all the forms it has in this chat; `sign` first. A code box, a table or plain lines have nothing but their labels to be known by,
 * and those change: another person is told of, a line comes along, the chat is translated or not. One with a `look` is known by that, whatever it says.
 * Another form of it is one of the same kind that
 *   - says the same of somebody else, or has the same heading, or is the same as a form that is known already (they change little by little), and never stands in one answer with it; or
 *   - has come more than once since the window was seen last, with labels of a status window; or, in a chat where it never was, is the one `found` there.
 * One whose heading says that it is something else ("[할 일]", where the window has "[상태창]") is none; nor is one that only comes again and has no heading, where the window has one.
 * `seen`: what stands in the answers, the oldest first.
 */
export function formsOf(sign: StatusSign, seen: readonly (readonly StatusSign[])[], found?: () => StatusSign | undefined): StatusSign[] {
    if (sign.look || sign.place) return [sign]
    const ownTitle = sign.title && isHeading(sign.title) ? sign.title : ''
    const alike = (one: StatusSign | undefined): one is StatusSign => Boolean(one && one.kind === sign.kind && !one.look && !one.place)
    // each different one once: forms[0] is the one folded
    const forms: StatusSign[] = [sign]
    const nameOf = (one: StatusSign): string => [one.title ?? '', ...one.keys].join('\n')
    const ids = new Map([[nameOf(sign), 0]])
    const idOf = (one: StatusSign): number => {
        const name = nameOf(one)
        const id = ids.get(name) ?? forms.push(one) - 1
        ids.set(name, id)
        return id
    }
    const answers = seen.slice(-FOLLOWED_MOST).map((signs) => signs.filter(alike).map(idOf))
    const auto = found?.()
    const autoId = alike(auto) ? idOf(auto) : -1
    const ends = forms.map(endsOf)
    const names = ends.map((words) => words.filter(isName).length)
    const memo = new Map<number, boolean>()
    const same = (a: number, b: number): boolean => {
        const pair = Math.min(a, b) * forms.length + Math.max(a, b)
        let is = memo.get(pair)
        if (is === undefined) memo.set(pair, is = a === b || sameSign(forms[a], forms[b]))
        return is
    }
    const mine = new Set([0])
    const isMine = (id: number): boolean => [...mine].some((own) => same(own, id))
    const headed = (id: number): boolean => !ownTitle || !forms[id].title || isHeading(forms[id].title ?? '')
    /** It stands in an answer beside the window itself. */
    const beside = (id: number): boolean => answers.some((answer) => answer.some((one) => same(one, id)) && answer.some((one) => !same(one, id) && isMine(one)))
    const akin = (id: number): boolean => isMine(id) || (ownTitle !== '' && forms[id].title === ownTitle)
        || (names[id] > 0 && ends[id].length >= 2 && [...mine].some((own) => overlap(ends[own], ends[id]) >= 0.5))
    for (;;) {
        const next = forms.findIndex((_, id) => !mine.has(id) && (same(0, id) || (headed(id) && akin(id) && !beside(id))))
        if (next >= 0) { mine.add(next); continue }
        const last = answers.findLastIndex((answer) => answer.some(isMine))
        // (it was never in these answers: then it can only be the one that is found in them)
        if (last < 0 && auto && !mine.has(autoId)) {
            if (autoId < 0 || names[autoId] < 2 || !headed(autoId)) return [sign]
            mine.add(autoId)
            continue
        }
        const since = answers.slice(last + 1)
        const times = (id: number): number => since.filter((answer) => answer.some((one) => same(one, id))).length
        // (the earliest: one that came between stays one of its forms, however often the next one comes)
        const first = (id: number): number => since.findIndex((answer) => answer.some((one) => same(one, id)))
        // (beside it until now, and alone since: that is another window of the same, when it says the same of somebody else)
        const again = [...new Set(since.flat())].filter((id) => !mine.has(id) && names[id] >= 2 && times(id) >= 2 && headed(id) && (!ownTitle || forms[id].title) && (akin(id) || !beside(id))).sort((a, b) => first(a) - first(b) || times(b) - times(a) || names[b] - names[a])
        if (!again.length) return [...mine].map((id) => forms[id])
        mine.add(again[0])
    }
}

/** The boxes of a chat's background (what a module or the work puts behind the chat). */
export const backBlocks = (root: Element): StatusBlock[] => statusBlocks(root).map((block) => ({ ...block, sign: { ...block.sign, place: 'back' } }))
/** The whole box of a plugin is one block, known again by the plugin's name for it. */
export function panelBlock(box: Element, id: string): StatusBlock | null {
    const lines = linesOf([box])
    return lines.join('').length < 3 ? null : { nodes: [box], sign: { kind: 'box', look: `panel|${id}`, keys: keysOf(lines), place: 'panel' }, lines, edge: true, score: 0 }
}
/** Of what stands beside the chat: the one that was chosen, or else the one most like a status window. It stands there once, so that it comes again says nothing. */
export function findBeside(blocks: readonly StatusBlock[], chosen?: StatusSign, before?: StatusSign): StatusBlock | null {
    if (chosen) return blocks.find((block) => sameSign(block.sign, chosen)) ?? null
    let best: StatusBlock | null = null
    for (const block of blocks) {
        block.score = rate(block, []) + (before && sameSign(before, block.sign) ? 1 : 0)
        if (block.score >= ENOUGH && (!best || block.score > best.score)) best = block
    }
    return best
}

/** One line that says what stands in it ("등대 아래 · 오후 7시 · 비"), without its title. */
export function statusWords(lines: readonly string[], most = 90): string {
    const plain = lines.map((line) => line.replace(/^[\s\p{P}\p{S}]+|[\s[\]【】〔〕]+$/gu, '').replace(/\s*[|│┃]\s*/g, ' · ')).filter((line, at) => line && !(at < 2 && line.length <= 12 && /^(상태창?|스탯창?|status( ?window)?|ステータス|状态栏?|정보창?)$/i.test(line)))
    let words = ''
    for (const line of plain) {
        const next = words ? `${words} · ${line}` : line
        if (next.length > most) return words || `${line.slice(0, most - 1)}…`
        words = next
    }
    return words
}
