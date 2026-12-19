import { describe, expect, test } from 'vitest'
import { HELPER_LEGACY, HELPER_LEGACY_MAIN, HELPER_MODEL_GONE, HELPER_NEEDS_MODEL, LEGACY_MAIN_NAME, LEGACY_NAME, cleanHelperId, helperChoice, helperLine, helperMode, helperOptions, helperRefusal, helperTarget, legacyName } from './helperModel'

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
            { value: HELPER_LEGACY, label: LEGACY_NAME }, { value: HELPER_LEGACY_MAIN, label: LEGACY_MAIN_NAME },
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

describe('AI helper model: the app\'s old-way main and sub models (g36)', () => {
    const presets = [{ id: 'p1', name: '프리셋 가' }, { id: 'p2', name: '프리셋 나' }]
    const legacy = { main: '[PM] gemini-4-argon (Vertex AI 2)', sub: '[PM] gemini-3.8-flash (Vertex AI 2)' }

    test('names the two old-way choices with the model each means now', () => {
        expect(legacyName('legacy', legacy)).toBe(`${LEGACY_NAME} · [PM] gemini-3.8-flash (Vertex AI 2)`)
        expect(legacyName('legacy-main', legacy)).toBe(`${LEGACY_MAIN_NAME} · [PM] gemini-4-argon (Vertex AI 2)`)
        expect(legacyName('legacy-main', { main: '  ', sub: '' })).toBe(LEGACY_MAIN_NAME)
        expect(legacyName('legacy')).toBe(LEGACY_NAME)
    })
    test('the old-way main model can be chosen, and is asked for as the main model', () => {
        const choice = helperChoice(HELPER_LEGACY_MAIN, '', presets, 'none', legacy)
        expect(choice).toEqual({ kind: 'legacy-main', id: HELPER_LEGACY_MAIN, name: `${LEGACY_MAIN_NAME} · ${legacy.main}`, from: 'default', gone: false })
        expect(helperTarget(choice)).toEqual({ useModelPreset: false, subUseModelPreset: false })
        expect(helperMode(choice)).toBe('model')
        expect(helperRefusal(choice)).toBe('')
    })
    test('every other choice is asked for as the sub model', () => {
        expect(helperMode(helperChoice(HELPER_LEGACY, '', presets, 'none', legacy))).toBe('submodel')
        expect(helperMode(helperChoice('p1', '', presets, 'none', legacy))).toBe('submodel')
        expect(helperMode(helperChoice('', '', presets, 'none', legacy))).toBe('submodel')
    })
    test('offers presets first, then the two old-way models', () => {
        expect(helperOptions(presets, 'none', null, legacy)).toEqual([
            { value: '', label: '고르지 않음' },
            { value: 'p1', label: '프리셋 가' },
            { value: 'p2', label: '프리셋 나' },
            { value: HELPER_LEGACY, label: `${LEGACY_NAME} · ${legacy.sub}` },
            { value: HELPER_LEGACY_MAIN, label: `${LEGACY_MAIN_NAME} · ${legacy.main}` },
        ])
    })
    test('fixed to the old way: presets are not offered, either old-way model can be chosen, and nothing chosen goes to the sub model', () => {
        expect(helperOptions(presets, 'legacy', null, legacy).map((option) => option.value)).toEqual(['', HELPER_LEGACY, HELPER_LEGACY_MAIN])
        expect(helperOptions(presets, 'legacy', null, legacy)[0].label).toBe(`고르지 않음 (${LEGACY_NAME}로 보냄)`)
        expect(helperChoice(HELPER_LEGACY_MAIN, '', presets, 'legacy', legacy)).toMatchObject({ kind: 'legacy-main', from: 'default' })
        expect(helperChoice('p1', HELPER_LEGACY_MAIN, presets, 'legacy', legacy)).toMatchObject({ kind: 'legacy-main', from: 'here' })
        expect(helperChoice(HELPER_LEGACY, '', presets, 'legacy', legacy)).toMatchObject({ kind: 'legacy', from: 'default' })
        expect(helperChoice('p1', '', presets, 'legacy', legacy)).toMatchObject({ kind: 'legacy', from: 'lock', name: `${LEGACY_NAME} · ${legacy.sub}` })
        expect(helperChoice('', '', presets, 'legacy', legacy)).toMatchObject({ kind: 'legacy', from: 'lock' })
    })
    test('fixed to presets: neither old-way model is offered, and one kept from before counts as gone', () => {
        expect(helperOptions(presets, 'preset', null, legacy).map((option) => option.value)).toEqual(['', 'p1', 'p2'])
        expect(helperChoice(HELPER_LEGACY_MAIN, '', presets, 'preset', legacy)).toMatchObject({ kind: 'none', gone: true })
    })
    test('the on-the-spot picker names the default it follows, old-way models included', () => {
        const followed = helperChoice(HELPER_LEGACY_MAIN, '', presets, 'none', legacy)
        expect(helperOptions(presets, 'none', followed, legacy)[0]).toEqual({ value: '', label: `기본값: ${LEGACY_MAIN_NAME} · ${legacy.main}` })
        expect(helperLine(followed)).toBe(`쓰는 모델: ${LEGACY_MAIN_NAME} · ${legacy.main} (기본값)`)
    })
})
