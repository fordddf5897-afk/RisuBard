// 방주(g40): 앱을 여는 데 걸린 시간의 기록을 NAS(서버)에 모으기 — 계산만 하는 부분.
//   이 기기의 기록(startupLog.ts)에서 아직 보내지 않은 줄을 골라, 기기의 종류와 "어느 길로 열었나"를 붙인다.
//   주소 자체는 보내지 않는다: 브라우저의 주소가 어느 갈래인지(테일스케일·집 안 …)만 이 기기에서 가려 그 낱말만 보낸다.
//   보내는 일은 startupSend.ts, 받는 쪽은 server/node/bangju/startup-routes.cjs, 보여 주는 일은 EasyStartupLog.svelte가 한다.
import { formatSeconds } from './startupFormat'
import { runLine, startExtras, type RunLine, type StartupRun } from './startupLog'

/** The newest run that has been sent (its `at`), kept on this device beside the record itself. */
export const STARTUP_SENT_KEY = 'bangju.startup.sent'
export const SHARE_DAYS = 14
const DAY = 24 * 60 * 60 * 1000

export type StartupDevice = 'phone-android' | 'phone-ios' | 'phone' | 'tablet' | 'pc-windows' | 'pc-mac' | 'pc-linux' | 'pc'
/**
 * tailscale: a Tailscale address (100.64–100.127…, …ts.net). home: an address inside the house (192.168…, 10…, …).
 * name: a bare name such as "nas" — it can lead either way, so neither is claimed. this: the server itself. outside: anything else.
 */
export type StartupRoute = 'tailscale' | 'home' | 'name' | 'outside' | 'this'

export const DEVICE_NAMES: Record<StartupDevice, string> = {
    'phone-android': '휴대폰 (안드로이드)', 'phone-ios': '휴대폰 (아이폰)', phone: '휴대폰', tablet: '태블릿',
    'pc-windows': 'PC (윈도우)', 'pc-mac': 'PC (맥)', 'pc-linux': 'PC (리눅스)', pc: 'PC',
}
export const ROUTE_NAMES: Record<StartupRoute, string> = {
    tailscale: '테일스케일', home: '집 안 주소', name: '이름으로 연 주소', outside: '바깥 주소', this: '서버 자신',
}

/** Which way the app was opened, from the address in the browser. */
export function routeOf(hostname: string): StartupRoute {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
    if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host)) return 'this'
    if (host.endsWith('.ts.net')) return 'tailscale'
    const four = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host)
    if (four) {
        const [first, second] = [Number(four[1]), Number(four[2])]
        if (first === 100 && second >= 64 && second <= 127) return 'tailscale'
        if (first === 10 || (first === 192 && second === 168) || (first === 172 && second >= 16 && second <= 31) || (first === 169 && second === 254)) return 'home'
        return 'outside'
    }
    if (host.includes(':')) {
        if (host.startsWith('fd7a:115c:a1e0')) return 'tailscale'
        return /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host) ? 'home' : 'outside'
    }
    if (/\.(local|lan|home|internal)$/.test(host) || host.endsWith('.home.arpa')) return 'home'
    return host.includes('.') ? 'outside' : 'name'
}

/** What kind of device this is, from what the browser says of itself. Nothing that tells one phone from another. */
export function deviceOf(userAgent: string, touchPoints = 0): StartupDevice {
    if (/iPhone|iPod/i.test(userAgent)) return 'phone-ios'
    if (/iPad/i.test(userAgent)) return 'tablet'
    // (an iPad calls itself a Mac; a Mac has no touch screen)
    if (/Macintosh/i.test(userAgent)) return touchPoints > 1 ? 'tablet' : 'pc-mac'
    if (/Android/i.test(userAgent)) return /Mobile/i.test(userAgent) ? 'phone-android' : 'tablet'
    if (/Windows/i.test(userAgent)) return 'pc-windows'
    if (/Mobile/i.test(userAgent)) return 'phone'
    if (/Linux|X11|CrOS/i.test(userAgent)) return 'pc-linux'
    return 'pc'
}

