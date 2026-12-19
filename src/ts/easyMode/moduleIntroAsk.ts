// 방주: 모듈의 소개글을 모델에게 부탁한다(이름 번역이 쓰는 길과 같다).
// 어느 모델로 가는지는 사용자가 고른 "AI 도우미 모델"이 정한다(helperModel.ts). 고르지 않았으면 보내지 않는다.
// 모델 프리셋과 키는 앱의 것이 그대로 쓰인다.
// 모델에 가는 글은 moduleIntro.ts 가 만드는 것뿐이다. 여기서는 아무것도 더하지 않고, 답을 어디에도 적지 않는다.
import { requestChatData } from 'src/ts/process/request/request'
import { introMessages, readIntroAnswer, type IntroMessage } from './moduleIntro'
import { helperForRequest } from './helperModelNow'
import { ONLY_THOUGHTS, stripThoughts } from './helperAnswer'

/** `text` is the introduction when `ok`; otherwise `error` says why none came. */
export interface IntroOutcome { ok: boolean; text: string; error: string }

/** Sends exactly the given messages to the chosen AI helper model and returns its answer as text. Never throws. */
export async function askSubModel(messages: readonly IntroMessage[], signal?: AbortSignal): Promise<IntroOutcome> {
    try {
        // Which model: the one the user chose, whatever chat happens to be open. Nothing chosen: nothing is sent.
        const helper = helperForRequest()
        if (!helper.target) return { ok: false, text: '', error: helper.refusal }
        const answer = await requestChatData({
            modelBindingTarget: helper.target,
            formated: messages.map((message) => ({ role: message.role, content: message.content })),
            bias: {},
            useStreaming: false,
            noMultiGen: true,
            tools: [],
        }, helper.mode, signal)
        if (answer.type !== 'success') return { ok: false, text: '', error: typeof answer.result === 'string' && answer.result ? answer.result : '모델이 답하지 않았습니다' }
        // The model's thoughts (<Thoughts>…</Thoughts>) are not part of the answer.
        const stripped = stripThoughts(answer.result)
        const text = readIntroAnswer(stripped.text)
        return text ? { ok: true, text, error: '' } : { ok: false, text: '', error: stripped.hadThoughts ? ONLY_THOUGHTS : '모델이 빈 답을 보냈습니다' }
    } catch (error) {
        return { ok: false, text: '', error: error instanceof Error ? error.message : String(error) }
    }
}

/** Asks the sub model for an introduction of the module. `namesOnly`: the content of its entries is not sent, only their names. Never throws. */
export function askModuleIntro(module: object, signal?: AbortSignal, namesOnly = false): Promise<IntroOutcome> {
    return askSubModel(introMessages(module, namesOnly), signal)
}
