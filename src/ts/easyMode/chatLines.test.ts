import { describe, expect, test } from 'vitest'
import { chatLineFor, chatLinesSummary, readChatLinesAnswer } from './chatLines'

const body = (extra: object = {}) => ({
    ready: true, known: true, listed: 4, more: false,
    chats: [
        { id: 'c-talk', state: 'last', lastMessage: { role: 'char', data: '어서 와', time: 1700000000000, name: 'x' } },
        { id: 'c-mine', state: 'last', lastMessage: { role: 'user', data: '안녕', time: '1700000000500' } },
        { id: 'c-empty', state: 'empty' },
        { id: 'c-nofiles', state: 'empty', why: 'no-files' },
        { id: 'c-broken', state: 'unread', why: 'CHECKSUM_MISMATCH' },
        { id: 'c-new-kind', state: 'something-newer' },
        { id: '', state: 'last', lastMessage: { role: 'char', data: 'no id' } },
        null,
    ],
    ...extra,
})

describe('the last line of each chat, asked of the server at once', () => {
    test('the answer is read: last messages, empty chats, chats that could not be read', () => {
        const answer = readChatLinesAnswer(body())!
        expect(answer.known).toBe(true)
        expect(answer.listed).toBe(4)
        expect(answer.more).toBe(false)
        expect([...answer.chats.keys()]).toEqual(['c-talk', 'c-mine', 'c-empty', 'c-nofiles', 'c-broken', 'c-new-kind'])
        expect(answer.chats.get('c-talk')).toEqual({ state: 'last', last: { role: 'char', data: '어서 와', time: 1700000000000 } })
        expect(answer.chats.get('c-mine')).toEqual({ state: 'last', last: { role: 'user', data: '안녕', time: 1700000000500 } })
        expect(answer.chats.get('c-empty')).toEqual({ state: 'empty', noFiles: false })
        expect(answer.chats.get('c-nofiles')).toEqual({ state: 'empty', noFiles: true })
        expect(answer.chats.get('c-broken')).toEqual({ state: 'unread', why: 'CHECKSUM_MISMATCH' })
        // a state this app does not know is not guessed at
        expect(answer.chats.get('c-new-kind')).toEqual({ state: 'unread', why: '' })
    })
    test('an answer that is not usable gives nothing: the server not ready, an older server, another shape', () => {
        expect(readChatLinesAnswer({ ready: false })).toBeNull()
        expect(readChatLinesAnswer({ ready: true })).toBeNull()
        expect(readChatLinesAnswer({ error: 'Not found' })).toBeNull()
        expect(readChatLinesAnswer(null)).toBeNull()
        expect(readChatLinesAnswer('ok')).toBeNull()
    })
    test('what to do with a chat: show it, leave an empty one out, or ask the app\'s own way when the server could not tell', () => {
        const answer = readChatLinesAnswer(body())
        expect(chatLineFor('c-talk', answer)).toEqual({ kind: 'row', last: { role: 'char', data: '어서 와', time: 1700000000000 } })
        expect(chatLineFor('c-empty', answer)).toEqual({ kind: 'leave-out' })
        expect(chatLineFor('c-nofiles', answer)).toEqual({ kind: 'leave-out' })
        expect(chatLineFor('c-broken', answer)).toEqual({ kind: 'ask-app' })
        expect(chatLineFor('c-new-kind', answer)).toEqual({ kind: 'ask-app' })
        // a chat the server's list does not have: nothing is stored for it — an empty chat, and the slow way is not taken for it
        expect(chatLineFor('c-only-in-the-app', answer)).toEqual({ kind: 'leave-out' })
    })
    test('nothing is assumed when the answer cannot tell', () => {
        // no usable answer at all
        expect(chatLineFor('c-talk', null)).toEqual({ kind: 'ask-app' })
        // the server does not know the work
        expect(chatLineFor('c-talk', readChatLinesAnswer(body({ known: false, chats: [] })))).toEqual({ kind: 'ask-app' })
        // the server read only a part of a long list: a chat it did not tell about may still have messages
        const part = readChatLinesAnswer(body({ more: true, listed: 80 }))
        expect(chatLineFor('c-only-in-the-app', part)).toEqual({ kind: 'ask-app' })
        expect(chatLineFor('c-talk', part).kind).toBe('row')
    })
    test('the line for the console counts how the chats came out and holds no name, id or text of a chat', () => {
        const answer = readChatLinesAnswer(body())
        const line = chatLinesSummary(['c-talk', 'c-mine', 'c-empty', 'c-nofiles', 'c-broken', 'c-only-in-the-app'], answer, 41.6)
        expect(line).toBe('[방주] 대화 기록: 물은 것 6개 · 서버 색인 4개 · 내용 있음 2 · 비어 있음 2(파일 없음 1) · 색인에 없음 1 · 못 읽음 1(CHECKSUM_MISMATCH) · 42ms')
        expect(line).not.toMatch(/c-talk|어서 와|안녕/)
        expect(chatLinesSummary(['a', 'b'], null, 12)).toBe('[방주] 대화 기록: 방주의 길을 쓰지 못해 앱의 길로 2개를 묻습니다 (12ms)')
        expect(chatLinesSummary(['a'], readChatLinesAnswer(body({ known: false, listed: 0, chats: [] })), 3)).toBe('[방주] 대화 기록: 물은 것 1개 · 서버 색인 0개(이 작품은 색인에 없음) · 내용 있음 0 · 비어 있음 0(파일 없음 0) · 색인에 없음 1 · 못 읽음 0 · 3ms')
    })
})
