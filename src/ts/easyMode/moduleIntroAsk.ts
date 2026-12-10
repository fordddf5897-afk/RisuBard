// 방주: 모듈의 소개글을 앱의 보조 모델에게 부탁한다(이름 번역이 쓰는 길과 같다: 앱에 설정된 보조 모델과 키가 그대로 쓰인다).
// 모델에 가는 글은 moduleIntro.ts 가 만드는 것뿐이다. 여기서는 아무것도 더하지 않고, 답을 어디에도 적지 않는다.
import { requestChatData } from 'src/ts/process/request/request'
import { introMessages, readIntroAnswer, type IntroMessage } from './moduleIntro'

/** `text` is the introduction when `ok`; otherwise `error` says why none came. */
export interface IntroOutcome { ok: boolean; text: string; error: string }

/** Sends exactly the given messages to the app's sub model and returns its answer as text. Never throws. */
export async function askSubModel(messages: readonly IntroMessage[], signal?: AbortSignal): Promise<IntroOutcome> {
    try {
        const answer = await requestChatData({
            formated: messages.map((message) => ({ role: message.role, content: message.content })),
            bias: {},
            useStreaming: false,
            noMultiGen: true,
            tools: [],
        }, 'submodel', signal)
        if (answer.type !== 'success') return { ok: false, text: '', error: typeof answer.result === 'string' && answer.result ? answer.result : '모델이 답하지 않았습니다' }
        const text = readIntroAnswer(answer.result)
        return text ? { ok: true, text, error: '' } : { ok: false, text: '', error: '모델이 빈 답을 보냈습니다' }
    } catch (error) {
        return { ok: false, text: '', error: error instanceof Error ? error.message : String(error) }
    }
}

/** Asks the sub model for an introduction of the module. `namesOnly`: the content of its entries is not sent, only their names. Never throws. */
export function askModuleIntro(module: object, signal?: AbortSignal, namesOnly = false): Promise<IntroOutcome> {
    return askSubModel(introMessages(module, namesOnly), signal)
}
