import { describe, expect, test } from 'vitest'
import { cleanShared, deviceOf, routeOf, sharedGroups, sharedLine, speedOf, speedText, unsentRuns, type SharedRun } from './startupShare'

const DAY = 24 * 60 * 60 * 1000
const NOW = 1_790_000_000_000
const run = (at: number, more = {}) => ({ at, totalMs: 12_000, bytes: 60 * 1024 * 1024, receiveMs: 6000, asleepMs: 0, ...more })

describe('which way the app was opened', () => {
    test('Tailscale: its own addresses and names, and only those', () => {
        for (const host of ['100.64.0.1', '100.101.102.103', '100.127.255.254', 'nas.tail1234.ts.net', 'NAS.Tail1234.TS.net.', '[fd7a:115c:a1e0::1]']) expect(routeOf(host), host).toBe('tailscale')
        // 100.x outside of 64–127 is an ordinary address on the internet, not Tailscale
        for (const host of ['100.63.0.1', '100.128.0.1', 'ts.net.example.com', '99.64.0.1']) expect(routeOf(host), host).toBe('outside')
    })
    test('inside the house, the server itself, elsewhere', () => {
        for (const host of ['192.168.0.7', '10.0.0.2', '172.16.0.1', '172.31.9.9', '169.254.1.1', 'nas.local', 'nas.lan', '[fd12:3456::1]', '[fe80::1]']) expect(routeOf(host), host).toBe('home')
        for (const host of ['localhost', '127.0.0.1', '[::1]']) expect(routeOf(host), host).toBe('this')
        for (const host of ['172.32.0.1', '8.8.8.8', 'my.example.com', 'abc.trycloudflare.com', '[2001:db8::1]']) expect(routeOf(host), host).toBe('outside')
    })
    test('a bare name can lead either way: it is not claimed to be one of them', () => expect(routeOf('nas')).toBe('name'))
})

test('the kind of device', () => {
    expect(deviceOf('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36')).toBe('phone-android')
    expect(deviceOf('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36')).toBe('phone-android')
    expect(deviceOf('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36')).toBe('tablet')
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')).toBe('phone-ios')
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 5)).toBe('tablet')
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/146 Safari/537.36')).toBe('pc-mac')
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/146 Safari/537.36')).toBe('pc-windows')
    expect(deviceOf('')).toBe('pc')
})

test('only what has not been sent goes, and nothing older than the server keeps', () => {
    const runs = [run(NOW - 1000), run(NOW - DAY), run(NOW - 13 * DAY), run(NOW - 15 * DAY)]
    expect(unsentRuns(runs, 0, NOW).map((one) => one.at)).toEqual([NOW - 1000, NOW - DAY, NOW - 13 * DAY])
    expect(unsentRuns(runs, NOW - DAY, NOW).map((one) => one.at)).toEqual([NOW - 1000])
    expect(unsentRuns(runs, NOW - 1000, NOW)).toEqual([])
})

test('an answer is read strictly: unknown devices, ways or broken numbers are left out, never guessed at', () => {
    const good = { ...run(NOW), device: 'phone-android', route: 'tailscale' }
    expect(cleanShared([{ ...good, extra: 'x' }, { ...good, device: 'toaster' }, { ...good, route: 'constructor' }, { ...good, at: 'now' }, null, 7])).toEqual([good])
    expect(cleanShared('nothing')).toEqual([])
})

test('groups by device and way in, the one used last first, with the usual time and speed', () => {
    const phone = (at: number, more = {}): SharedRun => ({ ...run(at, more), device: 'phone-android', route: 'tailscale' })
    const pc: SharedRun = { ...run(NOW - 5000, { totalMs: 4000, bytes: 0, receiveMs: 0 }), device: 'pc-windows', route: 'home' }
    const groups = sharedGroups([phone(NOW, { totalMs: 30_000 }), pc, phone(NOW - 9000, { totalMs: 10_000 }), phone(NOW - 10_000, { totalMs: 12_000, receiveMs: 12_000 })])
    expect(groups.map((group) => [group.name, group.count, group.line])).toEqual([
        ['휴대폰 (안드로이드) · 테일스케일', 3, '보통 12초 · 가장 길었을 때 30초 · 받는 속도 보통 1초에 10MB'],
        ['PC (윈도우) · 집 안 주소', 1, '보통 4.0초'],
    ])
})

test('the speed is told only when it was measured', () => {
    expect(speedText(speedOf(run(NOW)))).toBe('1초에 10MB')
    expect(speedText(1.5 * 1024 * 1024)).toBe('1초에 1.5MB')
    expect(speedText(50 * 1024)).toBe('1초에 50KB')
    expect(speedText(speedOf(run(NOW, { receiveMs: 0 })))).toBe('')
})

test('a line says where it came from', () => {
    const line = sharedLine({ ...run(NOW), device: 'phone-android', route: 'tailscale' })
    expect(line.from).toBe('휴대폰 (안드로이드) · 테일스케일')
    expect(line.took).toBe('12초')
    expect(line.got).toBe('저장 자료 60.0MB를 6.0초에 받음')
})

test('a start that never got ready is kept as such, and counted apart from the usual time (g43)', () => {
    const stuck = { ...run(NOW, { totalMs: 41_000, bytes: 0, receiveMs: 0 }), began: NOW - 41_000, unfinished: true, device: 'phone-android', route: 'tailscale' }
    const done = { ...run(NOW - 9000, { totalMs: 10_000 }), waitedMs: 5000, device: 'phone-android', route: 'tailscale' }
    const kept = cleanShared([{ ...stuck, waitedMs: -4 }, { ...done, unfinished: 'yes' }])
    expect(kept).toEqual([stuck, done])
    expect(sharedGroups(kept).map((group) => group.line)).toEqual(['보통 10초 · 끝까지 못 연 것 1번 · 받는 속도 보통 1초에 10MB'])
    expect(sharedGroups([kept[0]]).map((group) => group.line)).toEqual(['끝까지 못 연 것 1번'])
    expect(sharedLine(kept[0]).took).toBe('못 엶')
})
