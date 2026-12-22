// 방주: 앱을 여는 데 걸린 시간과 받은 양을 이 기기(브라우저)에 적어 둔다. 이 파일은 계산만 한다.
// - 적는 것은 숫자뿐이다: 언제, 걸린 시간, 받은 양, 받는 데 걸린 시간, 탭이 뒤에 있던 시간. 작품·대화의 이름이나 내용은 들어가지 않는다.
// - 이 브라우저의 저장소(localStorage)에 최근 30번까지 남긴다. g40부터는 같은 숫자를 NAS에도 14일 동안 모아 다른 기기에서 볼 수 있다
//   (startupShare.ts, startupSend.ts).
// - 저장소를 읽고 쓰는 일은 부르는 쪽(startupWatch.ts, EasyStartupLog.svelte)이 한다.
import { formatBytes, formatSeconds } from './startupFormat'

export const STARTUP_LOG_KEY = 'bangju.startup.log'
export const STARTUP_LOG_MAX = 30
/** 탭이 뒤에 있던 시간이 이보다 짧으면 말하지 않는다(시작 화면의 줄과 같은 기준). */
const ASLEEP_TOLD_MS = 5000

/** One start of the app, as kept on this device. */
export interface StartupRun {
    /** When the app was ready (ms since 1970). */
    at: number
    /** From the page starting to load until the app was ready, without the time the tab was held back. */
    totalMs: number
    /** Bytes of save data received; 0 when it was not seen (nothing is guessed). */
    bytes: number
    /** How long the receiving took; 0 when not known. */
    receiveMs: number
    /** How long the tab was behind another one or the device slept. */
    asleepMs: number
}

const whole = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0)

/** Keeps only well-formed runs (anything else in the storage is dropped, never guessed at), newest first. */
export function cleanRuns(raw: unknown, max = STARTUP_LOG_MAX): StartupRun[] {
    if (!Array.isArray(raw)) return []
    const runs: StartupRun[] = []
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue
        const one = item as Record<string, unknown>
        const at = whole(one.at)
        const totalMs = whole(one.totalMs)
        if (!at || !totalMs) continue
        runs.push({ at, totalMs, bytes: whole(one.bytes), receiveMs: whole(one.receiveMs), asleepMs: whole(one.asleepMs) })
    }
    runs.sort((a, b) => b.at - a.at)
    return runs.slice(0, Math.max(0, max))
}

/** Reads what the storage holds. A broken or missing value is an empty list. */
export function parseRuns(text: string | null | undefined): StartupRun[] {
    if (!text) return []
    try { return cleanRuns(JSON.parse(text)) } catch { return [] }
}

/** The list with one more run, newest first, cut to the newest `max`. A run without a time is not added. */
export function addRun(runs: readonly StartupRun[], run: StartupRun, max = STARTUP_LOG_MAX): StartupRun[] {
    return cleanRuns([run, ...runs], max)
}

/** "12월 18일 21:05" — the day and the minute, in this device's own time. */
export function runWhen(at: number): string {
    const date = new Date(at)
    const two = (value: number) => String(value).padStart(2, '0')
    return `${date.getMonth() + 1}월 ${date.getDate()}일 ${two(date.getHours())}:${two(date.getMinutes())}`
}

/** What one line of the list says. */
export interface RunLine {
    when: string
    /** "12초" */
    took: string
    /** "58.9MB를 7.1초에 받음", or that it was not seen. */
    got: string
    /** Said only when the tab was away for a while: that time is not in `took`. */
    note: string
}

export function runLine(run: StartupRun): RunLine {
    return {
        when: runWhen(run.at),
        took: formatSeconds(run.totalMs),
        got: run.bytes > 0
            ? `저장 자료 ${formatBytes(run.bytes)}${run.receiveMs > 0 ? `를 ${formatSeconds(run.receiveMs)}에 받음` : ' 받음'}`
            : '저장 자료를 받은 양은 재지 못함',
        note: run.asleepMs >= ASLEEP_TOLD_MS ? `탭이 뒤에 있던 ${formatSeconds(run.asleepMs)}는 뺌` : '',
    }
}

const middle = (values: readonly number[]): number => {
    const sorted = [...values].sort((a, b) => a - b)
    const half = Math.floor(sorted.length / 2)
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

/** One line over the list: how many, the usual time, the longest, and how much the newest received. Empty with no runs. */
export function runsSummary(runs: readonly StartupRun[]): string {
    if (!runs.length) return ''
    const times = runs.map((run) => run.totalMs)
    const parts = [`최근 ${runs.length}번`, `보통 ${formatSeconds(middle(times))}`]
    if (runs.length > 1) parts.push(`가장 길었을 때 ${formatSeconds(Math.max(...times))}`)
    const measured = runs.find((run) => run.bytes > 0)
    if (measured) parts.push(`가장 최근에 받은 양 ${formatBytes(measured.bytes)}`)
    return parts.join(' · ')
}
