import { describe, expect, test } from 'vitest'
import { EXPORT_KINDS, JSON_ASSET_LIMIT, JSON_TOO_LONG, assetHexKey, assetSizes, exportAssetPaths, exportDoneLine, exportFileName, exportProgressLine, exportQuestion, exportRefusal, exportSize, jsonAbout, jsonRefusal, leanCopy } from './cardExport'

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
        expect(EXPORT_KINDS.map((kind) => `${kind.id}:${kind.type}/${kind.spec}`)).toEqual(['charx:charx/v3', 'charx-jpeg:charxJpeg/v3', 'png:png/v3', 'json:json/v3', 'json-lean:json/v3', 'png-v2:png/v2'])
        expect(EXPORT_KINDS.map((kind) => kind.name)).toEqual(['CHARX (권장)', 'CHARX-JPEG', 'PNG 카드', 'JSON', 'JSON · 에셋 빼고', 'PNG 카드 · 옛 V2 형식'])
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

describe('JSON and the size of the assets (g36)', () => {
    const bot = {
        image: 'assets/cover.png',
        emotionImages: [['happy', 'assets/e1.png'], ['sad', 'assets/e2.png'], ['odd']],
        additionalAssets: [['map', 'assets/map.webp', 'webp'], ['again', 'assets/e1.png', 'png'], ['web', 'https://example.com/x.png', 'png']],
        ccAssets: [{ type: 'x', uri: 'assets/cc.bin', name: 'cc', ext: 'bin' }, { type: 'x', uri: 'ccdefault:', name: 'main', ext: 'png' }, null],
    }
    test('the stored files a JSON export would turn into text: cover, emotion pictures, additional assets, each once; nothing that is not a stored file', () => {
        expect(exportAssetPaths(bot)).toEqual(['assets/cover.png', 'assets/e1.png', 'assets/e2.png', 'assets/map.webp', 'assets/cc.bin'])
        expect(exportAssetPaths({})).toEqual([])
        expect(exportAssetPaths(null)).toEqual([])
        expect(exportAssetPaths({ image: 5, emotionImages: 'x', additionalAssets: [null, 'y'], ccAssets: {} })).toEqual([])
    })
    test('the name the server knows a stored file by is the hex of its path (the same form the small pictures use)', () => {
        expect(assetHexKey('assets/a.png')).toBe('6173736574732f612e706e67')
        expect(assetHexKey('assets/가.png')).toBe('6173736574732feab0802e706e67')
    })
    test('only the "JSON · 에셋 빼고" kind takes the extra pictures out', () => {
        expect(EXPORT_KINDS.filter((kind) => kind.lean).map((kind) => kind.id)).toEqual(['json-lean'])
    })
    test('the lean copy keeps everything but the emotion pictures and the additional assets, and leaves the original as it is', () => {
        const whole = { ...bot, name: '봇', desc: '설명', globalLore: [{ key: 'k' }] }
        const lean = leanCopy(whole)
        expect(lean).toEqual({ name: '봇', desc: '설명', globalLore: [{ key: 'k' }], image: 'assets/cover.png', emotionImages: [], additionalAssets: [], ccAssets: [] })
        expect(whole.emotionImages.length).toBe(3)
        expect(whole.additionalAssets.length).toBe(3)
        expect(exportAssetPaths(lean)).toEqual(['assets/cover.png'])
    })
    const MB = 1024 * 1024
    test('what is certain to go in at full size: everything when the app does not compress pictures; with compression only what it leaves alone (webp, avif, what is not a picture)', () => {
        const answer = { bytes: 1000, known: 6, byExt: { png: 300, jpg: 100, webp: 250, mp3: 200, avif: 50, '': 100 } }
        expect(assetSizes(answer, false)).toEqual({ total: 1000, certain: 1000, count: 6, compression: false })
        expect(assetSizes(answer, true)).toEqual({ total: 1000, certain: 500, count: 6, compression: true })
        // an answer without sums by extension (an older server): with compression nothing is certain
        expect(assetSizes({ bytes: 1000, known: 2 }, true)).toEqual({ total: 1000, certain: 0, count: 2, compression: true })
        expect(assetSizes({ bytes: 1000, known: 2 }, false).certain).toBe(1000)
        expect(assetSizes({ bytes: Number.NaN, known: -1, byExt: { webp: 50 } }, true)).toEqual({ total: 0, certain: 0, count: 0, compression: true })
    })
    test('refused before anything is read only when it is certain to be too long; the reason gives the size and what to use instead. An unknown size refuses nothing', () => {
        const sure = (total: number) => ({ total, certain: total, count: 4, compression: false })
        expect(jsonRefusal(null)).toBe('')
        expect(jsonRefusal(sure(0))).toBe('')
        expect(jsonRefusal(sure(JSON_ASSET_LIMIT))).toBe('')
        expect(jsonRefusal(sure(JSON_ASSET_LIMIT + 1))).toBe('이 작품은 에셋이 350.0MB라서 JSON 한 파일로는 만들 수 없습니다(브라우저가 만들 수 있는 글의 길이를 넘습니다). CHARX로 내보내거나 "JSON · 에셋 빼고"를 쓰세요.')
        expect(jsonRefusal(sure(1.5 * 1024 * MB))).toContain('에셋이 1.50GB라서')
        // pictures that will be made smaller may fit after all: not refused
        expect(jsonRefusal({ total: 900 * MB, certain: 100 * MB, count: 50, compression: true })).toBe('')
        // what cannot get smaller is already too much: refused, and it says both numbers
        expect(jsonRefusal({ total: 900 * MB, certain: 400 * MB, count: 50, compression: true })).toBe('이 작품은 에셋이 900.0MB이고 그중 그림 압축으로 줄지 않는 것만 400.0MB라서 JSON 한 파일로는 만들 수 없습니다(브라우저가 만들 수 있는 글의 길이를 넘습니다). CHARX로 내보내거나 "JSON · 에셋 빼고"를 쓰세요.')
        // the limit leaves room: what it lets through stays under the longest text a browser makes (about 512MB of characters)
        expect(JSON_ASSET_LIMIT * 4 / 3).toBeLessThan(500 * MB)
    })
    test('what the JSON choice says about the size', () => {
        expect(jsonAbout(null)).toBe('')
        expect(jsonAbout({ total: 0, certain: 0, count: 0, compression: true })).toBe('')
        expect(jsonAbout({ total: 30 * MB, certain: 30 * MB, count: 12, compression: false })).toBe('이 작품의 에셋 12개(30.0MB)가 글자로 바뀌어 들어가 파일은 약 40.0MB가 됩니다.')
        expect(jsonAbout({ total: 30 * MB, certain: 3 * MB, count: 12, compression: true })).toBe('이 작품의 에셋 12개(30.0MB)가 글자로 바뀌어 들어가 파일은 많아야 약 40.0MB입니다(앱의 그림 압축이 켜져 있어 더 작아질 수 있습니다).')
        expect(jsonAbout({ total: 900 * MB, certain: 100 * MB, count: 50, compression: true })).toBe('이 작품의 에셋 50개(900.0MB)가 글자로 바뀌어 들어갑니다. 앱의 그림 압축이 켜져 있어 얼마나 줄지는 만들어 봐야 압니다. 줄어든 뒤에도 너무 크면 만들지 못하고, 그때는 까닭을 알려 드립니다. 확실한 것은 CHARX입니다.')
    })
    test('the words for a text that got too long after all name the two ways out and say the work is untouched', () => {
        expect(JSON_TOO_LONG).toContain('CHARX')
        expect(JSON_TOO_LONG).toContain('"JSON · 에셋 빼고"')
        expect(JSON_TOO_LONG).toContain('작품은 그대로입니다')
    })
})

