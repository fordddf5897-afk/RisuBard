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

export interface PresetLike { id: string; name?: string }
/** RisuBard's "모델 모드 설정": every chat fixed to the old way, to presets, or free. */
export type ModelLock = 'none' | 'legacy' | 'preset'

export interface HelperChoice {
    kind: 'preset' | 'legacy' | 'none'
    /** The preset's id, HELPER_LEGACY, or '' */
    id: string
    name: string
    /** Chosen on the spot, taken from the default, forced by the app's lock, or not chosen at all. */
    from: 'here' | 'default' | 'lock' | 'none'
    /** A preset was chosen but it is no longer there (deleted or renamed away). */
    gone: boolean
}

export const LEGACY_NAME = '앱의 보조 모델 (레거시 설정)'
const NONE: HelperChoice = { kind: 'none', id: '', name: '', from: 'none', gone: false }
const presetName = (preset: PresetLike) => (preset.name ?? '').trim() || '(이름 없는 프리셋)'

/** Which model an AI helper request goes to. `hereId`: chosen on the spot ('' = follow the default). */
export function helperChoice(defaultId: string, hereId: string, presets: readonly PresetLike[], lock: ModelLock): HelperChoice {
    // The app is fixed to the old way: presets are not used at all, whatever was chosen.
    if (lock === 'legacy') return { kind: 'legacy', id: HELPER_LEGACY, name: LEGACY_NAME, from: 'lock', gone: false }
    const picked = hereId || defaultId
    if (!picked) return NONE
    const from = hereId ? 'here' : 'default'
    if (picked === HELPER_LEGACY) {
        // Fixed to presets: the old way cannot be used.
        return lock === 'preset' ? { ...NONE, gone: true } : { kind: 'legacy', id: HELPER_LEGACY, name: LEGACY_NAME, from, gone: false }
    }
    const preset = presets.find((item) => item.id === picked)
    return preset ? { kind: 'preset', id: preset.id, name: presetName(preset), from, gone: false } : { ...NONE, gone: true }
}

/** What is handed to the app's request so that it uses exactly the chosen model, whatever chat is open. null: nothing chosen. */
export function helperTarget(choice: HelperChoice): ModelBindingTarget | null {
    if (choice.kind === 'preset') {
        return { useModelPreset: true, subUseModelPreset: true, modelBinding: { main: choice.id, sub: choice.id, separateAux: false, aux: {} } }
    }
    if (choice.kind === 'legacy') return { useModelPreset: false, subUseModelPreset: false }
    return null
}

export interface HelperOption { value: string; label: string }

/** The choices of a picker. `followDefault`: the first line of the on-the-spot picker ("기본값: …"); null for the picker of the default itself. */
export function helperOptions(presets: readonly PresetLike[], lock: ModelLock, followDefault: HelperChoice | null): HelperOption[] {
    const first: HelperOption = followDefault
        ? { value: '', label: followDefault.kind === 'none' ? '기본값 (아직 고르지 않음)' : `기본값: ${followDefault.name}` }
        : { value: '', label: '고르지 않음' }
    const options = [first, ...presets.map((preset) => ({ value: preset.id, label: presetName(preset) }))]
    if (lock !== 'preset') options.push({ value: HELPER_LEGACY, label: LEGACY_NAME })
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
