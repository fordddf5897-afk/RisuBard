// 방주: 지금 AI 도우미가 쓸 모델(앱의 자료와 이 기기의 설정을 읽는다). 규칙은 helperModel.ts에 있다.
import { DBState } from 'src/ts/stores.svelte'
import type { ModelBindingTarget } from 'src/ts/process/request/modelPresetBinding'
import { easyHelper, easyPrefs } from './state.svelte'
import { helperChoice, helperOptions, helperRefusal, helperTarget, type HelperChoice, type HelperOption, type ModelLock, type PresetLike } from './helperModel'

const presetsNow = (): PresetLike[] => (DBState.db?.modelPresets ?? []) as PresetLike[]
export const lockNow = (): ModelLock => {
    const lock = DBState.db?.nodeOnlyModelModeLock
    return lock === 'legacy' || lock === 'preset' ? lock : 'none'
}

/** The default alone (what the on-the-spot picker shows as "기본값: …"). */
export const helperDefaultNow = (): HelperChoice => helperChoice(easyPrefs.helperModel, '', presetsNow(), lockNow())
/** What a request sent now would use. */
export const helperNow = (): HelperChoice => helperChoice(easyPrefs.helperModel, easyHelper.here, presetsNow(), lockNow())
/** The choices of the picker of the default (`here` false) or of the on-the-spot picker. */
export const helperOptionsNow = (here: boolean): HelperOption[] => helperOptions(presetsNow(), lockNow(), here ? helperDefaultNow() : null)

/** For a request: the target to hand to the app, or the reason nothing is sent. */
export function helperForRequest(): { target: ModelBindingTarget; refusal: '' } | { target: null; refusal: string } {
    const choice = helperNow()
    const target = helperTarget(choice)
    return target ? { target, refusal: '' } : { target: null, refusal: helperRefusal(choice) }
}
