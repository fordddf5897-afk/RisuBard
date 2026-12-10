// 방주: 챗봇(작품)의 한 줄 소개와 등장인물을 앱의 보조 모델에게 부탁한다(모듈 소개글, 이름 번역과 같은 길).
// 모델에 가는 글은 botIntro.ts 가 만드는 것뿐이다. 여기서는 아무것도 더하지 않고, 답을 어디에도 적지 않는다.
import { castMessages, lineMessages, readCastAnswer, readLineAnswer, type CastPerson } from './botIntro'
import { askSubModel } from './moduleIntroAsk'

export interface LineOutcome { ok: boolean; text: string; error: string }
export interface CastOutcome { ok: boolean; people: CastPerson[]; error: string }

/** Asks the sub model for a one-line introduction of the bot. Never throws. */
export async function askBotLine(bot: object, signal?: AbortSignal): Promise<LineOutcome> {
    const answer = await askSubModel(lineMessages(bot), signal)
    if (!answer.ok) return { ok: false, text: '', error: answer.error }
    const line = readLineAnswer(answer.text)
    return line ? { ok: true, text: line, error: '' } : { ok: false, text: '', error: '모델의 답에서 소개를 읽지 못했습니다' }
}

/** Asks the sub model for the cast of the bot. `namesOnly`: only the names of its lore entries are sent. Never throws. */
export async function askBotCast(bot: object, signal?: AbortSignal, namesOnly = false): Promise<CastOutcome> {
    const messages = castMessages(bot, namesOnly)
    if (!messages) return { ok: false, people: [], error: '보낼 것이 없습니다' }
    const answer = await askSubModel(messages, signal)
    if (!answer.ok) return { ok: false, people: [], error: answer.error }
    const people = readCastAnswer(answer.text)
    return people.length ? { ok: true, people, error: '' } : { ok: false, people: [], error: '모델의 답에서 등장인물을 읽지 못했습니다' }
}
