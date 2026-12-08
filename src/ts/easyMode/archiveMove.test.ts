import { describe, expect, it, vi } from 'vitest'

vi.mock('../globalApi.svelte', () => ({ forageStorage: { createAuth: async () => 'token' }, requestImmediateSave: async () => {} }))
vi.mock('./translatedNames', () => ({ botIdOf: async (id: string) => id }))

import { describeMove } from './archiveMove'

describe('what the server said about a move to the archive', () => {
    it('all moved', () => {
        expect(describeMove(200, { status: 'done', moved: ['a', 'b'], failed: [] }, 2)).toEqual({ moved: 2, failed: 0, message: '보관함으로 2개 옮겼어요. 보관함 화면에서 다시 불러올 수 있어요.' })
    })

    it('some moved, some not: both are told', () => {
        const outcome = describeMove(200, { moved: ['a'], failed: [{ id: 'b', error: 'Bot not found' }] }, 2)
        expect(outcome.moved).toBe(1)
        expect(outcome.failed).toBe(1)
        expect(outcome.message).toBe('보관함으로 1개 옮겼고, 1개는 옮기지 못했어요. 보관함 화면에서 확인해 주세요.')
    })

    it('none moved: said so, with the reason the server gave', () => {
        expect(describeMove(200, { moved: [], failed: [{ id: 'a', error: 'Bot not found' }] }, 1)).toEqual({ moved: 0, failed: 1, message: '보관함으로 옮기지 못했어요: Bot not found' })
    })

    it('a busy server is told in plain words', () => {
        expect(describeMove(409, { code: 'BANGJU_ARCHIVE_BUSY', error: 'Storage is busy; try again shortly' }, 3)).toEqual({ moved: 0, failed: 3, message: '서버가 다른 일을 하는 중이라 옮기지 못했어요. 잠시 뒤에 다시 해 주세요.' })
    })

    it('an answer that cannot be read counts as nothing moved (nothing is assumed)', () => {
        expect(describeMove(200, null, 2).moved).toBe(0)
        expect(describeMove(200, 'ok', 2).moved).toBe(0)
        expect(describeMove(500, null, 2)).toEqual({ moved: 0, failed: 2, message: '보관함으로 옮기지 못했어요: 서버가 500번으로 답했어요' })
    })

    it('bots asked for that the answer does not mention are counted as not moved', () => {
        const outcome = describeMove(200, { moved: ['a'], failed: [] }, 3)
        expect(outcome.moved).toBe(1)
        expect(outcome.failed).toBe(2)
    })
})
