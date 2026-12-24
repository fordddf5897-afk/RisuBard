// 방주(g51): "상태창 찾기"를 돌리는 쪽. 누를 때만 돈다. 읽기만 하고, 찾은 것은 이 앱을 다시 열기 전까지만 들고 있는다(어디에도 적지 않는다).
//   모듈과 플러그인은 앱이 가진 것과 보관함에 맡긴 것을, 봇은 쓰는 것과 보관함의 것을 서버가 읽어 준 재료로 본다. 가려내는 규칙은 statusHunt.ts.
import { DBState } from 'src/ts/stores.svelte'
import { forageStorage } from 'src/ts/globalApi.svelte'
import { listKeptModules, listKeptPlugins } from './addonArchive'
import { isKeptShell } from './addons'
import { howLine, judge, judgePlugin, moduleMaterial, NOTHING, withModules, type HuntFinding, type HuntLevel, type HuntMaterial } from './statusHunt'

export type HuntPlace = 'work' | 'archived' | 'module' | 'plugin'
export interface HuntRow extends HuntFinding {
    place: HuntPlace
    id: string
    name: string
    /** "보관함", "켜짐": where that module or plugin is now. */
    note: string
}
export const easyHunt = $state<{ running: boolean; words: string; rows: HuntRow[] | null; unread: number; failed: string; stopped: boolean; place: HuntPlace; level: HuntLevel }>({
    running: false, words: '', rows: null, unread: 0, failed: '', stopped: false,
    /** What of it is looked at: kept, so that it is the same after a work was opened from it. */
    place: 'work', level: 'sure',
})

const AT_ONCE = 20
const SLICE_MS = 12
let stopAsked = false
export function stopHunt(): void { stopAsked = true }

