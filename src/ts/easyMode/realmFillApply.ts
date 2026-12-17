// 방주: Realm 아이디 자동 채우기를 실제로 한다(계산은 realmFill.ts).
// 앱이 Realm을 쓰는 길(hubURL)로 작품 정보를 묻고, makersApply의 길로 봇에 적는다. RisuBard 쪽 코드는 고치지 않는다.
// 앱의 이용 약관에 동의한 브라우저에서만 묻는다(앱이 Realm을 쓰기 전에 받는 그 동의, localStorage의 tos2).
import { DBState } from 'src/ts/stores.svelte'
import { hubURL } from 'src/ts/characterCards'
import { applyMakers } from './makersApply'
import { knownPairs, makersOf, pairFor } from './makers'
import { loadArchivedMakers } from './archivedMakers'
import { REALM_FILL_LIMIT, REALM_TRIED_KEY, isRefusal, readTried, realmCandidates, realmNameOf } from './realmFill'

const TOS_KEY = 'tos2'
const PAUSE_BETWEEN = 150
let current: Promise<RealmFillResult> | null = null

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

export interface RealmFillResult {
    /** Bots Realm was asked about. */
    asked: number
    /** Bots that got a name. */
    filled: number
    /** Bots Realm had no name for. */
    missed: number
    /** Realm could not be reached (the run stopped there). */
    unreachable: boolean
    /** This server refused to pass the question on (the app's sign-in was not accepted). Nothing was marked as asked. */
    refused: boolean
}

export interface RealmFillOptions {
    /** Ask again about bots Realm had no name for lately (when the user presses the button). */
    again?: boolean
    /** How many bots to ask about in this run. */
    limit?: number
}

/**
 * Fills the Realm id of bots in use that were downloaded from Realm inside the app and have none written.
 * Does nothing when the terms of use were not accepted in this browser, or when there is nothing to do.
 */
export async function fillRealmMakers(options: RealmFillOptions = {}): Promise<RealmFillResult> {
    // One run at a time: a second call waits for the first, then looks again.
    while (current) await current.catch(() => {})
    current = run(options)
    try { return await current } finally { current = null }
}

async function run(options: RealmFillOptions): Promise<RealmFillResult> {
    const result: RealmFillResult = { asked: 0, filled: 0, missed: 0, unreachable: false, refused: false }
    let tried: Record<string, number>
    try {
        if (localStorage.getItem(TOS_KEY) !== 'true') return result
        tried = readTried(localStorage.getItem(REALM_TRIED_KEY), Date.now())
    } catch {
        return result
    }
    const candidates = realmCandidates(DBState.db.characters, options.again ? {} : tried, Date.now()).slice(0, options.limit ?? REALM_FILL_LIMIT)
    if (!candidates.length) return result
    // (pairs are learned from the kept bots too)
    const archived = await loadArchivedMakers()
    for (const { chaId, realmId } of candidates) {
        let name = ''
        try {
            // Only the number of the entry goes out to Realm, and not this page's address. From RisuBard 1.1 this server
            // answers on this path only with the app's sign-in cookie; the cookie stops at this server (it strips it
            // before passing the question on).
            const response = await fetch(`${hubURL}/hub/info/${encodeURIComponent(realmId)}`, { credentials: 'same-origin', referrerPolicy: 'no-referrer' })
            // Refused by this server is not "Realm has no name": stop, and do not mark the bot as asked.
            if (isRefusal(response.status)) { result.unreachable = true; result.refused = true; break }
            name = response.ok ? realmNameOf(await response.json()) : ''
        } catch {
            // Realm cannot be reached right now: stop, and ask again on a later visit.
            result.unreachable = true
            break
        }
        result.asked += 1
        // Written only if the box is still empty (the user may have typed one meanwhile).
        const target = DBState.db.characters.find((item) => item?.chaId === chaId)
        if (name && target && !makersOf(target).realm) {
            // The name's pair comes with it: where that Realm id goes with one community id on other bots,
            // and this bot's community box is empty, that box is filled too.
            const known = knownPairs([...DBState.db.characters.filter(Boolean).map((item) => makersOf(item)), ...archived])
            const pairs = pairFor(known, 'realm', name)
            result.filled += applyMakers([chaId], pairs ? { set: { realm: name }, pairs } : { set: { realm: name } }).changed
            delete tried[chaId]
        } else if (!name) {
            result.missed += 1
            tried[chaId] = Date.now()
        }
        await sleep(PAUSE_BETWEEN)
    }
    try { localStorage.setItem(REALM_TRIED_KEY, JSON.stringify(tried)) } catch { /* not remembered: asked again next time */ }
    return result
}
