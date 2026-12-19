// 방주: 챗봇(작품)의 한 줄 소개와 등장인물을 보조 모델에게 부탁하기(모델에 보낼 글을 만드는 부분).
// 모델에 가는 글은 지시문 하나와 "설정의 일부" 하나뿐이다.
//   지시문 — BOT_LINE_PROMPT, BOT_CAST_PROMPT. 둘 다 사용자의 승인을 받은 글이다. 한 글자라도 바꾸려면 먼저 사용자에게 보여 주고
//           승인을 받아야 한다(botIntro.test.ts가 글을 그대로 붙들고 있다).
//   설정의 일부 — 사용자에게 말한 그대로:
//     한 줄 소개: 봇 이름, 설명의 앞부분, 첫 메시지의 앞부분. 합쳐서 BOT_MATERIAL_LIMIT 글자까지.
//     등장인물:   봇 이름, 로어북 항목의 이름 모두, 각 항목 내용의 앞 CAST_EXCERPT 글자. 합쳐서 BOT_MATERIAL_LIMIT 글자까지이고,
//                 넘치면 내용부터 줄여서 이름이 먼저 다 들어가게 한다. "항목 이름만 보내기"를 켜면 이름만 간다.
//                 로어북이 없는 봇은 설명의 앞부분을 대신 보낸다(이름만 보내기를 켰으면 보낼 것이 없으므로 묻지 않는다).
//     첫 메시지(등장인물의 경우), 대화 내용, 그림은 보내지 않는다.
// 답은 여기서 어디에도 적지 않는다. 화면이 보여 주고, 사용자가 넣겠다고 할 때만 작품에 넣는다.
import type { IntroMessage } from './moduleIntro'

export const BOT_LINE_PROMPT = `아래는 캐릭터 챗봇의 설정 일부입니다. 이 챗봇이 어떤 작품인지 한국어로 한 문장(60자 이내)의 소개를 써 주세요.
- 설정에 있는 것만 씁니다. 없는 내용을 지어내지 않습니다.
- 누가 나오고 어떤 상황인지가 드러나게 씁니다.
- 인사말, 머리말, 따옴표 없이 소개 한 문장만 출력합니다.`

export const BOT_CAST_PROMPT = `아래는 캐릭터 챗봇의 이름과 설정 자료입니다. 이 자료에서 등장인물(사람이나 인격이 있는 존재)만 골라 한국어로 정리해 주세요.
- 자료에 있는 것만 적습니다. 없는 인물을 지어내지 않습니다.
- 장소, 물건, 단체, 규칙, 세계관 설명처럼 인물이 아닌 것은 적지 않습니다.
- 한 줄에 한 명씩 적습니다. 자료에 설명할 내용이 있으면 "이름: 한 줄 설명"으로, 이름밖에 없으면 이름만 적습니다.
- 인물이면 빠짐없이 모두 적습니다. 사용자(주인공) 자신은 적지 않습니다.
- 인사말, 머리말, 목록 기호 없이 그 줄들만 출력합니다.`

/** The most characters of a bot that go to the model in one request. */
export const BOT_MATERIAL_LIMIT = 6000
/** The most characters of one lore entry's content that go with its name. */
export const CAST_EXCERPT = 100
/** Of the one-line material, the most the first message may take (the description comes first). */
const FIRST_MESSAGE_SHARE = 1500
/** An excerpt shorter than this says nothing: below it only the names are sent. */
const SMALLEST_EXCERPT = 10

/** The most characters of a one-line introduction that are kept. */
export const LINE_LIMIT = 200
/** One person of the cast. `note` is '' when the model gave the name alone. */
export interface CastPerson { name: string; note: string }
export const CAST_NAME_LIMIT = 60
export const CAST_NOTE_LIMIT = 200
export const CAST_PEOPLE_LIMIT = 200
/** How many of the cast a work's page shows before "더 보기". */
export const CAST_SHOWN = 8

