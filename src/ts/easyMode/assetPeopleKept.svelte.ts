// 방주(g57): "이미지" 탭의 캐릭터 목록에서 사용자가 고친 것(보이는 이름, 합치기, 나누기, 그 밖으로)을 적고 읽는다. 계산은 assetPeople.ts.
//   서버의 `cache/` 자리에 작은 파일 하나로 둔다(상태창에서 고른 것과 같은 방식: statusChoices.svelte.ts). 봇, 모듈, 에셋의 이름과 앱의 저장 자료에는
//   아무것도 적지 않는다. 없어져도 이름에서 읽은 목록으로 돌아갈 뿐이다.
//   두 기기가 같이 적어도 서로 지우지 않게, 파일에 있는 것에 이번에 고친 것 하나만 더해 "그 사이에 바뀌지 않았으면"이라는 조건으로 적는다.
import { readPersistentJsonWithVersion, writePersistentJson, writePersistentJsonConditional } from '../storage/persistentKv'
import { cleanEdits, isEdited, type PeopleEdits } from './assetPeople'

const KEPT_KEY = 'cache/bangju-asset-people.json'

/** By whose list it is: "bot:…" for a bot's additional assets, "module:…" for a module's (the same in every work it is on). */
export type AllPeopleEdits = Record<string, PeopleEdits>
type Change = (own: PeopleEdits) => PeopleEdits

export function cleanAllEdits(raw: unknown): AllPeopleEdits {
    const kept: AllPeopleEdits = {}
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return kept
    for (const [owner, value] of Object.entries(raw)) {
        const own = cleanEdits(value)
        if (isEdited(own)) Object.defineProperty(kept, owner, { value: own, enumerable: true, configurable: true, writable: true })
    }
    return kept
}
const ownOf = (all: AllPeopleEdits, owner: string): PeopleEdits => (Object.hasOwn(all, owner) ? all[owner] : {})
const withChange = (all: AllPeopleEdits, owner: string, change: Change): AllPeopleEdits =>
    cleanAllEdits({ ...Object.fromEntries(Object.entries(all).filter(([key]) => key !== owner)), [owner]: change(ownOf(all, owner)) })

const shown = $state<{ all: AllPeopleEdits }>({ all: {} })
export const peopleEditsOf = (owner: string): PeopleEdits => ownOf(shown.all, owner)

/** What the file held when it was last read or written, and what was changed here since and is not in it yet: the screen shows the one with the other laid over it. */
let inFile: AllPeopleEdits = {}
let pending: { owner: string; change: Change }[] = []
/** How often the file was written from here. */
let writes = 0
const show = () => { shown.all = pending.reduce((all, { owner, change }) => withChange(all, owner, change), inFile) }

let loading: Promise<void> | null = null
export function loadPeopleEdits(): Promise<void> {
    return loading ??= (async () => {
        const before = writes
        try {
            const read = cleanAllEdits((await readPersistentJsonWithVersion<unknown>(KEPT_KEY)).value)
            // (written since this was asked for: the answer may be older than that)
            if (before === writes) { inFile = read; show() }
        }
        catch (error) { console.warn('[Bangju] the changed picture lists could not be read', error) }
        finally { loading = null }
    })()
}

/** The connection broke while it was written: how long after that it is looked whether it was written all the same. */
const LOOK_AGAIN = [0, 1000, 3000]
async function isWritten(owner: string, wanted: AllPeopleEdits, broken: boolean): Promise<boolean> {
    for (const wait of broken ? LOOK_AGAIN : [0]) {
        if (wait) await new Promise((done) => { setTimeout(done, wait) })
        try {
            inFile = cleanAllEdits((await readPersistentJsonWithVersion<unknown>(KEPT_KEY)).value)
            if (JSON.stringify(ownOf(inFile, owner)) === JSON.stringify(ownOf(wanted, owner))) return true
        } catch { /* not reached: looked at once more, or it stays unknown */ }
    }
    return false
}

let writing: Promise<unknown> = Promise.resolve()
/** At once on this screen; the file follows. When it could not be written down it rejects, and the screen goes back to what the file holds. */
export function changePeople(owner: string, change: Change): Promise<void> {
    const own = { owner, change }
    pending.push(own)
    show()
    const run = writing.catch(() => {}).then(async () => {
        try {
            for (let attempt = 0; ; attempt++) {
                const { value, etag } = await readPersistentJsonWithVersion<unknown>(KEPT_KEY)
                inFile = cleanAllEdits(value)
                const next = withChange(inFile, owner, change)
                try {
                    if (etag) await writePersistentJsonConditional(KEPT_KEY, next, etag)
                    else await writePersistentJson(KEPT_KEY, next)
                    inFile = next
                    writes++
                    return
                } catch (error) {
                    // (only another device's writing in between is a reason to try again)
                    if ((error as Error | null)?.name === 'ConflictError' && attempt < 4) continue
                    // (`fetch` throws this when no answer came)
                    if (!await isWritten(owner, next, error instanceof TypeError)) throw error
                    writes++
                    return
                }
            }
        } finally {
            pending = pending.filter((one) => one !== own)
            show()
        }
    })
    writing = run
    return run
}
