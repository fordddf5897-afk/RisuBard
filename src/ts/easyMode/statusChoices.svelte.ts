// 방주(g50): 상태창 — 작품마다 정한 것(어느 덩어리가 상태창인지, 대화에서는 접을지, 이 작품에서는 보지 않을지).
//   서버의 `cache/` 자리에 작은 파일 하나로 둔다. 봇의 자료와 앱의 저장 자료에는 아무것도 적지 않는다. 없어져도 저절로 찾는 것으로 돌아갈 뿐이다.
//   두 기기가 같이 적어도 서로 지우지 않게, 읽은 것에 한 작품만 고쳐 "그 사이에 바뀌지 않았으면"이라는 조건으로 적는다(플러그인 권한과 같은 방식).
import { readPersistentJsonWithVersion, writePersistentJson, writePersistentJsonConditional } from '../storage/persistentKv'
import { cleanSign, type StatusSign } from './statusFind'

const KEPT_KEY = 'cache/bangju-status.json'

export interface StatusChoice {
    /** Chosen by hand; without it the one most like a status window is taken. */
    pick?: StatusSign
    /** Folded inside the chat. */
    fold?: boolean
    /** Not to be shown for this work. */
    off?: boolean
}
export type StatusChoices = Record<string, StatusChoice>

export function cleanStatusChoices(raw: unknown): StatusChoices {
    const kept: StatusChoices = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return kept
    for (const [chaId, own] of Object.entries(raw as Record<string, StatusChoice | null>)) {
        if (!own || typeof own !== 'object') continue
        const pick = cleanSign(own.pick)
        const choice: StatusChoice = { ...(pick ? { pick } : {}), ...(own.fold === true ? { fold: true } : {}), ...(own.off === true ? { off: true } : {}) }
        if (Object.keys(choice).length) Object.defineProperty(kept, chaId, { value: choice, enumerable: true, configurable: true, writable: true })
    }
    return kept
}
export function withStatusChoice(kept: StatusChoices, chaId: string, change: StatusChoice): StatusChoices {
    const own = { ...(Object.hasOwn(kept, chaId) ? kept[chaId] : {}), ...change }
    return cleanStatusChoices({ ...Object.fromEntries(Object.entries(kept).filter(([id]) => id !== chaId)), [chaId]: own })
}

export const statusChoices = $state<{ all: StatusChoices; read: boolean }>({ all: {}, read: false })
export const statusChoiceOf = (chaId: string): StatusChoice => (Object.hasOwn(statusChoices.all, chaId) ? statusChoices.all[chaId] : {})

let loading: Promise<void> | null = null
export function loadStatusChoices(): Promise<void> {
    return loading ??= (async () => {
        try { statusChoices.all = cleanStatusChoices((await readPersistentJsonWithVersion<unknown>(KEPT_KEY)).value) }
        catch (error) { console.warn('[Bangju] status choices could not be read', error) }
        finally { statusChoices.read = true; loading = null }
    })()
}

let writing: Promise<unknown> = Promise.resolve()
/** At once on this screen; the file follows. Rejects when it could not be written down. */
export function chooseStatus(chaId: string, change: StatusChoice): Promise<void> {
    statusChoices.all = withStatusChoice(statusChoices.all, chaId, change)
    const run = writing.catch(() => {}).then(async () => {
        for (let attempt = 0; ; attempt++) {
            const { value, etag } = await readPersistentJsonWithVersion<unknown>(KEPT_KEY)
            const next = withStatusChoice(cleanStatusChoices(value), chaId, change)
            try {
                if (etag) await writePersistentJsonConditional(KEPT_KEY, next, etag)
                else await writePersistentJson(KEPT_KEY, next)
                return
            } catch (error) { if (attempt >= 4) throw error }
        }
    })
    writing = run
    return run
}
