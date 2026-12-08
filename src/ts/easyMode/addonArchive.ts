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
// 플러그인이 저장해 둔 자기 설정값(pluginCustomStorage)은 앱이 지우지 않으므로 그대로 앱에 남아, 불러오면 다시 쓰인다.
import { DBState } from 'src/ts/stores.svelte'
import { forageStorage, requestImmediateSave } from 'src/ts/globalApi.svelte'
import { loadPlugins } from 'src/ts/plugins/plugins.svelte'
import { deletePlugins, folderState, moveToFolder } from './addonsApply'
import { sameRecord } from './addons'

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
        const answer = await ask('/api/bangju/addons?kind=plugins')
        if (answer.status !== 200 || !Array.isArray(answer.json?.items)) return null
        return { items: answer.json.items as KeptPlugin[], broken: Array.isArray(answer.json.broken) ? answer.json.broken.length : 0 }
    } catch {
        return null
    }
}

export interface ArchiveOutcome {
    done: string[]
    failed: { name: string; why: string }[]
}

/** Moves plugins to the archive, one after another. Never throws: what went wrong is in the outcome, and such a plugin stays in the app. */
export async function archivePlugins(names: readonly string[]): Promise<ArchiveOutcome> {
    const outcome: ArchiveOutcome = { done: [], failed: [] }
    for (const name of [...new Set(names)]) {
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
            await deletePlugins([name])
            outcome.done.push(name)
        } catch (error) {
            outcome.failed.push({ name, why: error instanceof Error ? error.message : String(error) })
        }
    }
    return outcome
}

export interface RestoreOutcome {
    ok: boolean
    name: string
    message: string
}

/** Brings one kept plugin back into the app, as it was. Never throws. */
export async function restorePlugin(key: string): Promise<RestoreOutcome> {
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
        DBState.db.plugins = [...(DBState.db.plugins ?? []), record as never]
        const folderId = typeof got.json?.folderId === 'string' ? got.json.folderId : ''
        if (folderId && folderState('plugins').folders.some((item) => item.id === folderId)) moveToFolder('plugins', [name], folderId)
        try {
            await requestImmediateSave({ flushServer: true, rejectOnFailure: true })
        } catch (error) {
            return { ok: false, name, message: `"${shown}"을(를) 앱에 넣었지만 서버에 저장된 것을 확인하지 못했습니다. 보관함의 것은 남겨 두었습니다: ${error instanceof Error ? error.message : String(error)}` }
        }
        await loadPlugins()
        const dropped = await ask('/api/bangju/addons/drop', { kind: 'plugins', key })
        const state = record.enabled === true ? '켜진 채로' : '꺼진 채로'
        if (dropped.status !== 200) return { ok: true, name, message: `"${shown}"을(를) ${state} 불러왔습니다. 보관함의 것은 지우지 못해 남아 있습니다(${why(dropped)}).` }
        return { ok: true, name, message: `"${shown}"을(를) ${state} 불러왔습니다. 설정값도 그대로입니다.` }
    } catch (error) {
        return { ok: false, name, message: `불러오지 못했습니다: ${error instanceof Error ? error.message : String(error)}` }
    }
}

/** Throws a kept plugin away for good. */
export async function purgeKeptPlugin(key: string): Promise<boolean> {
    try { return (await ask('/api/bangju/addons/drop', { kind: 'plugins', key })).status === 200 } catch { return false }
}
