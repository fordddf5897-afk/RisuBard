import { describe, expect, it, vi } from 'vitest'

const held = vi.hoisted(() => ({ models: [] as { id: string }[] }))
vi.mock('../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: held.models }))
vi.mock('../stores.svelte', () => ({ DBState: { db: { plugins: [] } }, loadedStore: { subscribe: (run: (value: boolean) => void) => { run(true); return () => {} } } }))

import { missingModelAnswer, missingModelText, pluginModelMissing, PLUGIN_START_MS } from './missingModel'

/** A clock that moves only when the wait sleeps. */
function clock(options: { from?: number; expected?: boolean; arrivesAt?: number } = {}) {
    let now = options.from ?? 0
    let slept = 0
    return {
        has: () => options.arrivesAt !== undefined && now >= options.arrivesAt,
        expected: () => options.expected ?? true,
        sinceReady: () => now,
        sleep: async (ms: number) => { now += ms; slept += ms },
        slept: () => slept,
    }
}

describe('a model that no plugin gives', () => {
    it('leaves every other kind of model alone', async () => {
        for (const id of ['gpt-5', 'reverse_proxy', 'xcustom:::a', 'custom', '', undefined, null]) {
            expect(await pluginModelMissing(id, null, clock({ expected: false }))).toBe(false)
        }
    })

    it('lets a plugin model that is there go on at once', async () => {
        const at = clock({ arrivesAt: 0 })
        expect(await pluginModelMissing('pluginmodel:::[PM] a', null, at)).toBe(false)
        expect(at.slept()).toBe(0)
    })

    it('says at once that it is missing when no plugin could bring it, or long after the start', async () => {
        const none = clock({ expected: false })
        expect(await pluginModelMissing('pluginmodel:::[PM] a', null, none)).toBe(true)
        expect(none.slept()).toBe(0)
        const late = clock({ from: PLUGIN_START_MS })
        expect(await pluginModelMissing('pluginmodel:::[PM] a', null, late)).toBe(true)
        expect(late.slept()).toBe(0)
    })

    it('waits for the plugins right after the start, and no longer than that', async () => {
        const soon = clock({ arrivesAt: 3000 })
        expect(await pluginModelMissing('pluginmodel:::[PM] a', null, soon)).toBe(false)
        expect(soon.slept()).toBe(3000)
        const never = clock({})
        expect(await pluginModelMissing('pluginmodel:::[PM] a', null, never)).toBe(true)
        expect(never.slept()).toBe(PLUGIN_START_MS)
    })

    it('stops waiting when the request is stopped', async () => {
        const stopper = new AbortController()
        stopper.abort()
        const at = clock({})
        expect(await pluginModelMissing('pluginmodel:::[PM] a', stopper.signal, at)).toBe(true)
        expect(at.slept()).toBe(0)
    })

    it('says which model it was, and never offers a retry', async () => {
        expect(missingModelText('pluginmodel:::[PM] a', 'model')).toContain('메인 모델을 찾을 수 없습니다: [PM] a.')
        expect(missingModelText('pluginmodel:::[PM] a', 'memory')).toContain('보조 모델을 찾을 수 없습니다: [PM] a.')
        expect(missingModelText('pluginmodel:::[PM] a', 'memory', true)).toContain('[PM] a (보조 모델 분리 → 장기 기억).')
        expect(missingModelText('pluginmodel:::[PM] a', 'submodel', true)).not.toContain('분리')
        const answer = await missingModelAnswer('pluginmodel:::[PM] a', 'memory', false)
        expect(answer).toMatchObject({ type: 'fail', noRetry: true })
        held.models.push({ id: 'pluginmodel:::[PM] a' })
        expect(await missingModelAnswer('pluginmodel:::[PM] a', 'memory', false)).toBeNull()
    })
})