/** The runs that still have to be sent: later than the last one sent, and not older than the server keeps. */
export function unsentRuns(runs: readonly StartupRun[], sentAt: number, now: number): StartupRun[] {
    return runs.filter((run) => run.at > sentAt && run.at > now - SHARE_DAYS * DAY && run.at <= now + DAY)
}

export interface SharedRun extends StartupRun {
    device: StartupDevice
    route: StartupRoute
}

/** What the server answered, only the well-formed lines, newest first. */
export function cleanShared(raw: unknown): SharedRun[] {
    if (!Array.isArray(raw)) return []
    const whole = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0)
    const runs: SharedRun[] = []
    for (const item of raw) {
        const one = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
        const device = one.device as StartupDevice
        const route = one.route as StartupRoute
        if (!whole(one.at) || !whole(one.totalMs) || !Object.hasOwn(DEVICE_NAMES, String(device)) || !Object.hasOwn(ROUTE_NAMES, String(route))) continue
        runs.push({ at: whole(one.at), totalMs: whole(one.totalMs), bytes: whole(one.bytes), receiveMs: whole(one.receiveMs), asleepMs: whole(one.asleepMs), ...startExtras(one), device, route })
    }
    return runs.sort((a, b) => b.at - a.at)
}

const middle = (values: readonly number[]): number => {
    const sorted = [...values].sort((a, b) => a - b)
    const half = Math.floor(sorted.length / 2)
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

/** Bytes per second while the save data came; 0 when that was not measured. */
export function speedOf(run: StartupRun): number {
    return run.bytes > 0 && run.receiveMs > 0 ? run.bytes / (run.receiveMs / 1000) : 0
}
export function speedText(bytesPerSecond: number): string {
    if (!(bytesPerSecond > 0)) return ''
    const mb = bytesPerSecond / (1024 * 1024)
    return mb >= 0.1 ? `1초에 ${mb < 10 ? mb.toFixed(1) : Math.round(mb)}MB` : `1초에 ${Math.max(1, Math.round(bytesPerSecond / 1024))}KB`
}

/** One kind of device over one way in, with its usual time and speed. */
export interface SharedGroup {
    key: string
    device: StartupDevice
    route: StartupRoute
    /** "휴대폰 (안드로이드) · 테일스케일" */
    name: string
    count: number
    /** "보통 12초 · 가장 길었을 때 31초 · 받는 속도 보통 1초에 8.3MB" */
    line: string
}
export const groupKey = (run: Pick<SharedRun, 'device' | 'route'>): string => `${run.device}/${run.route}`

/** The runs by device and way in, the one used last first. */
export function sharedGroups(runs: readonly SharedRun[]): SharedGroup[] {
    const groups = new Map<string, SharedRun[]>()
    for (const run of runs) groups.set(groupKey(run), [...(groups.get(groupKey(run)) ?? []), run])
    return [...groups.entries()].map(([key, own]) => {
        const times = own.filter((run) => !run.unfinished).map((run) => run.totalMs)
        const speeds = own.map(speedOf).filter((speed) => speed > 0)
        const parts = times.length ? [`보통 ${formatSeconds(middle(times))}`] : []
        if (times.length < own.length) parts.push(`끝까지 못 연 것 ${own.length - times.length}번`)
        if (times.length > 1) parts.push(`가장 길었을 때 ${formatSeconds(Math.max(...times))}`)
        if (speeds.length) parts.push(`받는 속도 보통 ${speedText(middle(speeds))}`)
        return { key, device: own[0].device, route: own[0].route, name: `${DEVICE_NAMES[own[0].device]} · ${ROUTE_NAMES[own[0].route]}`, count: own.length, line: parts.join(' · ') }
    })
}

/** A line of the list: the same as this device's own list, and where it came from. */
export function sharedLine(run: SharedRun): RunLine & { from: string } {
    return { ...runLine(run), from: `${DEVICE_NAMES[run.device]} · ${ROUTE_NAMES[run.route]}` }
}
