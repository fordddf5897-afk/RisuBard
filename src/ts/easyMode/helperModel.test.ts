import { describe, expect, test } from 'vitest'
import { HELPER_LEGACY, HELPER_MODEL_GONE, HELPER_NEEDS_MODEL, LEGACY_NAME, cleanHelperId, helperChoice, helperLine, helperOptions, helperRefusal, helperTarget } from './helperModel'

const presets = [{ id: 'p1', name: 'Gemini Flash' }, { id: 'p2', name: ' Claude ' }, { id: 'p3' }]

describe('the model the AI helper uses (introductions, cast, name translation)', () => {
    test('nothing chosen: nothing is sent, and it says to choose', () => {
        const choice = helperChoice('', '', presets, 'none')
        expect(choice).toEqual({ kind: 'none', id: '', name: '', from: 'none', gone: false })
        expect(helperTarget(choice)).toBeNull()
        expect(helperRefusal(choice)).toBe(HELPER_NEEDS_MODEL)
        expect(helperLine(choice)).toBe('쓰는 모델: 아직 고르지 않았습니다. 고르기 전에는 보내지 않습니다.')
    })

    test('the default is used unless another model is chosen on the spot', () => {
        expect(helperChoice('p1', '', presets, 'none')).toEqual({ kind: 'preset', id: 'p1', name: 'Gemini Flash', from: 'default', gone: false })
        expect(helperChoice('p1', 'p2', presets, 'none')).toEqual({ kind: 'preset', id: 'p2', name: 'Claude', from: 'here', gone: false })
        expect(helperChoice('', 'p3', presets, 'preset')).toMatchObject({ kind: 'preset', id: 'p3', name: '(이름 없는 프리셋)', from: 'here' })
        expect(helperLine(helperChoice('p1', '', presets, 'none'))).toBe('쓰는 모델: Gemini Flash (기본값)')
        expect(helperLine(helperChoice('p1', 'p2', presets, 'none'))).toBe('쓰는 모델: Claude')
        expect(helperRefusal(helperChoice('p1', '', presets, 'none'))).toBe('')
    })

    test('the request is told exactly which preset to use, for both the main and the sub slot, so that the open chat does not matter', () => {
        expect(helperTarget(helperChoice('p1', '', presets, 'none'))).toEqual({
            useModelPreset: true, subUseModelPreset: true, modelBinding: { main: 'p1', sub: 'p1', separateAux: false, aux: {} },
        })
    })

    test('a chosen preset that was deleted is not replaced by another one: it says to choose again', () => {
        const choice = helperChoice('deleted', '', presets, 'none')
        expect(choice).toMatchObject({ kind: 'none', gone: true })
        expect(helperTarget(choice)).toBeNull()
        expect(helperRefusal(choice)).toBe(HELPER_MODEL_GONE)
        expect(helperLine(choice)).toBe(HELPER_MODEL_GONE)
        // also when the one chosen on the spot is gone: the default is not silently used instead
        expect(helperChoice('p1', 'deleted', presets, 'none')).toMatchObject({ kind: 'none', gone: true })
    })

    test('the app\'s own sub model (the old way) can be chosen where presets are not forced', () => {
        const choice = helperChoice(HELPER_LEGACY, '', [], 'none')
        expect(choice).toEqual({ kind: 'legacy', id: HELPER_LEGACY, name: LEGACY_NAME, from: 'default', gone: false })
        expect(helperTarget(choice)).toEqual({ useModelPreset: false, subUseModelPreset: false })
        expect(helperChoice(HELPER_LEGACY, '', presets, 'preset')).toMatchObject({ kind: 'none', gone: true })
    })

    test('an app fixed to the old way uses its own sub model whatever was chosen, and says why', () => {
        const choice = helperChoice('p1', 'p2', presets, 'legacy')
        expect(choice).toEqual({ kind: 'legacy', id: HELPER_LEGACY, name: LEGACY_NAME, from: 'lock', gone: false })
        expect(helperLine(choice)).toBe(`쓰는 모델: ${LEGACY_NAME} — 앱이 "레거시 모델 모드 고정"이라 모델 프리셋을 쓰지 않습니다.`)
        expect(helperRefusal(choice)).toBe('')
    })

    test('the choices of the pickers', () => {
        expect(helperOptions(presets, 'none', null)).toEqual([
            { value: '', label: '고르지 않음' }, { value: 'p1', label: 'Gemini Flash' }, { value: 'p2', label: 'Claude' }, { value: 'p3', label: '(이름 없는 프리셋)' },
            { value: HELPER_LEGACY, label: LEGACY_NAME },
        ])
        expect(helperOptions(presets, 'preset', null).map((option) => option.value)).toEqual(['', 'p1', 'p2', 'p3'])
        expect(helperOptions(presets, 'none', helperChoice('p1', '', presets, 'none'))[0]).toEqual({ value: '', label: '기본값: Gemini Flash' })
        expect(helperOptions(presets, 'none', helperChoice('', '', presets, 'none'))[0]).toEqual({ value: '', label: '기본값 (아직 고르지 않음)' })
    })

    test('a kept value that is not a short text is dropped', () => {
        expect(cleanHelperId('p1')).toBe('p1')
        expect(cleanHelperId(5)).toBe('')
        expect(cleanHelperId('x'.repeat(201))).toBe('')
        expect(cleanHelperId(undefined)).toBe('')
    })
})