class Refused extends Error {}
async function ask<T>(path: string, body?: unknown): Promise<T> {
    const auth = await forageStorage.createAuth()
    const answer = await fetch(path, body === undefined ? { headers: { 'risu-auth': auth }, cache: 'no-store' }
        : { method: 'POST', headers: { 'risu-auth': auth, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!answer.ok) throw new Refused(`서버가 ${answer.status}번으로 답했습니다`)
    return await answer.json() as T
}

let sliceStart = 0
/** Lets the screen go on between two of them. */
async function breathe(): Promise<void> {
    if (performance.now() - sliceStart < SLICE_MS) return
    await new Promise<void>((done) => { setTimeout(done) })
    sliceStart = performance.now()
}
const nameOf = (name: unknown): string => (typeof name === 'string' ? name.trim() : '') || '(이름 없음)'
/** One that cannot be read is no reason to stop. */
function judged(material: HuntMaterial): HuntFinding {
    try { return judge(material) } catch (error) { console.warn('[Bangju] status hunt', error); return { ...NOTHING } }
}

interface Bot extends HuntMaterial { id: string; chaId: string; group?: boolean; modules: string[] }
interface Listed { id: string; name: string }

async function huntModules(rows: HuntRow[], byId: Map<string, HuntFinding>): Promise<void> {
    const add = (record: Record<string, unknown>, note: string) => {
        const found = judged(moduleMaterial(record))
        const id = String(record.id ?? '')
        rows.push({ ...found, place: 'module', id, name: nameOf(record.name), note })
        return { id, found }
    }
    for (const module of DBState.db.modules ?? []) {
        if (stopAsked) return
        if (!module || isKeptShell(module)) continue
        const { id, found } = add($state.snapshot(module) as unknown as Record<string, unknown>, (DBState.db.enabledModules ?? []).includes(module.id) ? '전체에 켜짐' : '')
        if (id) byId.set(id, found)
        if (module.namespace) byId.set(module.namespace, found)
        await breathe()
    }
    for (const kept of (await listKeptModules())?.items ?? []) {
        if (stopAsked) return
        try { add((await ask<{ record: Record<string, unknown> }>(`/api/bangju/addons/record?kind=modules&key=${kept.key}`)).record, '보관함') }
        catch { easyHunt.unread++ }
    }
}
async function huntPlugins(rows: HuntRow[]): Promise<void> {
    const add = (record: Record<string, unknown>, note: string) => {
        const found = judgePlugin(String(record.script ?? ''), record.version)
        rows.push({ ...found, place: 'plugin', id: String(record.name ?? ''), name: nameOf(record.displayName || record.name), note })
    }
    for (const plugin of DBState.db.plugins ?? []) {
        if (stopAsked) return
        if (plugin) add(plugin as unknown as Record<string, unknown>, plugin.enabled === false ? '꺼짐' : '켜짐')
        await breathe()
    }
    for (const kept of (await listKeptPlugins())?.items ?? []) {
        if (stopAsked) return
        try { add((await ask<{ record: Record<string, unknown> }>(`/api/bangju/addons/record?kind=plugins&key=${kept.key}`)).record, '보관함') }
        catch { easyHunt.unread++ }
    }
}
async function huntBots(rows: HuntRow[], place: 'work' | 'archived', listed: readonly Listed[], modules: ReadonlyMap<string, HuntFinding>): Promise<void> {
    const works = new Map((DBState.db.characters ?? []).filter((one) => one?.chaId).map((one) => [one.chaId, one]))
    for (let at = 0; at < listed.length && !stopAsked; at += AT_ONCE) {
        easyHunt.words = `${place === 'work' ? '쓰는 작품' : '보관함의 봇'} ${at} / ${listed.length}개 보는 중…`
        const some = listed.slice(at, at + AT_ONCE)
        const names = new Map(some.map((one) => [one.id, one.name]))
        const { bots, unread } = await ask<{ bots: Bot[]; unread: string[] }>('/api/bangju/status-find', { place: place === 'work' ? 'active' : 'archived', ids: some.map((one) => one.id) })
        easyHunt.unread += unread.length
        for (const bot of bots) {
            if (bot.group) continue
            const own = place === 'work' ? works.get(bot.chaId) : undefined
            // (a work that was thrown away just now, or lies in the trash)
            if (place === 'work' && (!own || own.trashTime)) continue
            rows.push({ ...withModules(judged(bot), bot.modules, modules), place, id: bot.chaId || bot.id, name: nameOf(own?.name ?? names.get(bot.id)), note: '' })
            await breathe()
        }
    }
}

/** Looks through everything once. What was found before stays on the screen until this is done. */
export async function runHunt(): Promise<void> {
    if (easyHunt.running) return
    Object.assign(easyHunt, { running: true, words: '모듈과 플러그인 보는 중…', failed: '', stopped: false, unread: 0 })
    stopAsked = false
    sliceStart = performance.now()
    const rows: HuntRow[] = []
    try {
        const modules = new Map<string, HuntFinding>()
        await huntModules(rows, modules)
        if (!stopAsked) await huntPlugins(rows)
        if (!stopAsked) {
            easyHunt.words = '봇의 목록을 받는 중…'
            const listed = await ask<{ active: Listed[]; archived: Listed[] }>('/api/bangju/status-find')
            await huntBots(rows, 'work', listed.active, modules)
            await huntBots(rows, 'archived', listed.archived, modules)
        }
        if (stopAsked) easyHunt.stopped = true
        else easyHunt.rows = sortRows(rows)
    } catch (error) {
        easyHunt.failed = error instanceof Refused ? error.message : '서버에 닿지 못했습니다'
    } finally {
        easyHunt.running = false
        easyHunt.words = ''
    }
}

/** What can be looked at right now comes first, then those with more labels. */
export function sortRows(rows: readonly HuntRow[]): HuntRow[] {
    return [...rows].sort((a, b) => Number(b.seen) - Number(a.seen) || b.labels.length - a.labels.length || a.name.localeCompare(b.name, 'ko'))
}
export const HUNT_PLACES: readonly { value: HuntPlace; label: string }[] = [{ value: 'work', label: '쓰는 작품' }, { value: 'archived', label: '보관함의 봇' }, { value: 'module', label: '모듈' }, { value: 'plugin', label: '플러그인' }]
export const HUNT_LEVELS: readonly { value: HuntLevel; label: string }[] = [{ value: 'sure', label: '있음' }, { value: 'maybe', label: '있을 수도 있음' }, { value: 'none', label: '없음' }]

/** What "결과 복사" puts on the clipboard: names, labels and how it is made. Never what a chat says. */
export function huntText(rows: readonly HuntRow[]): string {
    const lines = ['방주 · 상태창 찾기']
    for (const place of HUNT_PLACES) {
        const own = rows.filter((row) => row.place === place.value)
        lines.push('', `[${place.label}] ${HUNT_LEVELS.map((level) => `${level.label} ${own.filter((row) => row.level === level.value).length}개`).join(' · ')}`)
        for (const level of HUNT_LEVELS.slice(0, 2)) for (const row of own.filter((item) => item.level === level.value)) lines.push(`- (${level.label}) ${row.name}${row.note ? ` [${row.note}]` : ''}: ${howLine(row)}${row.labels.length ? ` — ${row.labels.join(', ')}` : ''}`)
    }
    return lines.join('\n')
}
