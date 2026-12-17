// 방주: Realm 아이디 자동 채우기의 계산.
// 앱 안에서 Realm으로 받은 봇에는 그 작품의 Realm 번호가 남는다(realmId 또는 extentions.risuRealmImportId).
// 그 번호로 Realm에 물어, 작품의 "by" 뒤에 나오는 이름을 만든 사람의 Realm 아이디 칸에 적는다.
//   - 칸이 비어 있는 봇에만 적는다(적어 둔 값은 건드리지 않는다).
//   - 번호로만 찾는다. 이름으로 찾지 않는다(이름이 같은 다른 작품과 헷갈릴 수 있다).
//   - Realm에서 찾지 못한 봇은 한동안 다시 묻지 않는다.
// 이 파일은 앱의 다른 부분을 불러오지 않는다(계산만 한다). 실제로 묻고 적는 일은 realmFillApply.ts가 한다.
import { MAX_MAKER_LENGTH, cleanMaker, makersOf } from './makers'

/** Where this browser remembers which bots Realm had no name for, and when it was asked. */
export const REALM_TRIED_KEY = 'bangju.realmTried'
/** A bot Realm had no name for is asked about again after this long. */
export const REALM_RETRY_AFTER = 7 * 24 * 60 * 60 * 1000
/** How many bots are asked about in one go. */
export const REALM_FILL_LIMIT = 40

interface CardLike {
    chaId?: string
    type?: string
    trashTime?: number
    realmId?: string
    extentions?: Record<string, unknown> | null
}

export interface RealmCandidate { chaId: string; realmId: string }

/** The number of the Realm entry a bot was downloaded from, '' when it was not. */
export function realmNumberOf(card: CardLike | null | undefined): string {
    const value = card?.realmId || card?.extentions?.risuRealmImportId
    return typeof value === 'string' ? value.trim() : ''
}

/** Bots in use that carry a Realm number, have no Realm id written, and were not asked about lately. */
export function realmCandidates(characters: readonly (CardLike | null | undefined)[], tried: Record<string, number>, now: number): RealmCandidate[] {
    const found: RealmCandidate[] = []
    for (const card of characters) {
        if (!card || !card.chaId || card.type === 'group' || card.trashTime) continue
        const realmId = realmNumberOf(card)
        if (!realmId || makersOf(card).realm) continue
        const askedAt = tried[card.chaId]
        if (typeof askedAt === 'number' && now - askedAt < REALM_RETRY_AFTER) continue
        found.push({ chaId: card.chaId, realmId })
    }
    return found
}

/** The name Realm shows after "by" for an entry ('' when there is none that fits the box). */
export function realmNameOf(info: unknown): string {
    if (!info || typeof info !== 'object') return ''
    const { authorname, creatorName } = info as { authorname?: unknown; creatorName?: unknown }
    const name = cleanMaker(authorname) || cleanMaker(creatorName)
    return name.length <= MAX_MAKER_LENGTH ? name : ''
}

/** The remembered bots, read from what was stored (anything unreadable counts as nothing). Old entries are dropped. */
export function readTried(stored: string | null | undefined, now: number): Record<string, number> {
    try {
        const parsed: unknown = JSON.parse(stored || '{}')
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
        const kept: Record<string, number> = {}
        for (const [chaId, askedAt] of Object.entries(parsed)) if (typeof askedAt === 'number' && now - askedAt < REALM_RETRY_AFTER) kept[chaId] = askedAt
        return kept
    } catch {
        return {}
    }
}

/**
 * The answers with which this server itself turns a question to Realm away (RisuBard 1.1: 401 without the app's
 * sign-in cookie, 403 for an address it does not allow). That is not "Realm has no name for it": the bot is not marked as asked.
 */
export const isRefusal = (status: number): boolean => status === 401 || status === 403
