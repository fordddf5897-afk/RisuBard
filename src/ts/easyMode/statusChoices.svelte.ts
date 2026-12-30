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
    /** What is folded: the one that stood there when folding was turned on. Without it (it could not be told again in another answer, or it was turned on before this was remembered) the one found now is. */
    folds?: StatusSign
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
        const folds = own.fold === true && !pick ? cleanSign(own.folds) : undefined
        const choice: StatusChoice = { ...(pick ? { pick } : {}), ...(own.fold === true ? { fold: true } : {}), ...(folds ? { folds } : {}), ...(own.off === true ? { off: true } : {}) }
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

/** What the file held when it was last read or written, and what was chosen here since and is not in it yet. The screen shows the one with the other laid over it. */
let inFile: StatusChoices = {}
let chosen: { chaId: string; change: StatusChoice }[] = []
/** How often the file was written from here. */
let writes = 0
const show = () => { statusChoices.all = chosen.reduce((all, { chaId, change }) => withStatusChoice(all, chaId, change), inFile) }

let loading: Promise<void> | null = null
export function loadStatusChoices(): Promise<void> {
    return loading ??= (async () => {
        const before = writes
        try {
            const read = cleanStatusChoices((await readPersistentJsonWithVersion<unknown>(KEPT_KEY)).value)
            // (written since this was asked for: the answer may be older than that)
            if (before === writes) { inFile = read; show() }
        }
        catch (error) { console.warn('[Bangju] status choices could not be read', error) }
        finally { statusChoices.read = true; loading = null }
    })()
}

/** The connection broke while it was written: how long after that it is looked whether it was written all the same. (the server may be writing it still, or not be reached yet) */
const LOOK_AGAIN = [0, 1000, 3000]
/** Whether the file has for this work what was to be written, although the answer said something else or never came. */
async function isWritten(chaId: string, wanted: StatusChoices, broken: boolean): Promise<boolean> {
    const own = (all: StatusChoices) => JSON.stringify(Object.hasOwn(all, chaId) ? all[chaId] : null)
    for (const wait of broken ? LOOK_AGAIN : [0]) {
        if (wait) await new Promise((done) => { setTimeout(done, wait) })
        try {
            inFile = cleanStatusChoices((await readPersistentJsonWithVersion<unknown>(KEPT_KEY)).value)
            if (own(inFile) === own(wanted)) return true
        } catch { /* not reached: looked at once more, or it stays unknown */ }
    }
    return false
}

let writing: Promise<unknown> = Promise.resolve()
/** At once on this screen; the file follows. When it could not be written down it rejects, and the screen goes back to what the file holds. */
export function chooseStatus(chaId: string, change: StatusChoice): Promise<void> {
    const own = { chaId, change }
    chosen.push(own)
    show()
    const run = writing.catch(() => {}).then(async () => {
        try {
            for (let attempt = 0; ; attempt++) {
                const { value, etag } = await readPersistentJsonWithVersion<unknown>(KEPT_KEY)
                inFile = cleanStatusChoices(value)
                const next = withStatusChoice(inFile, chaId, change)
                try {
                    if (etag) await writePersistentJsonConditional(KEPT_KEY, next, etag)
                    else await writePersistentJson(KEPT_KEY, next)
                    inFile = next
                    writes++
                    return
                } catch (error) {
                    // (only another device's writing in between is a reason to try again: a screen that may not write any more, or a server that does not answer, says the same each time)
                    if ((error as Error | null)?.name === 'ConflictError' && attempt < 4) continue
                    // (`fetch` throws this when no answer came)
                    if (!await isWritten(chaId, next, error instanceof TypeError)) throw error
                    writes++
                    return
                }
            }
        } finally {
            chosen = chosen.filter((one) => one !== own)
            show()
        }
    })
    writing = run
    return run
}
