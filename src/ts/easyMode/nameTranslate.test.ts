import { describe, expect, it } from 'vitest'
import { NAME_BATCH, NAME_TRANSLATE_PROMPT, isKoreanOnly, nameMessages, readNameAnswer, translateNames } from './nameTranslate'

describe('이름 번역: 모델에 보내는 글', () => {
    it('승인받은 글 그대로다 (바꾸려면 먼저 사용자의 승인을 받는다)', () => {
        expect(NAME_TRANSLATE_PROMPT).toBe([
            '아래는 캐릭터 챗봇의 이름 목록입니다(JSON 배열). 각 이름을 한국어로 옮겨 주세요.',
            '- 사람 이름과 고유명사는 뜻을 풀지 말고 소리 나는 대로 한글로 적습니다.',
            '- 뜻이 있는 낱말과 설명 부분은 한국어로 번역합니다.',
            '- 이미 한국어인 이름은 그대로 둡니다.',
            '- 설명이나 다른 말 없이, 입력과 같은 순서·같은 개수의 JSON 문자열 배열만 출력합니다.',
        ].join('\n'))
    })

    it('모델에는 그 글과 이름 목록만 간다', () => {
        const messages = nameMessages(['Alice', 'ラム', '"quoted"'])
        expect(messages).toEqual([
            { role: 'system', content: NAME_TRANSLATE_PROMPT },
            { role: 'user', content: '["Alice","ラム","\\"quoted\\""]' },
        ])
    })
})

describe('이름 번역: 답 읽기', () => {
    it('이름 목록을 읽는다', () => {
        expect(readNameAnswer('["앨리스","람"]', 2)).toEqual(['앨리스', '람'])
    })
    it('코드 울타리나 앞뒤 말이 있어도 목록만 읽는다', () => {
        expect(readNameAnswer('```json\n["앨리스", "람"]\n```', 2)).toEqual(['앨리스', '람'])
        expect(readNameAnswer('번역입니다: ["앨리스","람"] 끝.', 2)).toEqual(['앨리스', '람'])
        expect(readNameAnswer('{"names":["앨리스","람"]}', 2)).toEqual(['앨리스', '람'])
    })
    it('이름을 한 줄로 다듬고 너무 길면 자른다', () => {
        expect(readNameAnswer('["  앨리스 \\n 리델 ","' + '가'.repeat(200) + '"]', 2)).toEqual(['앨리스 리델', '가'.repeat(120)])
    })
    it('개수가 다르거나, 목록이 아니거나, 글이 아닌 것이 섞였으면 믿지 않는다', () => {
        expect(readNameAnswer('["앨리스"]', 2)).toBeNull()
        expect(readNameAnswer('["앨리스","람","하나 더"]', 2)).toBeNull()
        expect(readNameAnswer('앨리스, 람', 2)).toBeNull()
        expect(readNameAnswer('["앨리스", 3]', 2)).toBeNull()
        expect(readNameAnswer('["앨리스", "람"', 2)).toBeNull()
        expect(readNameAnswer(undefined as unknown as string, 2)).toBeNull()
    })
})

describe('이름 번역: 여러 이름', () => {
    it('한 번에 40개씩 보내고, 순서를 지킨다', async () => {
        const names = Array.from({ length: 85 }, (_, index) => `Bot ${index}`)
        const asked: number[] = []
        const parts: [number, number, number][] = []
        const result = await translateNames(names, async (messages) => {
            const batch = JSON.parse(messages[1].content) as string[]
            asked.push(batch.length)
            expect(messages[0].content).toBe(NAME_TRANSLATE_PROMPT)
            return JSON.stringify(batch.map((name) => `번역 ${name}`))
        }, (at, part, done, total) => parts.push([at, part.length, done]))
        expect(asked).toEqual([NAME_BATCH, NAME_BATCH, 5])
        expect(result.unread).toBe(0)
        expect(result.names).toEqual(names.map((name) => `번역 ${name}`))
        expect(parts).toEqual([[0, 40, 40], [40, 40, 80], [80, 5, 85]])
    })

    it('알아볼 수 없는 답은 한 번 더 묻고, 그래도 안 되면 비워 둔다 (지어내지 않는다)', async () => {
        let calls = 0
        const result = await translateNames(['A', 'B'], async () => { calls += 1; return calls === 1 ? '죄송합니다' : '["에이","비"]' })
        expect(calls).toBe(2)
        expect(result).toEqual({ names: ['에이', '비'], unread: 0 })

        const never = await translateNames(['A', 'B'], async () => '["하나만"]')
        expect(never).toEqual({ names: ['', ''], unread: 2 })
    })

    it('요청이 실패하면 거기서 멈춘다', async () => {
        await expect(translateNames(['A'], async () => { throw new Error('키가 없습니다') })).rejects.toThrow('키가 없습니다')
    })
})

describe('이미 한국어인 이름', () => {
    it('한글, 숫자, 기호만 있으면 한국어로 본다', () => {
        expect(isKoreanOnly('김철수 (2학년) ♥')).toBe(true)
        expect(isKoreanOnly('ㄱㄴㄷ 123')).toBe(true)
        expect(isKoreanOnly('Alice')).toBe(false)
        expect(isKoreanOnly('철수 Kim')).toBe(false)
        expect(isKoreanOnly('ラム')).toBe(false)
        expect(isKoreanOnly('小明')).toBe(false)
    })
})
