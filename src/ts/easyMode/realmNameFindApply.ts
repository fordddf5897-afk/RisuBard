// 방주: 이름으로 Realm에서 찾기를 실제로 한다(계산은 realmNameFind.ts) — 쓰는 봇용.
// 앱이 Realm을 쓰는 길(hubURL)로 봇 이름을 검색하고, makersApply의 길로 봇에 적는다. RisuBard 쪽 코드는 고치지 않는다.
// 나가는 것은 봇의 이름뿐이다. 로그인 정보, 쿠키, 이 페이지의 주소는 싣지 않는다.
import { DBState } from 'src/ts/stores.svelte'
import { hubURL } from 'src/ts/characterCards'
import { applyMakers, type MakersUndo } from './makersApply'
import { knownPairs, makersOf, pairFor } from './makers'
import { loadArchivedMakers } from './archivedMakers'
import { judgeFinds, readRealmCards, realmSearchAsk, type NameFindTarget, type NameVerdict, type RealmCard } from './realmNameFind'

const PAUSE_SECOND_LOOK = 150
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

/** The works Realm finds for a name. Throws when Realm refuses or cannot be reached (that is not "none found"). */
export async function searchRealmByName(name: string, nsfw: boolean): Promise<RealmCard[]> {
    // RisuBard 1.1부터 이 길(/hub-proxy)은 앱의 로그인 쿠키가 있어야 답한다. 쿠키는 이 서버까지만 가고, 서버가 Realm으로 넘길 때 지운다.
    const response = await fetch(`${hubURL}/realm/${encodeURIComponent(realmSearchAsk(name, nsfw))}`, { credentials: 'same-origin', referrerPolicy: 'no-referrer' })
    if (!response.ok) throw new Error(`Realm answered ${response.status}`)
    return readRealmCards(await response.json())
}

/** Looks one bot up: adult works too first, and when no work of that name is among them, the all-ages list once more. */
export async function findByName(target: NameFindTarget): Promise<NameVerdict> {
    let verdict = judgeFinds(target.name, await searchRealmByName(target.name, true), target.notes)
    if (verdict.kind === 'none') {
        await sleep(PAUSE_SECOND_LOOK)
        verdict = judgeFinds(target.name, await searchRealmByName(target.name, false), target.notes)
    }
    return verdict
}

/**
 * Writes the chosen names into the Realm id of those bots — only where that box is still empty. Where the name goes
 * with one community id on other bots and the bot's community box is empty, that box is filled too.
 */
export async function applyNameFinds(picks: readonly { chaId: string; author: string }[]): Promise<{ changed: number; kept: number; undo: MakersUndo }> {
    const archived = await loadArchivedMakers()
    const undo: MakersUndo = { before: [], tags: null }
    let changed = 0
    let kept = 0
    for (const { chaId, author } of picks) {
        const target = DBState.db.characters.find((item) => item?.chaId === chaId)
        if (!target) continue
        // the user may have written one meanwhile: it stays
        if (makersOf(target).realm) { kept += 1; continue }
        const known = knownPairs([...DBState.db.characters.filter(Boolean).map((item) => makersOf(item)), ...archived])
        const pairs = pairFor(known, 'realm', author)
        const result = applyMakers([chaId], pairs ? { set: { realm: author }, pairs } : { set: { realm: author } })
        changed += result.changed
        undo.before.push(...result.undo.before)
    }
    return { changed, kept, undo }
}
