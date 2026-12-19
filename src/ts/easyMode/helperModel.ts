// 방주: "AI 도우미"에 쓸 모델을 정하는 규칙. AI 도우미 = 방주가 모델에게 따로 부탁하는 일
// (모듈의 AI 소개글, 챗봇의 한 줄 소개·등장인물, 보관함의 이름 번역).
//
// 왜 따로 정하나: RisuBard는 채팅마다 메인·보조 모델을 묶는다. 방주의 이 일들은 어느 채팅의 일도 아닌데, 따로 말해 주지
// 않으면 요청이 "마침 선택돼 있던 채팅"의 보조 모델을 따라가서, 그 채팅에 보조 모델이 안 묶여 있으면 막혔다.
// 그래서 방주가 쓸 모델을 사용자가 직접 고르게 한다.
//   · 기본값: 간편 설정에서 고른다(이 기기에 기억한다).
//   · 그 자리에서 바꾸기: AI 소개 상자의 맨 앞에서 고른다(결과가 마음에 안 들 때 다른 모델로. 앱을 새로 열면 기본값으로 돌아간다).
//   · 아무것도 고르지 않았으면 보내지 않는다. 방주가 알아서 다른 모델을 골라 보내는 일은 없다.
// 모델 프리셋과 API 키는 RisuBard의 것을 그대로 쓴다. 여기서는 "어느 프리셋으로 보낼지"만 정한다.
import type { ModelBindingTarget } from 'src/ts/process/request/modelPresetBinding'

/** The choice "the app's own sub model, set the old way" (for apps that do not use model presets). */
export const HELPER_LEGACY = '@legacy'
/** The choice "the app's own main model, set the old way" (g36: so that a model a plugin provides as the main one can be used too). */
export const HELPER_LEGACY_MAIN = '@legacy-main'
/** What the app's old-way settings point at now, by the name the app shows ('' when not known). Shown beside the two old-way choices. */
export interface LegacyNames { main: string; sub: string }

export interface PresetLike { id: string; name?: string }
/** RisuBard's "모델 모드 설정": every chat fixed to the old way, to presets, or free. */
export type ModelLock = 'none' | 'legacy' | 'preset'

export interface HelperChoice {
    kind: 'preset' | 'legacy' | 'legacy-main' | 'none'
    /** The preset's id, HELPER_LEGACY, HELPER_LEGACY_MAIN, or '' */
    id: string
    name: string
    /** Chosen on the spot, taken from the default, forced by the app's lock, or not chosen at all. */
    from: 'here' | 'default' | 'lock' | 'none'
    /** A preset was chosen but it is no longer there (deleted or renamed away). */
    gone: boolean
}

export const LEGACY_NAME = '앱의 보조 모델 (레거시 설정)'
export const LEGACY_MAIN_NAME = '앱의 주 모델 (레거시 설정)'
const NONE: HelperChoice = { kind: 'none', id: '', name: '', from: 'none', gone: false }
const presetName = (preset: PresetLike) => (preset.name ?? '').trim() || '(이름 없는 프리셋)'
/** "앱의 보조 모델 (레거시 설정) · [PM] gemini-3.8-flash": the choice, and which model it means now (left out when not known). */
export function legacyName(kind: 'legacy' | 'legacy-main', legacy?: LegacyNames): string {
    const model = ((kind === 'legacy' ? legacy?.sub : legacy?.main) ?? '').trim()
    return (kind === 'legacy' ? LEGACY_NAME : LEGACY_MAIN_NAME) + (model ? ` · ${model}` : '')
}
const legacyKind = (id: string): 'legacy' | 'legacy-main' | '' => (id === HELPER_LEGACY ? 'legacy' : id === HELPER_LEGACY_MAIN ? 'legacy-main' : '')