interface LoreLike { key?: unknown; comment?: unknown; content?: unknown; mode?: unknown }
interface BotLike { name?: unknown; desc?: unknown; firstMessage?: unknown; globalLore?: unknown }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim()
const entryName = (entry: LoreLike): string => oneLine(text(entry.comment)) || oneLine(text(entry.key))
/** The lore entries of a bot that are entries (a folder line is only a heading). */
function loreEntries(bot: BotLike): LoreLike[] {
    return (Array.isArray(bot.globalLore) ? bot.globalLore : []).filter((entry): entry is LoreLike => Boolean(entry) && typeof entry === 'object' && (entry as LoreLike).mode !== 'folder')
}
const botName = (bot: BotLike) => oneLine(text(bot.name)) || '(이름 없음)'

/** The part of a bot sent for a one-line introduction: its name, the beginning of its description, the beginning of its first message. */
export function lineMaterial(bot: BotLike, limit = BOT_MATERIAL_LIMIT): string {
    let out = `챗봇 이름: ${botName(bot)}`
    const description = text(bot.desc).trim()
    const first = text(bot.firstMessage).trim()
    // the description comes first; the first message gets what it leaves, and at least its own share when there is one
    const firstRoom = first ? Math.min(FIRST_MESSAGE_SHARE, first.length + '\n첫 메시지의 앞부분:\n'.length) : 0
    if (description) {
        const head = '\n설명의 앞부분:\n'
        const room = Math.max(0, limit - out.length - head.length - firstRoom)
        if (room > 0) out += head + description.slice(0, room)
    }
    if (first) {
        const head = '\n첫 메시지의 앞부분:\n'
        const room = limit - out.length - head.length
        if (room > 0) out += head + first.slice(0, room)
    }
    return out.slice(0, limit)
}

export interface CastMaterial {
    /** What goes to the model; '' when there is nothing to send. */
    text: string
    /** From where it was taken. 'none': nothing can be sent (no lore entries, and the description may not go because only names may). */
    from: 'lore' | 'description' | 'none'
    /** Lore entries in the bot, and how many of their names fit. */
    entries: number
    sent: number
    /** Whether the beginning of each entry's content went with its name. */
    excerpts: boolean
}

/**
 * The part of a bot sent to find its cast: its name and the list of its lore entries — every name, each with the
 * beginning of its content when there is room. A bot with no lore entries sends the beginning of its description
 * instead; with `namesOnly` it sends nothing, since there are no names to send.
 */
export function castMaterial(bot: BotLike, limit = BOT_MATERIAL_LIMIT, namesOnly = false): CastMaterial {
    const head = `챗봇 이름: ${botName(bot)}`
    const entries = loreEntries(bot)
    if (!entries.length) {
        const description = text(bot.desc).trim()
        if (namesOnly || !description) return { text: '', from: 'none', entries: 0, sent: 0, excerpts: false }
        const lead = '\n설명의 앞부분:\n'
        return { text: (head + lead + description.slice(0, Math.max(0, limit - head.length - lead.length))).slice(0, limit), from: 'description', entries: 0, sent: 0, excerpts: false }
    }
    const listHead = `\n로어북 항목 ${entries.length}개:`
    const names = entries.map((entry) => `[${entryName(entry) || '이름 없는 항목'}]`)
    // the names first: as many as fit
    let room = limit - head.length - listHead.length
    let sent = 0
    for (const name of names) {
        if (room < name.length + 1) break
        room -= name.length + 1
        sent += 1
    }
    // then the beginning of each entry's content, the same share for each, when the room that is left is worth it
    const share = namesOnly || sent < names.length ? 0 : Math.min(CAST_EXCERPT, Math.floor(room / Math.max(1, sent)) - 1)
    const excerpts = share >= SMALLEST_EXCERPT
    const lines = names.slice(0, sent).map((name, at) => {
        if (!excerpts) return name
        const content = oneLine(text(entries[at].content)).slice(0, share)
        return content ? `${name} ${content}` : name
    })
    return { text: `${head}${listHead}\n${lines.join('\n')}`.slice(0, limit), from: 'lore', entries: entries.length, sent, excerpts }
}

