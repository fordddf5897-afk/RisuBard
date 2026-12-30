import { describe, expect, it, vi } from 'vitest'

const asked = vi.hoisted(() => ({ answer: '' as unknown, with: [] as unknown[] }))
vi.mock('../alert', () => ({ alertInput: async (...args: unknown[]) => { asked.with = args; return asked.answer } }))
import { askName, oneLine } from './askName'

describe('a name is one line (g56)', () => {
    it('line breaks become one space, whatever they were written with; the rest stays', () => {
        expect(oneLine('새 폴더')).toBe('새 폴더')
        expect(oneLine('  첫 줄  \n 둘째 줄\r\n\r\n셋째\u2028넷째 ')).toBe('첫 줄 둘째 줄 셋째 넷째')
        expect(oneLine('띄어  쓴   것')).toBe('띄어  쓴   것')
        expect(oneLine('\n')).toBe('')
        expect(oneLine(undefined)).toBe('')
    })
    it('the app\'s window is asked with the words and what is there now', async () => {
        asked.answer = '이름\n하나'
        expect(await askName('무엇으로 할까요', '지금 이름')).toBe('이름 하나')
        expect(asked.with).toEqual(['무엇으로 할까요', [], '지금 이름'])
        asked.answer = ''
        expect(await askName('무엇으로 할까요')).toBe('')
    })
})
