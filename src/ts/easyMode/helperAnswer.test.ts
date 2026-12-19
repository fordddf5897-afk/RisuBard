import { describe, expect, it } from 'vitest'
import { stripThoughts } from './helperAnswer'

describe('AI helper answers: the model\'s thoughts are not the answer', () => {
    it('leaves an answer without thoughts as it is', () => {
        expect(stripThoughts('  준코 아라세: 리더\n미나토 세츠나: 그림자 ')).toEqual({ text: '준코 아라세: 리더\n미나토 세츠나: 그림자', hadThoughts: false })
        expect(stripThoughts('')).toEqual({ text: '', hadThoughts: false })
        expect(stripThoughts(undefined)).toEqual({ text: '', hadThoughts: false })
        expect(stripThoughts({ not: 'text' })).toEqual({ text: '', hadThoughts: false })
    })
    it('takes away a <Thoughts> block before the answer (what was seen: the one-line introduction became "<Thoughts>")', () => {
        const answer = '<Thoughts>\nRefining Scene Flow**\nI\'m actively working on translating the abstract scene chore\n</Thoughts>\n준코 아라세 — 갸루 3인방의 리더인 18세 여성'
        expect(stripThoughts(answer)).toEqual({ text: '준코 아라세 — 갸루 3인방의 리더인 18세 여성', hadThoughts: true })
    })
    it('knows the other names models use for it, whatever the letter case, and takes away every such block', () => {
        expect(stripThoughts('<think>a</think>하나').text).toBe('하나')
        expect(stripThoughts('<thinking>\na\n</thinking>\n\n둘').text).toBe('둘')
        expect(stripThoughts('<THOUGHT>a</THOUGHT>셋').text).toBe('셋')
        expect(stripThoughts('<reasoning class="x">a</reasoning>넷').text).toBe('넷')
        expect(stripThoughts('<Thoughts>a</Thoughts>앞\n<Thoughts>b</Thoughts>뒤').text).toBe('앞\n뒤')
    })
    it('an answer that ended inside the thoughts has no answer in it', () => {
        expect(stripThoughts('<Thoughts>\nstill thinking about')).toEqual({ text: '', hadThoughts: true })
        expect(stripThoughts('먼저 쓴 답\n<Thoughts>그리고 생각')).toEqual({ text: '먼저 쓴 답', hadThoughts: true })
    })
    it('does not touch other tags or words that only look alike', () => {
        expect(stripThoughts('<b>굵게</b> 그리고 <thoughtful>이건 아님</thoughtful>').text).toBe('<b>굵게</b> 그리고 <thoughtful>이건 아님</thoughtful>')
        expect(stripThoughts('Thoughts: 이름일 뿐').text).toBe('Thoughts: 이름일 뿐')
    })
})
