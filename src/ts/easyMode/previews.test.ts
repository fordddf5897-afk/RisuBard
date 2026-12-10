import { describe, expect, test } from 'vitest'
import { ASK_LIMIT, BLANK, badgeText, pollDelay, previewKey } from './previews'

const hex = (text: string) => [...new TextEncoder().encode(text)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

describe('small pictures of previews, asked for without making the server wait', () => {
    test('only a stored picture of a kind the server can shrink is asked for, by the name the server knows it by', () => {
        expect(previewKey(`/api/asset/${hex('assets/숲.png')}`)).toBe(hex('assets/숲.png'))
        expect(previewKey(`/api/asset/${hex('assets/a.WEBP')}`)).toBe(hex('assets/a.WEBP'))
        // not shrunk: sound, film, a picture inside the browser, a picture of another site, a name outside the pictures, nothing
        expect(previewKey(`/api/asset/${hex('assets/a.mp3')}`)).toBeNull()
        expect(previewKey(`/api/asset/${hex('assets/a.mp4')}`)).toBeNull()
        expect(previewKey('blob:http://x/1')).toBeNull()
        expect(previewKey('data:image/png;base64,AAAA')).toBeNull()
        expect(previewKey('https://example.com/a.png')).toBeNull()
        expect(previewKey(`/api/asset/${hex('database/a.png')}`)).toBeNull()
        expect(previewKey('')).toBeNull()
        expect(previewKey(undefined)).toBeNull()
    })

    test('asking again waits about as long as one picture takes, never too short or too long', () => {
        expect(pollDelay(0)).toBe(1000)
        expect(pollDelay(Number.NaN)).toBe(1000)
        expect(pollDelay(120)).toBe(700)
        expect(pollDelay(1800)).toBe(1800)
        expect(pollDelay(60000)).toBe(2500)
    })

    test('the notice says how many are left and how long one takes; nothing when none are left', () => {
        expect(badgeText(0, 2000, 'maker')).toBe('')
        expect(badgeText(-1, 2000, 'maker')).toBe('')
        expect(badgeText(37, 0, 'maker')).toBe('작은 그림을 만드는 중입니다 · 남은 것 37장')
        expect(badgeText(37, 1840, 'maker')).toBe('작은 그림을 만드는 중입니다 · 남은 것 37장 · 한 장에 약 1.8초')
        expect(badgeText(1, 300, 'maker')).toBe('작은 그림을 만드는 중입니다 · 남은 것 1장 · 한 장에 약 1초 미만')
        expect(badgeText(5, 2500, 'here')).toBe('작은 그림을 만드는 중입니다 · 남은 것 5장 · 한 장에 약 2.5초 · 서버가 직접 만드는 중이라 다른 일이 조금 느려질 수 있습니다')
    })

    test('what an <img> holds while it waits shows nothing and asks the server for nothing', () => {
        expect(BLANK.startsWith('data:image/gif;base64,')).toBe(true)
        expect(ASK_LIMIT).toBe(600)
    })
})
