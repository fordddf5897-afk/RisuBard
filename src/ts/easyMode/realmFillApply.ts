// 방주: Realm 아이디 자동 채우기를 실제로 한다(계산은 realmFill.ts).
// 앱이 Realm을 쓰는 길(hubURL)로 작품 정보를 묻고, makersApply의 길로 봇에 적는다. RisuBard 쪽 코드는 고치지 않는다.
// 앱의 이용 약관에 동의한 브라우저에서만 묻는다(앱이 Realm을 쓰기 전에 받는 그 동의, localStorage의 tos2).
import { DBState } from 'src/ts/stores.svelte'
import { hubURL } from 'src/ts/characterCards'
import { applyMakers } from './makersApply'
import { makersOf } from './makers'
import { REALM_FILL_LIMIT, REALM_TRIED_KEY, readTried, realmCandidates, realmNameOf } from './realmFill'

const TOS_KEY = 'tos2'
const PAUSE_BETWEEN = 150
let running = false

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

/**
 * Fills the Realm id of bots in use that were downloaded from Realm inside the app and have none written.
 * Quiet when there is nothing to do, when the terms of use were not accepted here, or when Realm cannot be reached.
 * Returns how many bots got a name.
 */
export async function fillRealmMakers(): Promise<number> {
    if (running) return 0
    let tried: Record<string, number>
    try {
        if (localStorage.getItem(TOS_KEY) !== 'true') return 0
        tried = readTried(localStorage.getItem(REALM_TRIED_KEY), Date.now())
    } catch {
        return 0
    }
    const candidates = realmCandidates(DBState.db.characters, tried, Date.now()).slice(0, REALM_FILL_LIMIT)
    if (!candidates.length) return 0
    running = true
    let filled = 0
    try {
        for (const { chaId, realmId } of candidates) {
            let name = ''
            try {
                // No login, no cookies and not this page's address: only the number of the entry goes out.
                const response = await fetch(`${hubURL}/hub/info/${encodeURIComponent(realmId)}`, { credentials: 'omit', referrerPolicy: 'no-referrer' })
                name = response.ok ? realmNameOf(await response.json()) : ''
            } catch {
                // Realm cannot be reached right now: stop, and ask again on a later visit.
                break
            }
            // Written only if the box is still empty (the user may have typed one meanwhile).
            const target = DBState.db.characters.find((item) => item?.chaId === chaId)
            if (name && target && !makersOf(target).realm) filled += applyMakers([chaId], { set: { realm: name } }).changed
            else if (!name) tried[chaId] = Date.now()
            await sleep(PAUSE_BETWEEN)
        }
        try { localStorage.setItem(REALM_TRIED_KEY, JSON.stringify(tried)) } catch { /* not remembered: asked again next time */ }
    } finally {
        running = false
    }
    return filled
}
