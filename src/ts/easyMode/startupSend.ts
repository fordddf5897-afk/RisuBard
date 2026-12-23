// 방주(g40): 이 기기의 "앱을 여는 데 걸린 시간" 기록을 NAS에 보내고, 모인 기록을 읽어 온다.
//   · (g43) 여는 데 오래 걸리면 켜지는 도중에도 "아직 여는 중"이라고 한 번 보낸다. 다 켜지면 그 줄이 진짜 기록으로 바뀐다.
//     그래서 휴대폰에서 끝까지 못 열어도 PC에서 보인다.
//   · 앱이 다 켜지고 조금 뒤에 한 번 보낸다(여는 일을 늦추지 않게). 아직 안 보낸 줄을 모두 보내므로, 못 보낸 것은 다음에 열 때 간다.
//   · 무엇이 잘못되어도 조용히 지나간다: 이 기록 때문에 앱이 멈추거나 알림이 뜨는 일은 없어야 한다.
//   · 무엇을 보내는지는 startupShare.ts와 server/node/bangju/startup-routes.cjs에 있다.
import { forageStorage } from 'src/ts/globalApi.svelte'
import { isNodeServer } from 'src/ts/platform'
import { STARTUP_LOG_KEY, parseRuns, type StartupRun } from './startupLog'
import { STARTUP_SENT_KEY, cleanShared, deviceOf, routeOf, unsentRuns, type SharedRun } from './startupShare'

async function ask(path: string, body?: unknown): Promise<Record<string, unknown> | null> {
    const auth = await forageStorage.createAuth()
    const response = await fetch(path, body === undefined
        ? { headers: { 'risu-auth': auth }, cache: 'no-store' }
        : { method: 'POST', keepalive: true, headers: { 'risu-auth': auth, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!response.ok) return null
    return await response.json() as Record<string, unknown>
}

const here = () => ({ device: deviceOf(navigator.userAgent, navigator.maxTouchPoints), route: routeOf(location.hostname) })

/** Tells of the start that is still going on (and is not in this device's record yet). Never throws. */
export async function sendOpening(run: StartupRun): Promise<void> {
    try {
        if (isNodeServer) await ask('/api/bangju/startup/add', { ...here(), runs: [run] })
    } catch { /* told the next time, from the record */ }
}

let sending: Promise<void> | null = null
/** Sends what has not been sent yet. Never throws; two calls at once are one. */
export function sendStartupRuns(): Promise<void> {
    sending ??= (async () => {
        try {
            if (!isNodeServer) return
            const now = Date.now()
            const sentAt = Number(localStorage.getItem(STARTUP_SENT_KEY)) || 0
            const runs = unsentRuns(parseRuns(localStorage.getItem(STARTUP_LOG_KEY)), sentAt > now ? 0 : sentAt, now)
            if (!runs.length) return
            const answer = await ask('/api/bangju/startup/add', { ...here(), runs })
            if (typeof answer?.added === 'number') localStorage.setItem(STARTUP_SENT_KEY, String(Math.max(...runs.map((run) => run.at))))
        } catch { /* sent the next time the app opens */ }
    })().finally(() => { sending = null })
    return sending
}

/** What is gathered on the server; null when it could not be read. */
export async function readSharedRuns(): Promise<{ days: number; runs: SharedRun[] } | null> {
    try {
        const answer = await ask('/api/bangju/startup')
        return answer && Array.isArray(answer.runs) ? { days: Number(answer.days) || 0, runs: cleanShared(answer.runs) } : null
    } catch { return null }
}

export async function clearSharedRuns(): Promise<boolean> {
    try { return typeof (await ask('/api/bangju/startup/clear', {}))?.cleared === 'number' } catch { return false }
}
