import { describe, expect, test } from 'vitest'
import { EXPORT_KINDS, exportDoneLine, exportFileName, exportProgressLine, exportQuestion, exportRefusal, exportSize } from './cardExport'

describe('exporting a bot as a card from the easy work page', () => {
    test('a bot without a licence, or with one that allows sharing, can be exported', () => {
        expect(['', undefined, null, 'CC BY 4.0', 'CC BY-NC 4.0', 'CC0', 5].map(exportRefusal)).toEqual(['', '', '', '', '', '', ''])
    })
    test('the licences for which the app\'s own screen hides its export button are refused, and the reason names the licence', () => {
        for (const license of ['CC BY-NC-SA 4.0', 'CC BY-SA 4.0', 'CC BY-ND 4.0', 'CC BY-NC-ND 4.0']) {
            expect(exportRefusal(license)).toBe(`만든 사람이 건 라이선스(${license}) 때문에 내보낼 수 없습니다. 기존 화면에서도 같은 규칙입니다.`)
        }
    })
    test('the kinds of file are the ones the app\'s own window offers; names are short and the explanation is a line of its own', () => {
        expect(EXPORT_KINDS.map((kind) => `${kind.id}:${kind.type}/${kind.spec}`)).toEqual(['charx:charx/v3', 'charx-jpeg:charxJpeg/v3', 'png:png/v3', 'json:json/v3', 'png-v2:png/v2'])
        expect(EXPORT_KINDS.map((kind) => kind.name)).toEqual(['CHARX (권장)', 'CHARX-JPEG', 'PNG 카드', 'JSON', 'PNG 카드 · 옛 V2 형식'])
        // (2026-12-18: long lines ran out of the choosing window; a name is now short enough for any width)
        for (const kind of EXPORT_KINDS) { expect(kind.name.length).toBeLessThanOrEqual(16); expect(kind.about.length).toBeGreaterThan(5) }
    })
    test('the question says that the work is not changed, and advises CHARX only for a bot with assets', () => {
        expect(exportQuestion(false)).toBe('어떤 파일로 내보낼지 골라 주세요. 작품은 바뀌지 않습니다.')
        expect(exportQuestion(true)).toBe('어떤 파일로 내보낼지 골라 주세요. 작품은 바뀌지 않습니다. 이 작품은 그림 같은 에셋을 여러 개 씁니다. 다 담으려면 CHARX가 좋습니다.')
    })
    test('the file is named the way the app names it', () => {
        expect(exportFileName('Rangiku Matsumoto', 'charx')).toBe('Rangiku Matsumoto.charx')
        expect(exportFileName('Rangiku Matsumoto', 'charxJpeg')).toBe('Rangiku Matsumoto charx.jpeg')
        expect(exportFileName('달빛 여관', 'png')).toBe('달빛 여관.png')
        expect(exportFileName('a/b:c*d?"e"<f>|g\\h', 'charx')).toBe('a_b_c_d__e__f__g_h.charx')
        expect(exportFileName('끝에 점. . ', 'png')).toBe('끝에 점.png')
        expect([exportFileName('', 'charx'), exportFileName('   ', 'png'), exportFileName(undefined, 'charx'), exportFileName('...', 'charx')]).toEqual(['character.charx', 'character.png', 'character.charx', 'character.charx'])
    })
    test('sizes and the line while the file is being made', () => {
        expect([exportSize(0), exportSize(1536), exportSize(12.34 * 1024 * 1024), exportSize(1.2 * 1024 * 1024 * 1024), exportSize(Number.NaN)]).toEqual(['0KB', '1.5KB', '12.3MB', '1.20GB', '0KB'])
        expect(exportProgressLine('Loading... (Adding Assets)', 37.9, 12.34 * 1024 * 1024)).toBe('카드 파일을 만드는 중입니다 · 에셋 담는 중 37% · 지금까지 12.3MB')
        expect(exportProgressLine('Loading... (Adding Assets)', 0, 0)).toBe('카드 파일을 만드는 중입니다 · 에셋 담는 중')
        expect(exportProgressLine('Loading... (Adding Emotions)', 50, 0)).toBe('카드 파일을 만드는 중입니다 · 감정 그림 담는 중 50%')
        expect(exportProgressLine('Loading... (Writing)', 100, 2048)).toBe('카드 파일을 만드는 중입니다 · 파일 마무리하는 중 · 지금까지 2.0KB')
        expect(exportProgressLine('', 0, 0)).toBe('카드 파일을 만드는 중입니다 · 준비하는 중')
        expect(exportProgressLine('Loading... (Something New)', 10, 0)).toBe('카드 파일을 만드는 중입니다 · Something New 10%')
    })
    test('the line after the file was handed to the browser', () => {
        expect(exportDoneLine('Rangiku Matsumoto.charx', 45.2 * 1024 * 1024)).toBe('"Rangiku Matsumoto.charx" (45.2MB)을(를) 브라우저에 넘겼습니다. 브라우저의 다운로드 폴더에 있습니다.')
    })
})