/** Which model an AI helper request goes to. `hereId`: chosen on the spot ('' = follow the default). `legacy`: what the old-way settings point at (for the names). */
export function helperChoice(defaultId: string, hereId: string, presets: readonly PresetLike[], lock: ModelLock, legacy?: LegacyNames): HelperChoice {
    const picked = hereId || defaultId
    const from = hereId ? 'here' : 'default'
    const old = legacyKind(picked)
    if (lock === 'legacy') {
        // The app is fixed to the old way: presets are not used at all. One of the two old-way models can still be chosen;
        // anything else (a preset, or nothing) goes to the old-way sub model, as before.
        if (old) return { kind: old, id: picked, name: legacyName(old, legacy), from, gone: false }
        return { kind: 'legacy', id: HELPER_LEGACY, name: legacyName('legacy', legacy), from: 'lock', gone: false }
    }
    if (!picked) return NONE
    if (old) {
        // Fixed to presets: the old way cannot be used.
        return lock === 'preset' ? { ...NONE, gone: true } : { kind: old, id: picked, name: legacyName(old, legacy), from, gone: false }
    }
    const preset = presets.find((item) => item.id === picked)
    return preset ? { kind: 'preset', id: preset.id, name: presetName(preset), from, gone: false } : { ...NONE, gone: true }
}

/** What is handed to the app's request so that it uses exactly the chosen model, whatever chat is open. null: nothing chosen. */
export function helperTarget(choice: HelperChoice): ModelBindingTarget | null {
    if (choice.kind === 'preset') {
        return { useModelPreset: true, subUseModelPreset: true, modelBinding: { main: choice.id, sub: choice.id, separateAux: false, aux: {} } }
    }
    if (choice.kind === 'legacy' || choice.kind === 'legacy-main') return { useModelPreset: false, subUseModelPreset: false }
    return null
}

/** Which of the app's two request kinds carries it: the old-way main model is asked for as 'model', everything else as 'submodel'. */
export function helperMode(choice: HelperChoice): 'model' | 'submodel' {
    return choice.kind === 'legacy-main' ? 'model' : 'submodel'
}

export interface HelperOption { value: string; label: string }

/** The choices of a picker. `followDefault`: the first line of the on-the-spot picker ("기본값: …"); null for the picker of the default itself. */
export function helperOptions(presets: readonly PresetLike[], lock: ModelLock, followDefault: HelperChoice | null, legacy?: LegacyNames): HelperOption[] {
    const first: HelperOption = followDefault
        ? { value: '', label: followDefault.kind === 'none' ? '기본값 (아직 고르지 않음)' : `기본값: ${followDefault.name}` }
        : { value: '', label: lock === 'legacy' ? `고르지 않음 (${LEGACY_NAME}로 보냄)` : '고르지 않음' }
    const options = [first]
    // Fixed to the old way: presets are not used, so they are not offered. Fixed to presets: the old way is not offered.
    if (lock !== 'legacy') options.push(...presets.map((preset) => ({ value: preset.id, label: presetName(preset) })))
    if (lock !== 'preset') {
        options.push({ value: HELPER_LEGACY, label: legacyName('legacy', legacy) })
        options.push({ value: HELPER_LEGACY_MAIN, label: legacyName('legacy-main', legacy) })
    }
    return options
}

export const HELPER_NEEDS_MODEL = 'AI 도우미에 쓸 모델을 고르지 않았습니다. 모델을 골라 주세요(간편 설정 → AI 도우미 모델, 또는 AI 소개 상자의 맨 앞).'
export const HELPER_MODEL_GONE = '골라 둔 모델 프리셋이 없어졌습니다. 다시 골라 주세요.'

/** Why nothing can be sent; '' when a model is chosen. */
export function helperRefusal(choice: HelperChoice): string {
    if (choice.kind !== 'none') return ''
    return choice.gone ? HELPER_MODEL_GONE : HELPER_NEEDS_MODEL
}

/** "쓰는 모델: …" */
export function helperLine(choice: HelperChoice): string {
    if (choice.kind === 'none') return choice.gone ? HELPER_MODEL_GONE : '쓰는 모델: 아직 고르지 않았습니다. 고르기 전에는 보내지 않습니다.'
    if (choice.from === 'lock') return `쓰는 모델: ${choice.name} — 앱이 "레거시 모델 모드 고정"이라 모델 프리셋을 쓰지 않습니다.`
    return `쓰는 모델: ${choice.name}${choice.from === 'default' ? ' (기본값)' : ''}`
}

