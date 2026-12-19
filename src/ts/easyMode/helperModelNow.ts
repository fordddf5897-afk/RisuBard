// 방주: 지금 AI 도우미가 쓸 모델(앱의 자료와 이 기기의 설정을 읽는다). 규칙은 helperModel.ts에 있다.
import { DBState } from 'src/ts/stores.svelte'
import type { ModelBindingTarget } from 'src/ts/process/request/modelPresetBinding'
import { easyHelper, easyPrefs } from './state.svelte'
import { getModelInfo } from 'src/ts/model/modellist'
import { helperChoice, helperMode, helperOptions, helperRefusal, helperTarget, placeChoice, placeOptions, type HelperChoice, type HelperOption, type HelperPlace, type LegacyNames, type ModelLock, type PlaceChoice, type PresetLike } from './helperModel'

const presetsNow = (): PresetLike[] => (DBState.db?.modelPresets ?? []) as PresetLike[]
export const lockNow = (): ModelLock => {
    const lock = DBState.db?.nodeOnlyModelModeLock
    return lock === 'legacy' || lock === 'preset' ? lock : 'none'
}

/** The names of the models the app's old-way settings point at now (as the app's own model list shows them). */
const modelName = (id: unknown): string => {
    if (typeof id !== 'string' || !id) return ''
    // (a model a plugin provides is known by its name once the plugin is up; until then its id is shown without the app's prefix)
    try { const info = getModelInfo(id); return (info?.fullName || info?.name || id).replace(/^pluginmodel:::/, '').trim() } catch { return id.replace(/^pluginmodel:::/, '') }
}
export const legacyNow = (): LegacyNames => ({ main: modelName(DBState.db?.aiModel), sub: modelName(DBState.db?.subModel) })

/** The default alone (what the on-the-spot picker shows as "기본값: …"). */
export const helperDefaultNow = (): HelperChoice => helperChoice(easyPrefs.helperModel, '', presetsNow(), lockNow(), legacyNow())
/** What a request sent now would use. `here`: chosen for this one request (the name-translation window); left out, the on-the-spot choice of the app. */
export const helperNow = (here: string = easyHelper.here): HelperChoice => helperChoice(easyPrefs.helperModel, here, presetsNow(), lockNow(), legacyNow())
/** The choices of the picker of the default (`here` false) or of the on-the-spot picker. */
export const helperOptionsNow = (here: boolean): HelperOption[] => helperOptions(presetsNow(), lockNow(), here ? helperDefaultNow() : null, legacyNow())

/** For a request: the target and the request kind to hand to the app, or the reason nothing is sent. `here`: see helperNow. */
export function helperForRequest(here?: string): { target: ModelBindingTarget; mode: 'model' | 'submodel'; refusal: '' } | { target: null; mode: 'submodel'; refusal: string } {
    const choice = here === undefined ? helperNow() : helperNow(here)
    const target = helperTarget(choice)
    return target ? { target, mode: helperMode(choice), refusal: '' } : { target: null, mode: 'submodel', refusal: helperRefusal(choice) }
}

// ---- RisuBard's own screens (g37): see helperModel.ts ----
/** What a request of that screen would use now. */
export const placeNow = (place: HelperPlace): PlaceChoice => placeChoice(easyPrefs.helperModel, easyPrefs.helperAt?.[place] ?? '', presetsNow(), lockNow(), legacyNow())
/** What the AI helper default comes to for these screens (the first line of their pickers). */
export const placeDefaultNow = (): PlaceChoice => placeChoice(easyPrefs.helperModel, '', presetsNow(), lockNow(), legacyNow())
export const placeOptionsNow = (): HelperOption[] => placeOptions(presetsNow(), lockNow(), placeDefaultNow(), legacyNow())

