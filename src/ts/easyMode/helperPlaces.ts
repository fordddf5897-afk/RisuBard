// 방주(g37): RisuBard의 네 화면(페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오의 번역 · 로어 분석)이 모델에게 보내는 요청을
// 사용자가 고른 모델로 보낸다. 규칙은 helperModel.ts의 "RisuBard의 화면들"에 있다.
//
// 그 화면들은 RisuBard의 requestChatData를 부른다. 연결은 한 줄이다: 그 화면이 requestChatData를 가져오는 줄을
// 이 파일의 것으로 바꾼다(이름은 그대로 requestChatData). 여기의 것은 같은 모양의 함수이고, 하는 일은 셋뿐이다.
//   1) 아무것도 고르지 않았거나 "전과 같이"를 골랐으면 — 받은 것을 **그대로** RisuBard의 것에 넘긴다. 아무것도 달라지지 않는다.
//   2) 모델을 골랐으면 — 요청에 "이 모델로"(modelBindingTarget)만 얹고, 요청의 종류(주/보조)를 그에 맞춰 넘긴다.
//      모델에 가는 글(formated)과 나머지는 손대지 않는다. 그리고 받은 답에서 모델의 생각(<Thoughts>…</Thoughts>)을 걷어낸다
//      (방주의 다른 AI 도우미 일들과 같게: helperAnswer.ts. 이 화면들은 답의 글을 그대로 초안·번역·분석으로 쓴다).
//   3) 골라 둔 모델을 쓸 수 없으면 — 보내지 않고, RisuBard의 "실패" 답으로 까닭을 돌려준다(화면이 그 글을 보여 준다).
// 방주 쪽에서 무엇이든 잘못되면(설정을 읽다 오류 등) 1)로 간다: 이 화면들이 방주 때문에 멈추는 일은 없어야 한다.
// "지금 고른 모델"은 helperPlaceLink.ts를 통해서 안다(이 파일이 앱의 큰 부분을 끌어오지 않게: 까닭은 그 파일에).
import { requestChatData as appRequestChatData } from 'src/ts/process/request/request'
import { placeRefusal, placeTarget, type HelperPlace, type PlaceChoice } from './helperModel'
import { placeLink } from './helperPlaceLink'
import { stripThoughts } from './helperAnswer'

type AppRequest = typeof appRequestChatData

/** The app's request function for one of the screens: same arguments, same kind of answer. */
export function requestAt(place: HelperPlace): AppRequest {
    return async (arg, model, abortSignal) => {
        let choice: PlaceChoice | null = null
        try {
            choice = placeLink()?.now(place) ?? null
        } catch {
            choice = null
        }
        if (!choice || choice.kind === 'as-before') return appRequestChatData(arg, model, abortSignal)
        const sending = placeTarget(choice)
        if (!sending) return { type: 'fail', noRetry: true, result: placeRefusal(choice) }
        const response = await appRequestChatData({ ...arg, modelBindingTarget: sending.target }, sending.mode, abortSignal)
        if (response.type === 'success' && typeof response.result === 'string') {
            const stripped = stripThoughts(response.result)
            if (stripped.hadThoughts) return { ...response, result: stripped.text }
        }
        return response
    }
}

// One for each screen, by the name the screen imports it under.
export const requestChatDataAtPersona: AppRequest = requestAt('persona')
export const requestChatDataAtLore: AppRequest = requestAt('lore')
export const requestChatDataAtFirstMessage: AppRequest = requestAt('firstMessage')
export const requestChatDataAtLoreAnalysis: AppRequest = requestAt('loreAnalysis')
