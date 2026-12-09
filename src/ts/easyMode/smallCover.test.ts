import { describe, expect, it } from 'vitest'
import { PREVIEW_SIDE, previewUrl, showOriginalOnError, smallCoverUrl } from './smallCover'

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

describe('the small picture of an asset preview', () => {
    it('asks for the small version of a stored picture, in the preview size', () => {
        expect(PREVIEW_SIDE).toBe(256)
        expect(previewUrl(`/api/asset/${hex('assets/forest.png')}`)).toBe(`/api/bangju/cover/${hex('assets/forest.png')}?side=256`)
    })

    it('leaves the address alone when there is no small version to ask for (not a stored picture, a video, nothing yet)', () => {
        expect(previewUrl(`/api/asset/${hex('assets/clip.mp4')}`)).toBe(`/api/asset/${hex('assets/clip.mp4')}`)
        expect(previewUrl('blob:http://nas/1234')).toBe('blob:http://nas/1234')
        expect(previewUrl('')).toBe('')
    })

    it('when the small version cannot be had, the picture shows its original instead — once for that original', () => {
        const img = { src: 'small', dataset: {} as Record<string, string> }
        const onError = showOriginalOnError('/api/asset/aa')
        onError({ currentTarget: img } as unknown as Event)
        expect(img.src).toBe('/api/asset/aa')
        // the original itself is broken: no second try, no loop
        img.src = 'still-broken'
        onError({ currentTarget: img } as unknown as Event)
        expect(img.src).toBe('still-broken')
        // the same element shown for another picture gets its own try
        showOriginalOnError('/api/asset/bb')({ currentTarget: img } as unknown as Event)
        expect(img.src).toBe('/api/asset/bb')
        // nothing to fall back to: nothing happens
        showOriginalOnError('')({ currentTarget: img } as unknown as Event)
        expect(img.src).toBe('/api/asset/bb')
    })
})
