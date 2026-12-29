import { describe, expect, it } from 'vitest'
import { STARTUP_LOG_MAX, addRun, cleanRuns, leftOpen, parseRuns, runLine, runWhen, runsSummary, type StartupRun } from './startupLog'

const run = (at: number, totalMs: number, more: Partial<StartupRun> = {}): StartupRun => ({ at, totalMs, bytes: 0, receiveMs: 0, asleepMs: 0, ...more })
const DAY = new Date(2026, 11, 18, 21, 5, 30).getTime()

describe('startup log: what is kept', () => {
    it('keeps only well-formed runs, newest first, and never invents numbers', () => {
        const kept = cleanRuns([
            { at: DAY - 1000, totalMs: 9000, bytes: 5_000_000, receiveMs: 3000, asleepMs: 0 },
            { at: DAY, totalMs: 12_345.6, bytes: 'many', receiveMs: -5, asleepMs: null },
            { at: 0, totalMs: 5000 },
            { at: DAY, totalMs: 0 },
            'text', null, 7, { totalMs: 3000 },
        ])
        expect(kept).toEqual([
            { at: DAY, totalMs: 12_346, bytes: 0, receiveMs: 0, asleepMs: 0 },
            { at: DAY - 1000, totalMs: 9000, bytes: 5_000_000, receiveMs: 3000, asleepMs: 0 },
        ])
    })
    it('reads nothing from a missing or broken value', () => {
        expect(parseRuns(null)).toEqual([])
        expect(parseRuns('')).toEqual([])
        expect(parseRuns('{not json')).toEqual([])
        expect(parseRuns('{"at":1}')).toEqual([])
        expect(parseRuns(JSON.stringify([run(DAY, 8000)]))).toEqual([run(DAY, 8000)])
    })
    it('adds a run at the front and keeps the newest thirty', () => {
        let runs: StartupRun[] = []
        for (let index = 0; index < STARTUP_LOG_MAX + 5; index++) runs = addRun(runs, run(DAY + index * 60_000, 5000 + index))
        expect(runs).toHaveLength(STARTUP_LOG_MAX)
        expect(runs[0].totalMs).toBe(5000 + STARTUP_LOG_MAX + 4)
        expect(runs[runs.length - 1].totalMs).toBe(5005)
        expect(addRun(runs, run(0, 5000))).toEqual(runs)
    })
    it('holds numbers only: a name or a text put into the storage does not come back', () => {
        const kept = cleanRuns([{ at: DAY, totalMs: 4000, name: 'Bot 0001', note: 'hello', bytes: 10 }])
        expect(Object.keys(kept[0]).sort()).toEqual(['asleepMs', 'at', 'bytes', 'receiveMs', 'totalMs'])
    })
})

describe('startup log: what is shown', () => {
    it('says the day and the minute in this device\'s time', () => {
        expect(runWhen(DAY)).toBe('12월 18일 21:05')
        expect(runWhen(new Date(2027, 0, 3, 7, 9).getTime())).toBe('1월 3일 07:09')
    })
    it('says how long it took and how much came', () => {
        expect(runLine(run(DAY, 12_300, { bytes: 61_800_000, receiveMs: 7100 }))).toEqual({ when: '12월 18일 21:05', took: '12초', got: '저장 자료 58.9MB를 7.1초에 받음', note: '' })
        expect(runLine(run(DAY, 4200, { bytes: 300_000 })).got).toBe('저장 자료 293KB 받음')
    })
    it('does not guess the amount when it was not seen', () => {
        expect(runLine(run(DAY, 4200)).got).toBe('저장 자료를 받은 양은 확인하지 못함')
    })
    it('tells apart the time the tab was away, only when it was long enough to matter', () => {
        expect(runLine(run(DAY, 9000, { asleepMs: 4000 })).note).toBe('')
        expect(runLine(run(DAY, 9000, { asleepMs: 192_000 })).note).toBe('탭이 뒤에 있던 3분 12초는 뺌')
    })
    it('sums the list up in one line: how many, the usual time, the longest, the newest amount', () => {
        expect(runsSummary([])).toBe('')
        expect(runsSummary([run(DAY, 8000)])).toBe('최근 1번 · 보통 8.0초')
        expect(runsSummary([run(DAY, 40_000), run(DAY - 1, 8000, { bytes: 61_800_000 }), run(DAY - 2, 12_000, { bytes: 1 })]))
            .toBe('최근 3번 · 보통 12초 · 가장 길었을 때 40초 · 가장 최근에 받은 양 58.9MB')
        expect(runsSummary([run(DAY, 8000), run(DAY - 1, 10_000)])).toBe('최근 2번 · 보통 9.0초 · 가장 길었을 때 10초')
    })
})

describe('a start that never got ready (g43)', () => {
    const now = 1_790_000_000_000
    const open = (more: Record<string, unknown> = {}) => JSON.stringify({ at: now - 60_000, totalMs: 41_000, bytes: 24_117_248, receiveMs: 38_000, asleepMs: 0, began: now - 101_000, unfinished: true, ...more })

    it('is found by the next start, unless it was left at once or may be another tab opening right now', () => {
        expect(leftOpen(open(), now)).toMatchObject({ totalMs: 41_000, unfinished: true, began: now - 101_000 })
        expect(leftOpen(open({ totalMs: 3000 }), now)).toBeNull()
        expect(leftOpen(open({ at: now - 900 }), now)).toBeNull()
        expect(leftOpen(open({ at: now - 900 }), now, true)).not.toBeNull()
        for (const text of [null, '', 'x', '{}', '[]']) expect(leftOpen(text, now)).toBeNull()
    })

    it('says so, how long it was waited for, and how much had come', () => {
        const line = runLine(leftOpen(open(), now)!)
        expect(line.took).toBe('못 엶')
        expect(line.got).toBe('41초까지 기다렸고 저장 자료는 23.0MB까지 받음')
        expect(runLine(leftOpen(open({ bytes: 0 }), now)!).got).toBe('41초까지 기다렸고 저장 자료는 받기 전')
    })

    it('is counted apart: the usual time is of the starts that were finished', () => {
        const done = { at: now, totalMs: 12_000, bytes: 1024 * 1024, receiveMs: 1000, asleepMs: 0 }
        expect(runsSummary([done, leftOpen(open(), now)!])).toBe('최근 2번 · 보통 12초 · 끝까지 못 연 것 1번 · 가장 최근에 받은 양 1.0MB')
        expect(runsSummary([leftOpen(open(), now)!])).toBe('최근 1번 · 끝까지 못 연 것 1번')
    })

    it('tells the time the password waited apart from the time it took', () => {
        const run = { at: now, totalMs: 6500, bytes: 0, receiveMs: 0, asleepMs: 0, waitedMs: 1_445_000 }
        expect(runLine(run).note).toBe('비밀번호 같은 물음에 답하기까지 24분 5초는 뺌')
        expect(runLine({ ...run, waitedMs: 300 }).note).toBe('')
    })
})
