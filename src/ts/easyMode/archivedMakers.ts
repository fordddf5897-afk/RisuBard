// 방주: 보관된 봇에 적힌 만든 사람(두 칸이 다 적힌 것)을 서버에서 받아 온다.
// 간편 모드는 쓰는 봇만 갖고 있다. 짝(Realm 아이디 ↔ 커뮤 아이디)이 보관된 봇에만 적혀 있어도 알 수 있게,
// 보관함 서버가 읽어 주는 목록을 받아 쓴다. 읽기만 하고, 못 받으면 빈 목록으로 친다(쓰는 봇에서만 알아낸다).
import { forageStorage } from 'src/ts/globalApi.svelte'
import { cleanMaker, type Makers } from './makers'

const FRESH_FOR = 30_000
let kept: Makers[] = []
let keptAt = 0
let loading: Promise<Makers[]> | null = null

/** What the server sent, tidied (anything that is not a pair of two names is dropped). */
export function readArchivedMakers(body: unknown): Makers[] {
    const list = body && typeof body === 'object' ? (body as { makers?: unknown }).makers : null
    if (!Array.isArray(list)) return []
    const makers: Makers[] = []
    for (const item of list) {
        const realm = cleanMaker((item as { realm?: unknown })?.realm)
        const community = cleanMaker((item as { community?: unknown })?.community)
        if (realm && community) makers.push({ realm, community })
    }
    return makers
}

/** The makers written on kept bots (both boxes filled), asked for at most every half minute. */
export async function loadArchivedMakers(): Promise<Makers[]> {
    if (Date.now() - keptAt < FRESH_FOR) return kept
    loading ??= (async () => {
        try {
            const response = await fetch('/api/bangju/archive/makers', { headers: { 'risu-auth': await forageStorage.createAuth() }, cache: 'no-store' })
            if (response.ok) {
                kept = readArchivedMakers(await response.json())
                keptAt = Date.now()
            }
        } catch {
            // no server of this kind, or it cannot be reached: pairs are learned from the bots in use alone
        } finally {
            loading = null
        }
        return kept
    })()
    return loading
}
