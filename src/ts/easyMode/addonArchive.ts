// 방주: 플러그인을 보관함에 맡기고(앱에서 빼고) 다시 불러오기.
//
// 맡기기: ① 플러그인의 기록을 그대로(코드, 설정값, 켜짐 여부) 서버의 보관함에 보낸다
//         ② 서버에 적힌 것을 다시 읽어, 보낸 것과 글자 하나까지 같은지 본다
//         ③ 같을 때만 앱에서 뺀다(앱의 지우기와 같은 순서).
//         어느 단계든 어긋나면 앱의 플러그인은 그대로 둔다.
// 불러오기: ① 보관함의 기록을 읽는다
//         ② 앱에 같은 이름의 플러그인이 없을 때만 그 기록을 그대로 넣는다(있던 폴더가 남아 있으면 그 폴더로)
//         ③ 앱이 서버에 저장한 것을 확인한다
//         ④ 그 뒤에야 보관함에서 지운다. 저장을 확인하지 못하면 보관함의 것은 남긴다(둘 다 있어도 잃는 것은 없다).
// 플러그인이 앱에 저장해 둔 자료(pluginCustomStorage) 가운데 그 플러그인이 주인으로 기록된 것은 같이 보관함에 맡긴다(종류 plugin-stored):
//   맡기기: 플러그인 기록을 맡긴 뒤에 저장 자료를 보내고, 다시 읽어 같은지 보고, 플러그인을 앱에서 뺀 다음에야 앱의 저장 자료를 뺀다.
//           켜져 있는 플러그인은 그 사이에도 적을 수 있다: 앱에서 뺀 뒤에 한 번 더 보고, 달라졌으면 새 값으로 다시 맡긴다.
//           앱에서 빼는 것은 맡긴 값과 지금 값이 같은 열쇠뿐이다. 그 뒤에 또 바뀐 것은 앱에 남는다.
//           저장 자료를 맡기지 못했으면 앱에 그대로 둔다(플러그인만 보관된다). 뺀 것의 저장을 확인하지 못하면 앱에 도로 넣고, 보관함의 것도 지우지 않는다:
//           저장이 서버에는 됐는데 답만 끊긴 것일 수 있고, 그때 보관함의 것이 하나뿐인 자료다(양쪽에 있어도 잃는 것은 없다. 불러올 때 값이 같으면 묻지 않는다).
//   불러오기: 앱에 없는 열쇠는 그대로 넣는다. 앱에 지금 다른 값이 있는 열쇠가 있으면 먼저 묻는다(보관해 둔 값 / 앱의 값).
//   주인이 기록되지 않은 자료는 누구 것인지 알 수 없으므로 옮기지 않는다.
//
// 모듈은 통째로 빼지 않는다. 속(로어북, 정규식, 트리거 …)만 보관함에 맡기고 앱에는 껍데기(이름, 고유 번호, 그림 이름표)를 남긴다:
//   - 그림 이름표가 앱에 남아 있어서, 앱과 서버의 어떤 정리(파일 정리 버튼, 봇을 지울 때의 정리, 자동 정리)도 그 그림을 지우지 않는다.
//   - 고유 번호가 그대로라 켜 둔 것, 작품·채팅에 묶은 것, 페르소나, 프리셋, 폴더가 하나도 끊기지 않는다.
// 맡기기: ① 기록을 그대로 보관함에 보낸다 ② 서버에 적힌 것을 다시 읽어 글자 하나까지 같은지 본다 ③ 같을 때만 앱의 모듈을 껍데기로 바꾼다.
// 불러오기: ① 보관함의 기록을 읽는다 ② 앱의 껍데기 자리에 그 기록을 그대로 넣는다(껍데기가 바뀌었거나 없으면 먼저 묻는다)
//         ③ 앱이 서버에 저장한 것을 확인한다 ④ 그 뒤에야 보관함에서 지운다.
//
// 플러그인의 "이전 버전": 업데이트가 끝난 뒤에, 업데이트하기 전의 기록 하나를 플러그인마다 한 자리에 둔다(다음 업데이트 때 덮는다).
import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte'
import { forageStorage, requestImmediateSave } from 'src/ts/globalApi.svelte'
import { collectNestedAssetReferences } from 'src/ts/storage/assetRefs'
import { deleteModules, deletePlugins, folderState, moveToFolder, restartPlugins } from './addonsApply'
import { inChunks, isKeptShell, keptModuleState, sameRecord, shellOf, storedAgainst, storedOf, withStored, withoutStored, type KeptModuleState } from './addons'