/** What the model receives for a one-line introduction: the approved text, then the part of the bot. Nothing else. */
export function lineMessages(bot: BotLike): IntroMessage[] {
    return [
        { role: 'system', content: BOT_LINE_PROMPT },
        { role: 'user', content: lineMaterial(bot) },
    ]
}

/** What the model receives to find the cast: the approved text, then the part of the bot. Null when there is nothing to send. */
export function castMessages(bot: BotLike, namesOnly = false): IntroMessage[] | null {
    const material = castMaterial(bot, BOT_MATERIAL_LIMIT, namesOnly)
    if (!material.text) return null
    return [
        { role: 'system', content: BOT_CAST_PROMPT },
        { role: 'user', content: material.text },
    ]
}

const unquote = (value: string): string => value.replace(/^["'“”‘’「『]+/, '').replace(/["'“”‘’」』]+$/, '').trim()

/** The model's answer as a one-line introduction: its first line that says something, without quotes around it; '' when there is none. */
export function readLineAnswer(answer: unknown): string {
    const line = text(answer).split('\n').map((item) => unquote(item.trim())).find((item) => item.length > 0) ?? ''
    return line.slice(0, LINE_LIMIT)
}

/** The model's answer as a cast: one person a line, "name: note" or the name alone. List marks are dropped; a name is kept once. */
export function readCastAnswer(answer: unknown): CastPerson[] {
    const people: CastPerson[] = []
    const seen = new Set<string>()
    for (const raw of text(answer).split('\n')) {
        const line = raw.trim().replace(/^(?:[-*•·]+|\d+[.)])\s*/, '').trim()
        if (!line) continue
        const cut = line.search(/[:：]/)
        const name = unquote(cut < 0 ? line : line.slice(0, cut)).slice(0, CAST_NAME_LIMIT).trim()
        const note = cut < 0 ? '' : line.slice(cut + 1).trim().slice(0, CAST_NOTE_LIMIT)
        if (!name || seen.has(name)) continue
        seen.add(name)
        people.push({ name, note })
        if (people.length >= CAST_PEOPLE_LIMIT) break
    }
    return people
}

/**
 * (g36) A cast as text the user can edit by hand: one person a line, "name: note" (the name alone when there is no note).
 * readCastAnswer reads it back the same way it reads a model's answer. Never sent to a model.
 */
export function castAsText(people: readonly CastPerson[]): string {
    return people.map((person) => (person.note ? `${person.name}: ${person.note}` : person.name)).join('\n')
}
/** Said over the box in which a cast is edited by hand. */
export const CAST_EDIT_HINT = '한 줄에 한 명씩 적습니다. "이름: 설명" 모양이고, 설명은 없어도 됩니다.'

/** A cast as it is stored with a work: only well-formed people, within the limits. */
export function cleanCast(value: unknown): CastPerson[] {
    if (!Array.isArray(value)) return []
    const people: CastPerson[] = []
    for (const item of value) {
        if (!item || typeof item !== 'object') continue
        const name = oneLine(text((item as CastPerson).name)).slice(0, CAST_NAME_LIMIT)
        if (!name) continue
        people.push({ name, note: oneLine(text((item as CastPerson).note)).slice(0, CAST_NOTE_LIMIT) })
        if (people.length >= CAST_PEOPLE_LIMIT) break
    }
    return people
}

/** One line under the "등장인물" button that says what goes to the model. */
export function castSendingLine(material: CastMaterial, namesOnly: boolean): string {
    if (material.from === 'none') return namesOnly
        ? '로어북이 없는 작품이라 이름만으로는 찾을 수 없습니다. "항목 이름만 보내기"를 끄면 설명의 앞부분을 보냅니다.'
        : '로어북도 설명도 없어서 보낼 것이 없습니다.'
    if (material.from === 'description') return '로어북이 없는 작품이라 설명의 앞부분을 보냅니다.'
    const part = material.sent < material.entries ? `로어북 항목 ${material.entries}개 가운데 앞의 ${material.sent}개의 이름` : `로어북 항목 ${material.entries}개의 이름`
    return material.excerpts ? `${part}과 각 항목 내용의 앞부분을 보냅니다.` : `${part}만 보냅니다.`
}
