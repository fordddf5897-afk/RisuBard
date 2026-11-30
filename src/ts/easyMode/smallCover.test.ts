import { describe, expect, it } from 'vitest'
import { smallCoverUrl } from './smallCover'

const hex = (text: string) => Array.from(new TextEncoder().encode(text), (byte) => byte.toString(16).padStart(2, '0')).join('')

describe('the small cover address', () => {
    it('swaps the server picture address for the small-cover one, keeping the name', () => {
        expect(smallCoverUrl(`/api/asset/${hex('assets/cover.png')}`)).toBe(`/api/bangju/cover/${hex('assets/cover.png')}`)
        expect(smallCoverUrl(`/api/asset/${hex('assets/표지 그림.WEBP')}`)).toBe(`/api/bangju/cover/${hex('assets/표지 그림.WEBP')}`)
    })

    it('leaves everything else to the original', () => {
        expect(smallCoverUrl(null)).toBe(null)
        expect(smallCoverUrl('')).toBe(null)
        expect(smallCoverUrl('/none.webp')).toBe(null)
        expect(smallCoverUrl('blob:http://nas/1234')).toBe(null)
        expect(smallCoverUrl('data:image/png;base64,AAAA')).toBe(null)
        expect(smallCoverUrl('https://example.com/api/asset/6162')).toBe(null)
        // not a picture the server can shrink, or not under assets/
        expect(smallCoverUrl(`/api/asset/${hex('assets/clip.mp4')}`)).toBe(null)
        expect(smallCoverUrl(`/api/asset/${hex('assets/noextension')}`)).toBe(null)
        expect(smallCoverUrl(`/api/asset/${hex('inlay/abc.png')}`)).toBe(null)
        expect(smallCoverUrl('/api/asset/xyz')).toBe(null)
        expect(smallCoverUrl('/api/asset/abc')).toBe(null)
    })
})