/** A plugin kept in the archive (what the list shows; the code itself stays on the server until it is restored). */
export interface KeptPlugin {
    key: string
    name: string
    displayName: string
    versionOfPlugin: string
    api: unknown
    enabled: boolean
    archivedAt: number
    folder: string
    bytes: number
    /** What the plugin had stored in the app, kept with it (absent when it had stored nothing that is recorded as its own). */
    stored?: { count: number; bytes: number }
}

type Answer = { status: number; json: Record<string, unknown> | null }

async function ask(path: string, body?: unknown): Promise<Answer> {
    const auth = await forageStorage.createAuth()
    const response = await fetch(path, body === undefined
        ? { headers: { 'risu-auth': auth }, cache: 'no-store' }
        : { method: 'POST', headers: { 'risu-auth': auth, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    let json: Record<string, unknown> | null = null
    try { json = await response.json() } catch { /* an answer that is no JSON is read as no answer */ }
    return { status: response.status, json }
}
const why = (answer: Answer) => (typeof answer.json?.message === 'string' ? answer.json.message : `서버가 ${answer.status}번으로 답했습니다`)

/** The plugins kept in the archive; null when the list could not be read. */
export async function listKeptPlugins(): Promise<{ items: KeptPlugin[]; broken: number } | null> {
    try {
        const [answer, storedAnswer] = await Promise.all([ask('/api/bangju/addons?kind=plugins'), ask('/api/bangju/addons?kind=plugin-stored')])
        if (answer.status !== 200 || !Array.isArray(answer.json?.items)) return null
        // stored data kept with a plugin has the same key (both are told apart by the plugin's name)
        const stored = new Map<string, { count: number; bytes: number }>()
        if (storedAnswer.status === 200 && Array.isArray(storedAnswer.json?.items)) {
            for (const item of storedAnswer.json.items as { key: string; count: number; bytes: number }[]) stored.set(item.key, { count: Number(item.count) || 0, bytes: Number(item.bytes) || 0 })
        }
        const items = (answer.json.items as KeptPlugin[]).map((item) => (stored.has(item.key) ? { ...item, stored: stored.get(item.key) } : item))
        return { items, broken: Array.isArray(answer.json.broken) ? answer.json.broken.length : 0 }
    } catch {
        return null
    }
}

/** How much the given plugins have stored in the app that is recorded as their own (asked before they go to the archive). */
export function storedOfPlugins(names: readonly string[]): { count: number; bytes: number } {
    let count = 0
    let bytes = 0
    for (const name of new Set(names)) {
        const mine = storedOf(DBState.db.pluginCustomStorage, DBState.db.pluginStorageMeta, name)
        count += mine.count
        if (mine.count) bytes += new Blob([JSON.stringify(mine.stored)]).size
    }
    return { count, bytes }
}

export interface ArchiveOutcome {
    done: string[]
    failed: { name: string; why: string }[]
    /** Something the user should know although the move itself went through. */
    note?: string
    /** How many were not started because the user stopped the move. */
    stopped?: number
}

/** Watching a long move: told before each item how many are handled, and asked before each one whether to stop. */
export interface MoveWatch {
    onProgress?: (handled: number, total: number) => void
    shouldStop?: () => boolean
}

/** What a plugin stored, as plain data to send: a copy, so that what the plugin writes meanwhile does not change it. */
const storedNow = (name: string) => {
    const { stored, owners } = storedOf(DBState.db.pluginCustomStorage, DBState.db.pluginStorageMeta, name)
    return JSON.parse(JSON.stringify({ name, stored, owners })) as { name: string; stored: Record<string, unknown>; owners: Record<string, { plugin: string; updatedAt: number }> }
}

/** Sends what a plugin stored to the archive and reads it back. '' = the archive holds exactly this; otherwise why that is not known. */
async function keepStored(key: string, record: ReturnType<typeof storedNow>): Promise<string> {
    try {
        // a copy left from an earlier time has no plugin beside it any more (this plugin was not in the archive a moment ago): it is replaced
        const kept = await ask('/api/bangju/addons/keep', { kind: 'plugin-stored', name: record.name, record, replace: true })
        if (kept.status !== 200) return why(kept)
        const back = await ask(`/api/bangju/addons/record?kind=plugin-stored&key=${key}`)
        return back.status === 200 && sameRecord(back.json?.record, record) ? '' : '적힌 것이 보낸 것과 다릅니다'
    } catch (error) {
        return error instanceof Error ? error.message : String(error)
    }
}

/** Moves plugins to the archive, one after another. Never throws: what went wrong is in the outcome, and such a plugin stays in the app. */
export async function archivePlugins(names: readonly string[], watch: MoveWatch = {}): Promise<ArchiveOutcome> {
    const outcome: ArchiveOutcome = { done: [], failed: [] }
    const all = [...new Set(names)]
    const notes: string[] = []
    let storedMoved = 0
    let handled = 0
    for (const name of all) {
        // stopping is between two plugins: the one in hand is always finished, and those already moved stay moved
        if (watch.shouldStop?.()) { outcome.stopped = all.length - handled; break }
        watch.onProgress?.(handled, all.length)
        handled += 1
        try {
            const plugin = (DBState.db.plugins ?? []).find((item) => item.name === name)
            if (!plugin) { outcome.failed.push({ name, why: '앱에 없는 플러그인입니다' }); continue }
            // the record as plain data, exactly what the app holds
            const record = JSON.parse(JSON.stringify(plugin)) as Record<string, unknown>
            const folders = folderState('plugins')
            const folder = folders.folders.find((item) => item.id === folders.folderByItemId[name])
            const kept = await ask('/api/bangju/addons/keep', { kind: 'plugins', name, record, folder: folder ? { id: folder.id, name: folder.name } : null })
            if (kept.status === 409) { outcome.failed.push({ name, why: '보관함에 같은 이름의 플러그인이 이미 있습니다. 그것을 먼저 불러오거나 지워 주세요' }); continue }
            const key = typeof kept.json?.key === 'string' ? kept.json.key : ''
            if (kept.status !== 200 || !key) { outcome.failed.push({ name, why: why(kept) }); continue }
            const back = await ask(`/api/bangju/addons/record?kind=plugins&key=${key}`)
            if (back.status !== 200 || !sameRecord(back.json?.record, record)) {
                // what is written is not what was sent: that copy is not trusted, and the plugin stays where it is
                try { await ask('/api/bangju/addons/drop', { kind: 'plugins', key }) } catch { /* it is told below either way */ }
                outcome.failed.push({ name, why: '보관함에 적힌 것이 보낸 것과 달라서 옮기지 않았습니다' })
                continue
            }
            // what the plugin stored in the app goes with it: sent, read back, and only then taken out of the app
            const shown = typeof plugin.displayName === 'string' && plugin.displayName ? plugin.displayName : name
            let mine = storedNow(name)
            let notKept = Object.keys(mine.stored).length ? await keepStored(key, mine) : ''
            await deletePlugins([name])
            outcome.done.push(name)
            if (!notKept) {
                // a plugin that is on may have written again while the answers were on their way: what it holds now goes to the archive instead
                const now = storedNow(name)
                if (Object.keys(now.stored).length && !sameRecord(now.stored, mine.stored)) {
                    notKept = await keepStored(key, now)
                    if (!notKept) mine = now
                }
            }
            if (notKept) {
                // nothing was taken out of the app: whatever reached the archive is no use
                try { await ask('/api/bangju/addons/drop', { kind: 'plugin-stored', key }) } catch { /* told below either way */ }
                notes.push(`"${shown}"의 저장 자료 ${Object.keys(storedNow(name).stored).length}개는 보관함에 맡기지 못해 앱에 그대로 두었습니다(${notKept}).`)
            } else {
                // (only what the archive holds exactly as it is now: anything written since stays in the app)
                const keys = storedAgainst(DBState.db.pluginCustomStorage, mine.stored).same
                if (!keys.length) continue
                const next = withoutStored(DBState.db.pluginCustomStorage, DBState.db.pluginStorageMeta, keys)
                DBState.db.pluginCustomStorage = next.storage
                DBState.db.pluginStorageMeta = next.meta as never
                try {
                    await requestImmediateSave({ flushServer: true, rejectOnFailure: true })
                    storedMoved += keys.length
                } catch (error) {
                    // the save is not confirmed: the data goes back into the app, and the copy in the archive stays as well. The save may have
                    // reached the server all the same, and if this page is shut now, that copy is the only one there is.
                    DBState.db.pluginCustomStorage ??= {}
                    DBState.db.pluginStorageMeta ??= {}
                    for (const storedKey of keys) {
                        if (storedKey in DBState.db.pluginCustomStorage) continue
                        DBState.db.pluginCustomStorage[storedKey] = mine.stored[storedKey]
                        DBState.db.pluginStorageMeta[storedKey] = mine.owners[storedKey]
                    }
                    notes.push(`"${shown}"의 저장 자료는 앱에서 뺀 것의 저장을 확인하지 못해 앱에 도로 넣었습니다(${error instanceof Error ? error.message : String(error)}). 보관함에도 그대로 있습니다.`)
                }
            }
        } catch (error) {
            outcome.failed.push({ name, why: error instanceof Error ? error.message : String(error) })
        }
    }
    if (storedMoved) notes.unshift(`저장 자료 ${storedMoved}개도 같이 옮겼습니다.`)
    if (notes.length) outcome.note = notes.join(' ')
    return outcome
}

export interface RestoreOutcome {
    ok: boolean
    name: string
    message: string
    /** Nothing was done yet: stored data kept with the plugin meets other values in the app, and the user has to say which stay. */
    storedAsk?: { total: number; differ: number }
}

/**
 * Brings one kept plugin back into the app, as it was, with what it had stored. Never throws.
 * `choice` says what happens to stored keys that hold another value in the app now: without it, such a meeting is only reported (`storedAsk`).
 */
export async function restorePlugin(key: string, choice?: 'kept' | 'current'): Promise<RestoreOutcome> {
    let name = ''
    try {
        const got = await ask(`/api/bangju/addons/record?kind=plugins&key=${key}`)
        const record = got.json?.record as { name?: unknown; script?: unknown; enabled?: unknown; displayName?: unknown } | undefined
        if (got.status !== 200 || !record || typeof record.name !== 'string' || typeof record.script !== 'string') return { ok: false, name, message: `보관함에서 읽지 못했습니다: ${why(got)}` }
        name = record.name
        const shown = typeof record.displayName === 'string' && record.displayName ? record.displayName : name
        if ((DBState.db.plugins ?? []).some((item) => item.name === name)) {
            return { ok: false, name, message: `앱에 같은 이름의 플러그인("${shown}")이 이미 있어 불러오지 않았습니다. 앱의 것을 지우거나 보관한 뒤에 다시 해 주세요.` }
        }
        // what the plugin had stored, kept beside it under the same key
        let keptStored: { stored?: unknown; owners?: unknown } | null = null
        const storedGot = await ask(`/api/bangju/addons/record?kind=plugin-stored&key=${key}`)
        if (storedGot.status === 200 && storedGot.json?.record) keptStored = storedGot.json.record as { stored?: unknown; owners?: unknown }
        else if (storedGot.status !== 404) return { ok: false, name, message: `"${shown}"와(과) 같이 보관한 저장 자료를 읽지 못해 불러오지 않았습니다: ${why(storedGot)}` }
        let storedPut = 0
        let storedLeft = 0
        if (keptStored) {
            const against = storedAgainst(DBState.db.pluginCustomStorage, keptStored.stored)
            const total = against.missing.length + against.same.length + against.differ.length
            if (against.differ.length && !choice) return { ok: false, name: shown, message: '', storedAsk: { total, differ: against.differ.length } }
            const next = withStored(DBState.db.pluginCustomStorage, DBState.db.pluginStorageMeta, keptStored, choice ?? 'current')
            if (next.put) {
                DBState.db.pluginCustomStorage = next.storage
                DBState.db.pluginStorageMeta = next.meta as never
            }
            storedPut = next.put
            storedLeft = next.left
        }
        DBState.db.plugins = [...(DBState.db.plugins ?? []), record as never]
        const folderId = typeof got.json?.folderId === 'string' ? got.json.folderId : ''
        if (folderId && folderState('plugins').folders.some((item) => item.id === folderId)) moveToFolder('plugins', [name], folderId)
        try {
            await requestImmediateSave({ flushServer: true, rejectOnFailure: true })
        } catch (error) {
            return { ok: false, name, message: `"${shown}"을(를) 앱에 넣었지만 서버에 저장된 것을 확인하지 못했습니다. 보관함의 것은 남겨 두었습니다: ${error instanceof Error ? error.message : String(error)}` }
        }
        restartPlugins(0)
        const dropped = await ask('/api/bangju/addons/drop', { kind: 'plugins', key })
        const state = record.enabled === true ? '켜진 채로' : '꺼진 채로'
        let storedNote = ''
        if (keptStored) {
            // the stored data is in the app now (or the user chose the app's values): its copy in the archive goes too
            try { await ask('/api/bangju/addons/drop', { kind: 'plugin-stored', key }) } catch { /* a copy that stays is replaced the next time this plugin is kept */ }
            storedNote = ` 같이 보관한 저장 자료 ${storedPut}개도 돌려놓았습니다.${storedLeft ? ` ${storedLeft}개는 앱에 있던 값을 그대로 두었습니다.` : ''}`
        }
        if (dropped.status !== 200) return { ok: true, name, message: `"${shown}"을(를) ${state} 불러왔습니다.${storedNote} 보관함의 것은 지우지 못해 남아 있습니다(${why(dropped)}).` }
        return { ok: true, name, message: `"${shown}"을(를) ${state} 불러왔습니다. 설정값도 그대로입니다.${storedNote}` }
    } catch (error) {
        return { ok: false, name, message: `불러오지 못했습니다: ${error instanceof Error ? error.message : String(error)}` }
    }
}

/** Throws a kept plugin away for good. */
export async function purgeKeptPlugin(key: string): Promise<boolean> {
    try {
        if ((await ask('/api/bangju/addons/drop', { kind: 'plugins', key })).status !== 200) return false
        // what it had stored goes with it (there may be none)
        try { await ask('/api/bangju/addons/drop', { kind: 'plugin-stored', key }) } catch { /* a copy that stays is replaced the next time a plugin of this name is kept */ }
        return true
    } catch { return false }
}

// ---- 모듈 ----

/** A module whose inside is kept in the archive (what the list shows). */
export interface KeptModule {
    key: string
    id: string
    name: string
    archivedAt: number
    bytes: number
    lore: number
    regex: number
    trigger: number
    assets: number
}

type Plain = Record<string, unknown>
const plain = (value: unknown): Plain => JSON.parse(JSON.stringify(value)) as Plain
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The modules kept in the archive; null when the list could not be read. */
export async function listKeptModules(): Promise<{ items: KeptModule[]; broken: number } | null> {
    try {
        const answer = await ask('/api/bangju/addons?kind=modules')
        if (answer.status !== 200 || !Array.isArray(answer.json?.items)) return null
        return { items: answer.json.items as KeptModule[], broken: Array.isArray(answer.json.broken) ? answer.json.broken.length : 0 }
    } catch {
        return null
    }
}

/** Picture files the record names only inside its text: they counted as used while the text was in the app, so the shell keeps naming them. */
function refsOnlyInText(record: Plain): string[] {
    const covered = collectNestedAssetReferences(shellOf(record, 0))
    return [...collectNestedAssetReferences(record)].filter((ref) => !covered.has(ref)).sort()
}

/** Moves the inside of modules to the archive, one after another, leaving a shell in the app. Never throws. */
export async function archiveModules(ids: readonly string[], watch: MoveWatch = {}): Promise<ArchiveOutcome> {
    const outcome: ArchiveOutcome = { done: [], failed: [] }
    const all = [...new Set(ids)]
    let handled = 0
    for (const id of all) {
        // stopping is between two modules: the one in hand is always finished, and those already moved stay moved
        if (watch.shouldStop?.()) { outcome.stopped = all.length - handled; break }
        watch.onProgress?.(handled, all.length)
        handled += 1
        let shown = id
        try {
            const module = (DBState.db.modules ?? []).find((item) => item.id === id)
            if (!module) { outcome.failed.push({ name: shown, why: '앱에 없는 모듈입니다' }); continue }
            shown = module.name || '(이름 없음)'
            if (isKeptShell(module)) { outcome.failed.push({ name: shown, why: '이미 보관 중입니다' }); continue }
            // the record as plain data, exactly what the app holds
            const record = plain(module)
            if (typeof record.name !== 'string' || typeof record.id !== 'string') { outcome.failed.push({ name: shown, why: '이름이나 고유 번호가 글자가 아니어서 옮기지 않았습니다' }); continue }
            const kept = await ask('/api/bangju/addons/keep', { kind: 'modules', name: record.name, record })
            if (kept.status === 409) { outcome.failed.push({ name: shown, why: '보관함에 이 모듈이 이미 있습니다. 보관함에서 먼저 불러오거나 영구 삭제해 주세요' }); continue }
            if (kept.status === 413) { outcome.failed.push({ name: shown, why: '모듈이 너무 커서(32MB 초과) 보관하지 못했습니다' }); continue }
            const key = typeof kept.json?.key === 'string' ? kept.json.key : ''
            if (kept.status !== 200 || !key) { outcome.failed.push({ name: shown, why: why(kept) }); continue }
            const letGo = async () => { try { await ask('/api/bangju/addons/drop', { kind: 'modules', key }) } catch { /* it is told below either way */ } }
            const back = await ask(`/api/bangju/addons/record?kind=modules&key=${key}`)
            if (back.status !== 200 || !sameRecord(back.json?.record, record)) {
                await letGo()
                outcome.failed.push({ name: shown, why: '보관함에 적힌 것이 보낸 것과 달라서 옮기지 않았습니다' })
                continue
            }
            // only the module that was sent may be turned into a shell: if it changed while the server answered, it stays
            const modules = DBState.db.modules ?? []
            const at = modules.findIndex((item) => item.id === id)
            if (at < 0 || !sameRecord(plain(modules[at]), record)) {
                await letGo()
                outcome.failed.push({ name: shown, why: '옮기는 사이에 모듈이 바뀌어서 옮기지 않았습니다' })
                continue
            }
            const shell = shellOf(record, Date.now(), refsOnlyInText(record))
            DBState.db.modules = modules.map((item, index) => (index === at ? shell as never : item))
            outcome.done.push(shown)
        } catch (error) {
            outcome.failed.push({ name: shown, why: reason(error) })
        }
    }
    watch.onProgress?.(handled, all.length)
    if (outcome.done.length) {
        ReloadGUIPointer.update((value) => value + 1)
        try {
            await requestImmediateSave({ flushServer: true, rejectOnFailure: true })
        } catch (error) {
            // nothing is lost: the archive has the record, and the app's saved copy still has the whole module until the next save
            outcome.note = `앱이 서버에 저장한 것을 확인하지 못했습니다(${reason(error)}). 잃은 것은 없습니다: 보관함에 내용이 있고, 다음 저장 때 반영됩니다.`
        }
    }
    return outcome
}

export interface ModuleRestoreOutcome extends RestoreOutcome {
    /** Set when nothing was done yet because the user has to be asked first: where the module stands in the app. */
    ask?: KeptModuleState
}

/**
 * Brings the inside of one kept module back, exactly as it was. Never throws.
 * Without `force` it only goes into an untouched shell; otherwise it answers with `ask` and does nothing.
 */
export async function restoreModule(key: string, force = false): Promise<ModuleRestoreOutcome> {
    let name = ''
    try {
        const got = await ask(`/api/bangju/addons/record?kind=modules&key=${key}`)
        const record = got.json?.record as Plain | undefined
        if (got.status !== 200 || !record || typeof record.id !== 'string' || !record.id) return { ok: false, name, message: `보관함에서 읽지 못했습니다: ${why(got)}` }
        name = typeof record.name === 'string' && record.name ? record.name : '(이름 없음)'
        const drop = () => ask('/api/bangju/addons/drop', { kind: 'modules', key })
        const modules = DBState.db.modules ?? []
        const at = modules.findIndex((item) => item.id === record.id)
        const inApp = at >= 0 ? modules[at] as unknown as Plain : undefined
        const state = keptModuleState(inApp)
        if (state === 'whole' && sameRecord(plain(inApp), record)) {
            // the app already holds exactly what is kept (a move that stopped half way): the kept copy is only let go of
            const dropped = await drop()
            return { ok: true, name, message: dropped.status === 200 ? `"${name}"은(는) 앱에 이미 그대로 있어서 보관함의 것만 치웠습니다.` : `"${name}"은(는) 앱에 이미 그대로 있습니다. 보관함의 것은 치우지 못했습니다(${why(dropped)}).` }
        }
        if (state !== 'shell' && !force) return { ok: false, name, message: '', ask: state }
        DBState.db.modules = at >= 0 ? modules.map((item, index) => (index === at ? record as never : item)) : [...modules, record as never]
        ReloadGUIPointer.update((value) => value + 1)
        try {
            await requestImmediateSave({ flushServer: true, rejectOnFailure: true })
        } catch (error) {
            return { ok: false, name, message: `"${name}"을(를) 앱에 넣었지만 서버에 저장된 것을 확인하지 못했습니다. 보관함의 것은 남겨 두었습니다: ${reason(error)}` }
        }
        const dropped = await drop()
        const how = state === 'shell' ? ' 켜 둔 것과 묶어 둔 것도 그대로입니다.' : ''
        if (dropped.status !== 200) return { ok: true, name, message: `"${name}"을(를) 불러왔습니다. 보관함의 것은 지우지 못해 남아 있습니다(${why(dropped)}).` }
        return { ok: true, name, message: `"${name}"을(를) 불러왔습니다.${how}` }
    } catch (error) {
        return { ok: false, name, message: `불러오지 못했습니다: ${reason(error)}` }
    }
}

/**
 * Throws a kept module away for good: the kept record, and the shell in the app when it is an untouched shell
 * (with the app's own delete). A module in the app that is no shell any more, or a shell something was put into, stays.
 * `key` is empty for a shell whose record the archive does not have.
 */
export async function purgeKeptModule(key: string, id: string): Promise<{ ok: boolean; message: string }> {
    try {
        if (key) {
            const dropped = await ask('/api/bangju/addons/drop', { kind: 'modules', key })
            if (dropped.status !== 200 && dropped.status !== 404) return { ok: false, message: `보관함에서 지우지 못했습니다: ${why(dropped)}` }
        }
        const inApp = (DBState.db.modules ?? []).find((item) => item.id === id) as unknown as Plain | undefined
        if (keptModuleState(inApp) === 'shell') {
            deleteModules([id])
            return { ok: true, message: key ? '보관함에서 지우고, 앱의 빈 모듈도 지웠습니다.' : '앱의 빈 모듈을 지웠습니다.' }
        }
        return { ok: true, message: inApp ? '보관함에서 지웠습니다. 앱에 있는 모듈은 그대로 두었습니다.' : '보관함에서 지웠습니다.' }
    } catch (error) {
        return { ok: false, message: `지우지 못했습니다: ${reason(error)}` }
    }
}

/** How many file names go into one question about sizes (the server takes up to 100000; many modules of pictures have more than that together). */
const SIZE_QUESTION = 20000

/**
 * The sizes of picture files on the server, by file name. A file the server does not have is left out.
 * Asked in pieces; when a piece cannot be asked, `sizes` is null and `error` says why (nothing is shown as if it were known).
 */
export async function pictureSizes(names: readonly string[]): Promise<{ sizes: Record<string, number> | null; error: string }> {
    const sizes: Record<string, number> = {}
    try {
        for (const piece of inChunks(names, SIZE_QUESTION)) {
            const answer = await ask('/api/bangju/addons/asset-sizes', { names: piece })
            const got = answer.json?.sizes
            if (answer.status !== 200 || !got || typeof got !== 'object') return { sizes: null, error: why(answer) }
            Object.assign(sizes, got as Record<string, number>)
        }
        return { sizes, error: '' }
    } catch (error) {
        return { sizes: null, error: reason(error) }
    }
}

// ---- 플러그인의 이전 버전(업데이트하기 바로 전 것 하나) ----

export interface PreviousPlugin {
    key: string
    name: string
    displayName: string
    versionOfPlugin: string
    archivedAt: number
    bytes: number
}

/** The versions kept from before an update, one per plugin; null when the list could not be read. */
export async function listPreviousPlugins(): Promise<PreviousPlugin[] | null> {
    try {
        const answer = await ask('/api/bangju/addons?kind=plugin-previous')
        if (answer.status !== 200 || !Array.isArray(answer.json?.items)) return null
        return answer.json.items as PreviousPlugin[]
    } catch {
        return null
    }
}

/** Keeps a plugin as it was before its update. The one kept before for this plugin is written over. Never throws. */
export async function keepPreviousPlugin(record: Plain): Promise<{ ok: boolean; why: string }> {
    try {
        if (typeof record.name !== 'string' || !record.name) return { ok: false, why: '이름이 없는 플러그인입니다' }
        const kept = await ask('/api/bangju/addons/keep', { kind: 'plugin-previous', name: record.name, record, replace: true })
        if (kept.status === 413) return { ok: false, why: '플러그인이 너무 커서(32MB 초과) 보관하지 못했습니다' }
        const key = typeof kept.json?.key === 'string' ? kept.json.key : ''
        if (kept.status !== 200 || !key) return { ok: false, why: why(kept) }
        const back = await ask(`/api/bangju/addons/record?kind=plugin-previous&key=${key}`)
        if (back.status !== 200 || !sameRecord(back.json?.record, record)) {
            try { await ask('/api/bangju/addons/drop', { kind: 'plugin-previous', key }) } catch { /* it is told either way */ }
            return { ok: false, why: '보관함에 적힌 것이 보낸 것과 달랐습니다' }
        }
        return { ok: true, why: '' }
    } catch (error) {
        return { ok: false, why: reason(error) }
    }
}

/** Puts a plugin record in the place of the plugin of the same name, saves, and loads the plugins again. */
export async function putPluginBack(record: Plain): Promise<{ ok: boolean; message: string }> {
    const name = typeof record.name === 'string' ? record.name : ''
    const shown = typeof record.displayName === 'string' && record.displayName ? record.displayName : name
    const plugins = DBState.db.plugins ?? []
    const at = plugins.findIndex((item) => item.name === name)
    if (!name || typeof record.script !== 'string') return { ok: false, message: '되돌릴 기록이 플러그인이 아닙니다.' }
    if (at < 0) return { ok: false, message: `앱에 "${shown}"이(가) 없어서 되돌리지 않았습니다.` }
    DBState.db.plugins = plugins.map((item, index) => (index === at ? record as never : item))
    try {
        await requestImmediateSave({ flushServer: true, rejectOnFailure: true })
    } catch (error) {
        return { ok: false, message: `"${shown}"을(를) 되돌렸지만 서버에 저장된 것을 확인하지 못했습니다: ${reason(error)}` }
    }
    restartPlugins(0)
    return { ok: true, message: `"${shown}"을(를) ${typeof record.versionOfPlugin === 'string' && record.versionOfPlugin ? `v${record.versionOfPlugin}` : '이전 버전'}(으)로 되돌렸습니다.` }
}

/** Puts a plugin back to the version kept before its last update; the kept copy is let go of once the app saved. Never throws. */
export async function rollbackPlugin(key: string): Promise<RestoreOutcome> {
    let name = ''
    try {
        const got = await ask(`/api/bangju/addons/record?kind=plugin-previous&key=${key}`)
        const record = got.json?.record as Plain | undefined
        if (got.status !== 200 || !record || typeof record.name !== 'string') return { ok: false, name, message: `보관해 둔 이전 버전을 읽지 못했습니다: ${why(got)}` }
        name = record.name
        const put = await putPluginBack(record)
        if (!put.ok) return { ok: false, name, message: `${put.message} 보관해 둔 이전 버전은 남겨 두었습니다.` }
        const dropped = await ask('/api/bangju/addons/drop', { kind: 'plugin-previous', key })
        return { ok: true, name, message: dropped.status === 200 ? put.message : `${put.message} 보관해 둔 것은 지우지 못해 남아 있습니다(${why(dropped)}).` }
    } catch (error) {
        return { ok: false, name, message: `되돌리지 못했습니다: ${reason(error)}` }
    }
}

/** Lets go of the version kept before an update (when its plugin is deleted). */
export async function dropPreviousPlugin(key: string): Promise<boolean> {
    try { return (await ask('/api/bangju/addons/drop', { kind: 'plugin-previous', key })).status === 200 } catch { return false }
}