export const cleanHelperId = (value: unknown): string => (typeof value === 'string' && value.length <= 200 ? value : '')

// ---- RisuBard의 화면들 (g37) ----
// RisuBard에는 모델에게 따로 부탁하는 화면이 넷 더 있다: 페르소나 빌더, 로어 빌더, 첫 메시지 스튜디오의 번역, 로어 분석.
// 넷 다 "열려 있는 채팅의 주 모델"로만 보내게 되어 있어서, 초안 하나 받는 데에도 가장 비싼 모델이 쓰였다(2026-12-19 사용자).
// 이 화면들도 AI 도우미 모델을 따르게 하고, 화면마다 따로 고를 수 있게 한다.
//   · 화면에서 고른 것이 있으면 그것(이 기기에 기억한다).
//   · 없으면 AI 도우미 기본값.
//   · 기본값도 없으면 **전과 똑같이** 보낸다(열려 있는 채팅의 주 모델). 방주의 제 일들은 "고르지 않으면 보내지 않는다"이지만,
//     이 화면들은 방주가 생기기 전부터 쓰이던 것이라 아무것도 고르지 않은 사람에게는 아무것도 달라지지 않아야 한다.
//   · 화면에서 "전과 같이"를 고를 수도 있다(기본값은 두고 이 화면만 전처럼).
//   · 골라 둔 모델을 쓸 수 없게 됐으면(프리셋이 지워짐 등) 보내지 않고 까닭을 말한다. 말없이 다른 모델로 보내지 않는다.
// 모델에 가는 글은 건드리지 않는다. 어느 모델이 받는지만 바뀐다.
export type HelperPlace = 'persona' | 'lore' | 'firstMessage' | 'loreAnalysis'
export const HELPER_PLACES: readonly HelperPlace[] = ['persona', 'lore', 'firstMessage', 'loreAnalysis']
export const HELPER_PLACE_NAMES: Record<HelperPlace, string> = {
    persona: '페르소나 빌더',
    lore: '로어 빌더',
    firstMessage: '첫 메시지 스튜디오의 번역',
    loreAnalysis: '로어 분석',
}
/** The choice "as this screen did before": the main model of the chat that is open. */
export const HELPER_AS_BEFORE = '@as-before'
export const AS_BEFORE_NAME = '전과 같이 (열려 있는 채팅의 주 모델)'

export interface PlaceChoice {
    /** 'as-before': the request is not touched at all. 'gone': a model was chosen but cannot be used now; nothing is sent. */
    kind: 'preset' | 'legacy' | 'legacy-main' | 'as-before' | 'gone'
    id: string
    name: string
    /** Chosen on this screen, taken from the AI helper default, forced by the app's lock, or nothing chosen anywhere. */
    from: 'here' | 'default' | 'lock' | 'none'
}

/** Which model a request of one of RisuBard's screens goes to. `placeId`: chosen on that screen ('' = follow the default). */
export function placeChoice(defaultId: string, placeId: string, presets: readonly PresetLike[], lock: ModelLock, legacy?: LegacyNames): PlaceChoice {
    if (placeId === HELPER_AS_BEFORE) return { kind: 'as-before', id: HELPER_AS_BEFORE, name: AS_BEFORE_NAME, from: 'here' }
    // (the default itself cannot be "as before": that is what no default means)
    const base = defaultId === HELPER_AS_BEFORE ? '' : defaultId
    // Nothing chosen anywhere: exactly as before, whatever the app's lock says.
    if (!placeId && !base) return { kind: 'as-before', id: '', name: AS_BEFORE_NAME, from: 'none' }
    const choice = helperChoice(base, placeId, presets, lock, legacy)
    if (choice.kind === 'none') return { kind: 'gone', id: '', name: '', from: placeId ? 'here' : 'default' }
    return { kind: choice.kind, id: choice.id, name: choice.name, from: choice.from === 'none' ? 'default' : choice.from }
}

