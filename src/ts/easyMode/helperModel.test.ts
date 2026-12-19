import { describe, expect, test } from 'vitest'
import { HELPER_LEGACY, HELPER_LEGACY_MAIN, HELPER_MODEL_GONE, HELPER_NEEDS_MODEL, LEGACY_MAIN_NAME, LEGACY_NAME, cleanHelperId, helperChoice, helperLine, helperMode, helperOptions, helperRefusal, helperTarget, legacyName, AS_BEFORE_NAME, HELPER_AS_BEFORE, HELPER_PLACES, HELPER_PLACE_NAMES, PLACE_DEFAULT_GONE, PLACE_MODEL_GONE, cleanHelperPlaces, placeChoice, placeLine, placeOptions, placeRefusal, placeTarget } from './helperModel'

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

describe("RisuBard's own screens that ask a model (g37): 페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오의 번역 · 로어 분석", () => {
    const presets = [{ id: 'p-cheap', name: '싼 프리셋' }, { id: 'p-other', name: '' }]
    const legacy = { main: '큰 모델', sub: '작은 모델' }
    const SUB = '앱의 보조 모델 (레거시 설정) · 작은 모델'
    const MAIN = '앱의 주 모델 (레거시 설정) · 큰 모델'

    test('the four screens, each with a name', () => {
        expect([...HELPER_PLACES]).toEqual(['persona', 'lore', 'firstMessage', 'loreAnalysis'])
        expect(HELPER_PLACES.map((place) => HELPER_PLACE_NAMES[place])).toEqual(['페르소나 빌더', '로어 빌더', '첫 메시지 스튜디오의 번역', '로어 분석'])
    })

    test('nothing chosen anywhere: exactly as before — whatever the app\'s lock says — and the request is not touched', () => {
        for (const lock of ['none', 'legacy', 'preset'] as const) {
            const choice = placeChoice('', '', presets, lock, legacy)
            expect(choice).toEqual({ kind: 'as-before', id: '', name: AS_BEFORE_NAME, from: 'none' })
            expect(placeTarget(choice)).toBeNull()
            expect(placeRefusal(choice)).toBe('')
            expect(placeLine(choice)).toBe('쓰는 모델: 전과 같이 열려 있는 채팅의 주 모델 — AI 도우미 모델을 아직 고르지 않았습니다.')
        }
    })

    test('the AI helper default is followed when the screen has no choice of its own', () => {
        const preset = placeChoice('p-cheap', '', presets, 'none', legacy)
        expect(preset).toEqual({ kind: 'preset', id: 'p-cheap', name: '싼 프리셋', from: 'default' })
        expect(placeTarget(preset)).toEqual({ target: { useModelPreset: true, subUseModelPreset: true, modelBinding: { main: 'p-cheap', sub: 'p-cheap', separateAux: false, aux: {} } }, mode: 'submodel' })
        expect(placeLine(preset)).toBe('쓰는 모델: 싼 프리셋 (AI 도우미 기본값)')
        const sub = placeChoice('@legacy', '', presets, 'none', legacy)
        expect(sub).toEqual({ kind: 'legacy', id: '@legacy', name: SUB, from: 'default' })
        expect(placeTarget(sub)).toEqual({ target: { useModelPreset: false, subUseModelPreset: false }, mode: 'submodel' })
        expect(placeLine(sub)).toBe(`쓰는 모델: ${SUB} (AI 도우미 기본값)`)
    })

    test('the screen\'s own choice wins over the default: a preset, the old-way sub model, the old-way main model (asked for as the main kind)', () => {
        expect(placeChoice('@legacy', 'p-other', presets, 'none', legacy)).toEqual({ kind: 'preset', id: 'p-other', name: '(이름 없는 프리셋)', from: 'here' })
        const main = placeChoice('p-cheap', '@legacy-main', presets, 'none', legacy)
        expect(main).toEqual({ kind: 'legacy-main', id: '@legacy-main', name: MAIN, from: 'here' })
        expect(placeTarget(main)).toEqual({ target: { useModelPreset: false, subUseModelPreset: false }, mode: 'model' })
        expect(placeLine(main)).toBe(`쓰는 모델: ${MAIN}`)
    })

    test('"전과 같이" on the screen: as before even though a default is set; it cannot be the default itself', () => {
        const choice = placeChoice('p-cheap', HELPER_AS_BEFORE, presets, 'none', legacy)
        expect(choice).toEqual({ kind: 'as-before', id: '@as-before', name: '전과 같이 (열려 있는 채팅의 주 모델)', from: 'here' })
        expect(placeTarget(choice)).toBeNull()
        expect(placeLine(choice)).toBe('쓰는 모델: 전과 같이 열려 있는 채팅의 주 모델')
        expect(placeChoice(HELPER_AS_BEFORE, '', presets, 'none', legacy).from).toBe('none')
    })

    test('a chosen model that cannot be used any more is not replaced by another one: nothing is sent, and it says which choice it was', () => {
        const here = placeChoice('p-cheap', 'p-deleted', presets, 'none', legacy)
        expect(here).toEqual({ kind: 'gone', id: '', name: '', from: 'here' })
        expect(placeTarget(here)).toBeNull()
        expect(placeRefusal(here)).toBe(PLACE_MODEL_GONE)
        expect(placeLine(here)).toBe(PLACE_MODEL_GONE)
        const byDefault = placeChoice('p-deleted', '', presets, 'none', legacy)
        expect(byDefault).toEqual({ kind: 'gone', id: '', name: '', from: 'default' })
        expect(placeRefusal(byDefault)).toBe(PLACE_DEFAULT_GONE)
        // fixed to presets: the old way cannot be used
        expect(placeChoice('', '@legacy', presets, 'preset', legacy).kind).toBe('gone')
        expect(PLACE_MODEL_GONE).toContain('다시 골라 주세요')
        expect(PLACE_DEFAULT_GONE).toContain('간편 모드 설정의 AI 도우미 모델')
    })

    test('fixed to the old way: a preset kept from before is not used; it goes to the old-way sub model and says so. The two old-way models can be chosen', () => {
        const kept = placeChoice('p-cheap', '', presets, 'legacy', legacy)
        expect(kept).toEqual({ kind: 'legacy', id: '@legacy', name: SUB, from: 'lock' })
        expect(placeLine(kept)).toBe(`쓰는 모델: ${SUB} — 앱이 "레거시 모델 모드 고정"이라 모델 프리셋을 쓰지 않습니다.`)
        expect(placeChoice('p-cheap', '@legacy-main', presets, 'legacy', legacy)).toEqual({ kind: 'legacy-main', id: '@legacy-main', name: MAIN, from: 'here' })
    })

    test('the choices of a screen\'s picker: the default first (saying what it comes to), the presets, the two old-way models, and "전과 같이" last', () => {
        const none = placeChoice('', '', presets, 'none', legacy)
        expect(placeOptions(presets, 'none', none, legacy)).toEqual([
            { value: '', label: 'AI 도우미 기본값 (아직 고르지 않음 → 전과 같이 주 모델)' },
            { value: 'p-cheap', label: '싼 프리셋' }, { value: 'p-other', label: '(이름 없는 프리셋)' },
            { value: '@legacy', label: SUB }, { value: '@legacy-main', label: MAIN },
            { value: '@as-before', label: '전과 같이 (열려 있는 채팅의 주 모델)' },
        ])
        expect(placeOptions(presets, 'none', placeChoice('p-cheap', '', presets, 'none', legacy), legacy)[0]).toEqual({ value: '', label: 'AI 도우미 기본값: 싼 프리셋' })
        expect(placeOptions(presets, 'none', placeChoice('p-deleted', '', presets, 'none', legacy), legacy)[0]).toEqual({ value: '', label: 'AI 도우미 기본값 (지금은 쓸 수 없음)' })
        // fixed to the old way: no presets. Fixed to presets: no old-way models.
        expect(placeOptions(presets, 'legacy', placeChoice('@legacy', '', presets, 'legacy', legacy), legacy).map((option) => option.value)).toEqual(['', '@legacy', '@legacy-main', '@as-before'])
        expect(placeOptions(presets, 'preset', none, legacy).map((option) => option.value)).toEqual(['', 'p-cheap', 'p-other', '@as-before'])
    })

    test('what is kept for the screens is read carefully: the four known screens, short texts only', () => {
        expect(cleanHelperPlaces(undefined)).toEqual({ persona: '', lore: '', firstMessage: '', loreAnalysis: '' })
        expect(cleanHelperPlaces('x')).toEqual({ persona: '', lore: '', firstMessage: '', loreAnalysis: '' })
        expect(cleanHelperPlaces({ persona: 'p-cheap', lore: 5, firstMessage: '@as-before', loreAnalysis: 'x'.repeat(201), other: 'y' })).toEqual({ persona: 'p-cheap', lore: '', firstMessage: '@as-before', loreAnalysis: '' })
    })
})

