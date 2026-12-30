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
const WAITED_TOLD_MS = 1000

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
    /** (g43) How long a question (the password …) stood on the screen waiting for an answer: not in `totalMs`. */
    waitedMs?: number
    /** (g43) When the page began to load: the same start told twice (first "still opening", then "ready") is one line. */
    began?: number
    /** (g43) The app was not ready yet when this was written: closed before that, or still opening. `at` is when it was last seen. */
    unfinished?: true
}

/** (g43) The start that is going on, kept beside the record until it is ready. What is still there at the next start was never finished. */
export const STARTUP_OPEN_KEY = 'bangju.startup.open'
/** A page that was left within this time is not worth a line. */
export const UNFINISHED_MIN_MS = 4000

const whole = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0)

/** The three parts that came with g43, only where they say something. */
export function startExtras(one: Record<string, unknown>): Pick<StartupRun, 'waitedMs' | 'began' | 'unfinished'> {
    return {
        ...(whole(one.waitedMs) ? { waitedMs: whole(one.waitedMs) } : {}),
        ...(whole(one.began) ? { began: whole(one.began) } : {}),
        ...(one.unfinished === true ? { unfinished: true as const } : {}),
    }
}

/**
 * What the last start left behind: a line for the record when it never got ready. One seen a moment ago may be another tab that is
 * opening right now — unless this page was reloaded: then it is this tab's own.
 */
export function leftOpen(text: string | null | undefined, now: number, reloaded = false): StartupRun | null {
    if (!text) return null
    try {
        const run = cleanRuns([JSON.parse(text)])[0]
        return run && run.totalMs >= UNFINISHED_MIN_MS && (reloaded || now - run.at > 5000) ? { ...run, unfinished: true } : null
    } catch { return null }
}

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
        runs.push({ at, totalMs, bytes: whole(one.bytes), receiveMs: whole(one.receiveMs), asleepMs: whole(one.asleepMs), ...startExtras(one) })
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
    const notes = [
        run.waitedMs && run.waitedMs >= WAITED_TOLD_MS ? `비밀번호 같은 물음에 답하기까지 ${formatSeconds(run.waitedMs)}는 뺌` : '',
        run.asleepMs >= ASLEEP_TOLD_MS ? `탭이 뒤에 있던 ${formatSeconds(run.asleepMs)}는 뺌` : '',
    ]
    if (run.unfinished) {
        return {
            when: runWhen(run.at),
            took: '못 엶',
            got: `${formatSeconds(run.totalMs)}까지 기다렸고 저장 자료는 ${run.bytes > 0 ? `${formatBytes(run.bytes)}까지 받음` : '받기 전'}`,
            note: ['앱이 다 켜지기 전에 닫혔거나 아직 켜지는 중', ...notes].filter(Boolean).join(' · '),
        }
    }
    return {
        when: runWhen(run.at),
        took: formatSeconds(run.totalMs),
        got: run.bytes > 0
            ? `저장 자료 ${formatBytes(run.bytes)}${run.receiveMs > 0 ? `를 ${formatSeconds(run.receiveMs)}에 받음` : ' 받음'}`
            : '저장 자료를 받은 양은 확인하지 못함',
        note: notes.filter(Boolean).join(' · '),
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
    const times = runs.filter((run) => !run.unfinished).map((run) => run.totalMs)
    const parts = [`최근 ${runs.length}번`]
    if (times.length) parts.push(`보통 ${formatSeconds(middle(times))}`)
    if (times.length < runs.length) parts.push(`끝까지 못 연 것 ${runs.length - times.length}번`)
    if (times.length > 1) parts.push(`가장 길었을 때 ${formatSeconds(Math.max(...times))}`)
    const measured = runs.find((run) => run.bytes > 0 && !run.unfinished)
    if (measured) parts.push(`가장 최근에 받은 양 ${formatBytes(measured.bytes)}`)
    return parts.join(' · ')
}
