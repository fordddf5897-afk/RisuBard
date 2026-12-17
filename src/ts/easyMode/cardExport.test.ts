import { describe, expect, test } from 'vitest'
import { EXPORT_CANCEL, EXPORT_KINDS, exportChoices, exportQuestion, exportRefusal, pickedExportKind } from './cardExport'

describe('exporting a bot as a card from the easy work page', () => {
    test('a bot without a licence, or with one that allows sharing, can be exported', () => {
        expect(['', undefined, null, 'CC BY 4.0', 'CC BY-NC 4.0', 'CC0', 5].map(exportRefusal)).toEqual(['', '', '', '', '', '', ''])
    })
    test('the licences for which the app\'s own screen hides its export button are refused, and the reason names the licence', () => {
        for (const license of ['CC BY-NC-SA 4.0', 'CC BY-SA 4.0', 'CC BY-ND 4.0', 'CC BY-NC-ND 4.0']) {
            expect(exportRefusal(license)).toBe(`만든 사람이 건 라이선스(${license}) 때문에 내보낼 수 없습니다. 기존 화면에서도 같은 규칙입니다.`)
        }
    })
    test('the kinds of file are the ones the app\'s own window offers, and the last line is "취소"', () => {
        expect(EXPORT_KINDS.map((kind) => `${kind.type}/${kind.spec}`)).toEqual(['charx/v3', 'charxJpeg/v3', 'png/v3', 'json/v3', 'png/v2'])
        expect(exportChoices()).toEqual([...EXPORT_KINDS.map((kind) => kind.label), EXPORT_CANCEL])
        expect(exportChoices()[0]).toBe('CHARX — 그림과 에셋까지 한 파일에 (권장)')
    })
    test('the answer of the choosing window gives the kind; closing it or "취소" gives none', () => {
        expect(pickedExportKind('0')).toEqual(EXPORT_KINDS[0])
        expect(pickedExportKind('3')?.type).toBe('json')
        expect(pickedExportKind(4)).toEqual({ label: EXPORT_KINDS[4].label, type: 'png', spec: 'v2' })
        expect([pickedExportKind('5'), pickedExportKind(''), pickedExportKind(undefined), pickedExportKind('취소'), pickedExportKind('-1'), pickedExportKind('1.5')]).toEqual([null, null, null, null, null, null])
    })
    test('the question names the bot, says that it is not changed, and advises CHARX only for a bot with assets', () => {
        expect(exportQuestion('달빛 여관', false)).toBe('"달빛 여관"을(를) 어떤 파일로 내보낼까요? 작품은 바뀌지 않습니다.')
        expect(exportQuestion('  ', true)).toBe('"이름 없는 작품"을(를) 어떤 파일로 내보낼까요? 작품은 바뀌지 않습니다. 이 작품은 그림 같은 에셋을 여러 개 씁니다. 다 담으려면 CHARX가 좋습니다.')
    })
})
