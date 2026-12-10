// 방주: 이름으로 Realm에서 찾기의 계산 — 쓰는 봇용(둘째 단계). 보관함 화면(archive-page.html)의 같은 기능과 규칙이 같다.
// Realm 번호가 없는 봇(파일로 넣은 봇)의 Realm 아이디를, 봇 이름으로 Realm을 검색해 채운다. 이름이 같다고 같은 작품은 아니므로:
//   - 누를 때만 찾는다. 알아서 채우지 않는다.
//   - 이름이 완전히 같은 작품만 후보로 삼는다(대소문자와 띄어쓰기 차이는 같은 것으로 본다).
//   - "거의 확실"(이름이 같고, Realm의 작품 설명이 봇의 제작자 노트와 앞부분이 같음)만 미리 체크해 두고, "이름만 같음"은 사용자가 보고 고른다.
//   - 같은 이름의 작품이 여러 사람 것이면(설명이 맞는 것이 한 사람 것뿐인 경우가 아니면) 건너뛴다.
//   - 찾아 보고 적지 않은 봇은 이 브라우저에 적어 두어 다시 찾지 않는다(보관함 화면과 같은 곳에 적는다).
// 이 파일은 앱의 다른 부분을 불러오지 않는다(계산만 한다). 실제로 묻고 적는 일은 realmNameFindApply.ts가 한다.
import { MAX_MAKER_LENGTH, makersOf } from './makers'
import { realmNumberOf } from './realmFill'

/** How many bots are looked up in one go. */
export const NAME_FIND_BATCH = 50
/** Where this browser remembers the bots that were looked up and not written (the archive page uses the same place). */
export const NAME_SKIP_KEY = 'bangju.nameFindSkipped'
export const NAME_SKIP_LIMIT = 5000
/** A description shorter than this says too little to call two works the same. */
const SURE_LENGTH = 20
const NOTES_LENGTH = 300

/** Two names are the same when they differ only in case and spacing. */
export const sameText = (text: unknown): string => String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()
/** The beginning of a description, as it is compared. */
export const notesKey = (text: unknown): string => sameText(text).slice(0, NOTES_LENGTH)

interface CardLike {
    chaId?: string
    name?: string
    type?: string
    trashTime?: number
    realmId?: string
    creatorNotes?: string
    extentions?: Record<string, unknown> | null
}

export interface NameFindTarget { chaId: string; name: string; notes: string }

/** Bots in use with no Realm number and no Realm id written, whose name can be searched for, that were not passed over before. */
export function nameFindTargets(characters: readonly (CardLike | null | undefined)[], skipped: ReadonlySet<string>): NameFindTarget[] {
    const found: NameFindTarget[] = []
    for (const card of characters) {
        if (!card || !card.chaId || card.type === 'group' || card.trashTime) continue
        if (realmNumberOf(card) || makersOf(card).realm || skipped.has(card.chaId)) continue
        const name = typeof card.name === 'string' ? card.name : ''
        if (sameText(name).length < 2) continue
        found.push({ chaId: card.chaId, name, notes: notesKey(card.creatorNotes) })
    }
    return found
}

/** What is asked of Realm for a name (the app's own Realm search asks the same way). Only the name goes out. */
export function realmSearchAsk(name: string, nsfw: boolean): string {
    const words = name.replace(/&&|==/g, ' ').replace(/\s+/g, ' ').trim()
    return `search==${words} __shared&&page==0&&nsfw==${nsfw}&&sort==recommended&&web==other`
}

export interface RealmCard { id: string; name: string; desc?: unknown; authorname?: unknown; creatorName?: unknown; img?: unknown }

/** The works in Realm's answer (a list, or a list under `cards`); anything that is not a work is left out. */
export function readRealmCards(got: unknown): RealmCard[] {
    const cards: unknown[] = Array.isArray(got) ? got : (got && typeof got === 'object' && Array.isArray((got as { cards?: unknown }).cards) ? (got as { cards: unknown[] }).cards : [])
    return cards.filter((card): card is RealmCard => Boolean(card) && typeof card === 'object' && typeof (card as RealmCard).name === 'string' && typeof (card as RealmCard).id === 'string')
}

export type NameVerdict =
    | { kind: 'none' }
    | { kind: 'many'; authors: string[] }
    | { kind: 'found'; author: string; sure: boolean; cardId: string; img: string }

/** Of the works with exactly the bot's name, which one is offered. `notes`: the bot's creator notes as notesKey gives them. */
export function judgeFinds(name: string, cards: readonly RealmCard[], notes: string): NameVerdict {
    const wanted = sameText(name)
    const same = cards.filter((card) => sameText(card.name) === wanted).map((card) => {
        const author = String(card.authorname || card.creatorName || '').replace(/\s+/g, ' ').trim()
        const told = notesKey(card.desc)
        const shorter = Math.min(told.length, notes.length)
        return { card, author, sure: shorter >= SURE_LENGTH && (told.startsWith(notes) || notes.startsWith(told)) }
    }).filter((found) => found.author && found.author.length <= MAX_MAKER_LENGTH)
    if (!same.length) return { kind: 'none' }
    const authors = [...new Set(same.map((found) => found.author))]
    const sure = same.filter((found) => found.sure)
    const sureAuthors = [...new Set(sure.map((found) => found.author))]
    const pick = sureAuthors.length === 1 ? sure[0] : authors.length === 1 ? same[0] : null
    if (!pick) return { kind: 'many', authors }
    return { kind: 'found', author: pick.author, sure: pick.sure, cardId: pick.card.id, img: typeof pick.card.img === 'string' ? pick.card.img : '' }
}

/** The passed-over bots, read from what was stored (anything unreadable counts as none). */
export function readSkipped(stored: string | null | undefined): Set<string> {
    try {
        const parsed: unknown = JSON.parse(stored || '[]')
        return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [])
    } catch {
        return new Set()
    }
}
/** What is stored: the newest NAME_SKIP_LIMIT of them. */
export const writeSkipped = (skipped: ReadonlySet<string>): string => JSON.stringify([...skipped].slice(-NAME_SKIP_LIMIT))

/** Realm's picture of a work, through the app's own way to Realm. */
export const realmPictureUrl = (img: string): string => (img ? `/hub-proxy/resource/${encodeURIComponent(img).replace(/%2F/g, '/')}` : '')
/** The work's page on Realm. */
export const realmPageUrl = (cardId: string): string => `https://realm.risuai.net/character/${encodeURIComponent(cardId)}`

/** The line that says what one run found. */
export function nameFindSummary(counts: { done: number; found: number; none: number; many: number }, ended: 'done' | 'stopped' | 'unreachable'): string {
    const lead = ended === 'unreachable' ? 'Realm이 답하지 않거나 거절해서 멈췄습니다(연달아 세 번). 잠시 뒤에 다시 눌러 주세요. ' : ended === 'stopped' ? '멈췄습니다. ' : ''
    return `${lead}이번에 찾아 본 작품 ${counts.done}개: 후보를 찾은 작품 ${counts.found}개, Realm에서 못 찾은 작품 ${counts.none}개${counts.many ? `, 같은 이름이 여럿이라 건너뛴 작품 ${counts.many}개` : ''}. 체크한 것만 적습니다.`
}
