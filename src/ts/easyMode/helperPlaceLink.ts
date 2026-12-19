// 방주(g37): RisuBard의 화면들(페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오 · 로어 분석)과 방주의 "지금 고른 모델" 사이의 이음매.
//
// 왜 따로 있나: 그 화면들이 방주의 파일을 불러오게 되었는데(helperPlaces.ts, EasyHelperPlace.svelte), 그 화면들 가운데에는
// 앱의 큰 부분(src/ts/stores.svelte 등)을 일부러 불러오지 않는 것이 있다(첫 메시지 스튜디오). "지금 고른 모델"을 아는 데에는
// 앱의 자료(모델 프리셋 목록, 모델 모드 고정, 레거시 모델)와 이 기기의 설정이 필요하고, 그것을 읽는 파일은 그 큰 부분을
// 끌어온다. 그래서 화면 쪽은 **아무것도 끌어오지 않는 이 파일**만 보고, 실제로 아는 쪽(helperPlacesNow.ts)이 앱이 뜰 때
// 여기에 제 길을 걸어 둔다(EasyModeShell.svelte가 불러온다. 앱은 그 파일을 언제나 불러온다).
// 길이 걸려 있지 않으면(RisuBard의 단위 시험, 또는 뭔가 잘못되어 방주가 뜨지 않았을 때) 화면은 전과 똑같이 움직인다:
// 요청은 손대지 않고 넘어가고, 고르는 칸은 그려지지 않는다.
import type { HelperOption, HelperPlace, PlaceChoice } from './helperModel'

export interface PlaceLink {
    /** What a request of that screen would use now. */
    now(place: HelperPlace): PlaceChoice
    /** The choices of a screen's picker. */
    options(): HelperOption[]
    /** What is kept as chosen on that screen ('' = follow the AI helper default). */
    chosen(place: HelperPlace): string
    /** Keeps a choice for that screen (on this device). */
    choose(place: HelperPlace, id: string): void
}

let link: PlaceLink | null = null
export function setPlaceLink(next: PlaceLink | null): void { link = next }
export function placeLink(): PlaceLink | null { return link }