/** What to hand to the app's request, and as which of its two kinds. null: the request is left as it is ('as-before') or not sent ('gone'). */
export function placeTarget(choice: PlaceChoice): { target: ModelBindingTarget; mode: 'model' | 'submodel' } | null {
    if (choice.kind === 'preset') {
        return { target: { useModelPreset: true, subUseModelPreset: true, modelBinding: { main: choice.id, sub: choice.id, separateAux: false, aux: {} } }, mode: 'submodel' }
    }
    if (choice.kind === 'legacy') return { target: { useModelPreset: false, subUseModelPreset: false }, mode: 'submodel' }
    if (choice.kind === 'legacy-main') return { target: { useModelPreset: false, subUseModelPreset: false }, mode: 'model' }
    return null
}

export const PLACE_MODEL_GONE = '이 화면에 골라 둔 모델을 지금은 쓸 수 없습니다(모델 프리셋이 지워졌거나 앱의 모델 모드 고정과 맞지 않습니다). 바로 위에서 다시 골라 주세요.'
export const PLACE_DEFAULT_GONE = 'AI 도우미 기본값으로 골라 둔 모델을 지금은 쓸 수 없습니다(모델 프리셋이 지워졌거나 앱의 모델 모드 고정과 맞지 않습니다). 바로 위에서 이 화면에 쓸 모델을 고르거나, 간편 모드 설정의 AI 도우미 모델을 다시 골라 주세요.'

/** Why nothing is sent; '' when the request goes out. */
export function placeRefusal(choice: PlaceChoice): string {
    if (choice.kind !== 'gone') return ''
    return choice.from === 'here' ? PLACE_MODEL_GONE : PLACE_DEFAULT_GONE
}

/** The choices of a screen's picker. `defaultChoice`: what the AI helper default comes to now (placeChoice with no placeId). */
export function placeOptions(presets: readonly PresetLike[], lock: ModelLock, defaultChoice: PlaceChoice, legacy?: LegacyNames): HelperOption[] {
    const first: HelperOption = {
        value: '',
        label: defaultChoice.from === 'none' ? 'AI 도우미 기본값 (아직 고르지 않음 → 전과 같이 주 모델)'
            : defaultChoice.kind === 'gone' ? 'AI 도우미 기본값 (지금은 쓸 수 없음)'
            : `AI 도우미 기본값: ${defaultChoice.name}`,
    }
    const options = [first]
    if (lock !== 'legacy') options.push(...presets.map((preset) => ({ value: preset.id, label: presetName(preset) })))
    if (lock !== 'preset') {
        options.push({ value: HELPER_LEGACY, label: legacyName('legacy', legacy) })
        options.push({ value: HELPER_LEGACY_MAIN, label: legacyName('legacy-main', legacy) })
    }
    options.push({ value: HELPER_AS_BEFORE, label: AS_BEFORE_NAME })
    return options
}

/** "쓰는 모델: …" under a screen's picker. */
export function placeLine(choice: PlaceChoice): string {
    if (choice.kind === 'gone') return placeRefusal(choice)
    if (choice.kind === 'as-before') return choice.from === 'none' ? '쓰는 모델: 전과 같이 열려 있는 채팅의 주 모델 — AI 도우미 모델을 아직 고르지 않았습니다.' : '쓰는 모델: 전과 같이 열려 있는 채팅의 주 모델'
    if (choice.from === 'lock') return `쓰는 모델: ${choice.name} — 앱이 "레거시 모델 모드 고정"이라 모델 프리셋을 쓰지 않습니다.`
    return `쓰는 모델: ${choice.name}${choice.from === 'default' ? ' (AI 도우미 기본값)' : ''}`
}

/** The kept choices of the screens, cleaned: the four known screens, each a short text ('' when missing or broken). */
export function cleanHelperPlaces(value: unknown): Record<HelperPlace, string> {
    const kept = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    return { persona: cleanHelperId(kept.persona), lore: cleanHelperId(kept.lore), firstMessage: cleanHelperId(kept.firstMessage), loreAnalysis: cleanHelperId(kept.loreAnalysis) }
}

