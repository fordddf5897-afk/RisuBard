import { describe, expect, it } from 'vitest'
import { asleepIn, elapsedLine, formatBytes, formatSeconds, isAsking, isDatabaseRead, progressLine, recentSpeed, type StartupProgress } from './startupWatch'

const MB = 1024 * 1024
const base: StartupProgress = { received: 0, lastTotal: 0, done: false, started: false, speed: 0, receiveMs: 0 }
const dbKey = [...new TextEncoder().encode('database/database.bin')].map((byte) => byte.toString(16).padStart(2, '0')).join('')

describe('the numbers shown while the app starts', () => {
    it('writes sizes and times the way a person reads them', () => {
        expect(formatBytes(0)).toBe('0KB')
        expect(formatBytes(300)).toBe('1KB')
        expect(formatBytes(740 * 1024)).toBe('740KB')
        expect(formatBytes(12.34 * MB)).toBe('12.3MB')
        expect(formatBytes(250 * MB)).toBe('250MB')
        expect(formatSeconds(4200)).toBe('4.2초')
        expect(formatSeconds(18400)).toBe('18초')
        expect(formatSeconds(125000)).toBe('2분 5초')
    })

    it('says nothing before the save data has begun to come', () => {
        expect(progressLine(base)).toBe('')
    })

    it('with the size of last time: how much of it, how fast, how long is left', () => {
        const line = progressLine({ ...base, started: true, received: 10 * MB, lastTotal: 40 * MB, speed: 2 * MB, receiveMs: 5000 })
        expect(line).toBe('저장 자료 받는 중 · 10.0MB / 약 40.0MB (25%) · 2.0MB/초 · 약 15초 남음')
    })

    it('never claims to be done before it is: the share stops at 99%', () => {
        const line = progressLine({ ...base, started: true, received: 40 * MB, lastTotal: 40 * MB, speed: 2 * MB })
        expect(line).toContain('(99%)')
    })

    it('without a size to go by (a first visit) it tells only what it knows', () => {
        expect(progressLine({ ...base, started: true, received: 3 * MB, speed: 1.5 * MB })).toBe('저장 자료 받는 중 · 3.0MB · 1.5MB/초')
        expect(progressLine({ ...base, started: true, received: 3 * MB })).toBe('저장 자료 받는 중 · 3.0MB')
    })

    it('when more has come than last time, it says so instead of guessing an end', () => {
        const line = progressLine({ ...base, started: true, received: 45 * MB, lastTotal: 40 * MB, speed: 2 * MB })
        expect(line).toBe('저장 자료 받는 중 · 45.0MB (지난번보다 늘었습니다) · 2.0MB/초')
    })

    it('once it has all come: how much, in how long, how fast on average', () => {
        expect(progressLine({ ...base, started: true, done: true, received: 40 * MB, lastTotal: 30 * MB, receiveMs: 20000 })).toBe('저장 자료 40.0MB를 20초에 받았습니다 (평균 2.0MB/초)')
    })

    it('the speed is that of the last few seconds, not of the whole', () => {
        const samples = [{ at: 0, bytes: 0 }, { at: 1000, bytes: 10 * MB }, { at: 5000, bytes: 11 * MB }, { at: 6000, bytes: 12 * MB }, { at: 7000, bytes: 13 * MB }]
        expect(Math.round(recentSpeed(samples) / MB)).toBe(1)
        expect(recentSpeed([{ at: 0, bytes: 0 }])).toBe(0)
        expect(recentSpeed([{ at: 0, bytes: 0 }, { at: 50, bytes: MB }])).toBe(0)
    })

    it('the other line: how long since the page was opened, and how long the program itself took to come', () => {
        expect(elapsedLine(23000, 4200)).toBe('들어온 지 23초 · 프로그램 받기 4.2초')
        expect(elapsedLine(5000, 4200)).toBe('들어온 지 5.0초 · 프로그램 받기 4.2초')
        // time the tab spent behind another tab (or the device asleep) is not counted as waiting: the 165 minutes a user saw
        expect(elapsedLine(165 * 60000 + 9000, 4200, 165 * 60000)).toBe('들어온 지 9.0초 · 프로그램 받기 4.2초 · 탭이 뒤에 있거나 기기가 쉰 시간(165분 0초)은 뺐습니다. 그동안은 브라우저가 일을 멈춥니다')
        // a short stretch is left out without a remark, and a broken number cannot make the time negative
        expect(elapsedLine(23000, 4200, 3000)).toBe('들어온 지 20초 · 프로그램 받기 4.2초')
        expect(elapsedLine(5000, 4200, 999999)).toBe('들어온 지 0.0초 · 프로그램 받기 4.2초 · 탭이 뒤에 있거나 기기가 쉰 시간(5.0초)은 뺐습니다. 그동안은 브라우저가 일을 멈춥니다')
        expect(elapsedLine(5000, 4200, -5)).toBe('들어온 지 5.0초 · 프로그램 받기 4.2초')
    })
})

describe('which request is the app reading its save data', () => {
    it('the read of database.bin, however the headers are given', () => {
        expect(isDatabaseRead('/api/read', { headers: { 'file-path': dbKey } })).toBe(true)
        expect(isDatabaseRead('http://nas.example/api/read', { headers: new Headers({ 'file-path': dbKey }) })).toBe(true)
        expect(isDatabaseRead(new URL('http://nas.example/api/read'), { headers: [['file-path', dbKey]] })).toBe(true)
    })

    it('not another file, another address, or a request without the header', () => {
        expect(isDatabaseRead('/api/read', { headers: { 'file-path': '00' } })).toBe(false)
        expect(isDatabaseRead('/api/read-many', { headers: { 'file-path': dbKey } })).toBe(false)
        expect(isDatabaseRead('/api/write', { headers: { 'file-path': dbKey } })).toBe(false)
        expect(isDatabaseRead('/api/read')).toBe(false)
        expect(isDatabaseRead(undefined)).toBe(false)
    })

    it('how much of the gap between two looks the tab was asleep: all of it while hidden, the excess of a long gap while shown, nothing otherwise', () => {
        expect(asleepIn(250, false)).toBe(0)
        expect(asleepIn(1900, false)).toBe(0)
        expect(asleepIn(60000, false)).toBe(59750)
        expect(asleepIn(1000, true)).toBe(1000)
        expect(asleepIn(-5, true)).toBe(0)
        expect(asleepIn(Number.NaN, false)).toBe(0)
    })
})

describe('is the app waiting for an answer (g43)', () => {
    const page = (html: string) => { const root = document.createElement('div'); root.innerHTML = html; return root }
    it('a question with something to type or press is; a notice that only tells how far it is, is not', () => {
        expect(isAsking(page('<div role="dialog"><input type="password"></div>'))).toBe(true)
        expect(isAsking(page('<div role="alertdialog"><button>확인</button></div>'))).toBe(true)
        expect(isAsking(page('<div role="dialog"><p>저장 자료 받는 중</p></div>'))).toBe(false)
        expect(isAsking(page('<button>다시 시도</button>'))).toBe(false)
    })
})
