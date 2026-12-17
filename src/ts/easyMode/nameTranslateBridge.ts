// 방주: 보관함 화면이 부탁한 이름 번역을, 열려 있는 앱이 보조 모델로 해 준다.
// 보관함 화면은 앱을 불러오지 않아서 모델을 부를 수 없다. 같은 브라우저의 다른 탭에 열려 있는 앱이 대신 부른다
// (BroadcastChannel 'bangju-translate'). 앱에 설정된 보조 모델과 키가 그대로 쓰이므로, 앱이 지원하는 모델이면 다 된다.
//   화면 → { type: 'ask', id }                 : 번역해 줄 앱이 있나?
//   앱   → { type: 'here', id, tab }           : 여기 있다 (자료를 다 읽은 앱만 답한다)
//   화면 → { type: 'go', id, tab, names }      : 그 앱에게 이름 목록을 준다
//   앱   → { type: 'part', id, at, names, done, total }  한 묶음씩, 끝나면 { type: 'done', id, unread }, 실패하면 { type: 'failed', id, error }
//   화면 → { type: 'stop', id }                : 그만
//   화면 → { type: 'saved' }                   : 번역 이름을 적었다 (간편 홈이 다시 받아 온다)
// 모델에 가는 글은 nameTranslate.ts 의 승인받은 글과 이름 목록뿐이다. 여기서는 아무것도 적지 않는다.
import { requestChatData } from 'src/ts/process/request/request'
import { DBState } from 'src/ts/stores.svelte'
import { translateNames, type NameMessage } from './nameTranslate'
import { loadTranslatedNames } from './translatedNames'
import { helperForRequest } from './helperModelNow'

const CHANNEL = 'bangju-translate'
const MAX_NAMES = 400
let started = false

function ready(): boolean {
    try {
        return Array.isArray(DBState?.db?.characters)
    } catch {
        return false
    }
}

/** Sends one batch to the chosen AI helper model and returns its text. Throws with the reason when it fails. */
async function askSubModel(messages: NameMessage[], signal: AbortSignal): Promise<string> {
    // Which model: the AI helper model the user chose in the app (helperModel.ts). Nothing chosen: nothing is sent.
    const helper = helperForRequest()
    if (!helper.target) throw new Error(helper.refusal)
    const answer = await requestChatData({
        modelBindingTarget: helper.target,
        formated: messages.map((message) => ({ role: message.role, content: message.content })),
        bias: {},
        useStreaming: false,
        noMultiGen: true,
        tools: [],
    }, 'submodel', signal)
    if (answer.type === 'success') return answer.result
    throw new Error(typeof answer.result === 'string' && answer.result ? answer.result : '모델이 답하지 않았습니다')
}

export function startNameTranslateBridge(): void {
    if (started || typeof BroadcastChannel === 'undefined') return
    started = true
    const channel = new BroadcastChannel(CHANNEL)
    const tab = Math.random().toString(36).slice(2) + Date.now().toString(36)
    const running = new Map<string, AbortController>()
    channel.addEventListener('message', (event) => {
        const message = event.data as { type?: string; id?: string; tab?: string; names?: unknown } | null
        if (!message || typeof message !== 'object') return
        if (message.type === 'saved') {
            void loadTranslatedNames((DBState?.db?.characters ?? []).map((character) => character?.chaId).filter((id): id is string => typeof id === 'string'), true)
            return
        }
        if (typeof message.id !== 'string') return
        const id = message.id
        if (message.type === 'ask') {
            if (ready()) channel.postMessage({ type: 'here', id, tab })
            return
        }
        if (message.type === 'stop') {
            running.get(id)?.abort()
            return
        }
        if (message.type !== 'go' || message.tab !== tab || running.has(id)) return
        const names = Array.isArray(message.names) ? message.names.filter((name): name is string => typeof name === 'string' && name.trim().length > 0).slice(0, MAX_NAMES) : []
        if (!names.length) {
            channel.postMessage({ type: 'failed', id, error: '번역할 이름이 없습니다' })
            return
        }
        const stopper = new AbortController()
        running.set(id, stopper)
        translateNames(names, (messages) => askSubModel(messages, stopper.signal), (at, part, done, total) => {
            channel.postMessage({ type: 'part', id, at, names: part, done, total })
        }).then((result) => {
            channel.postMessage({ type: 'done', id, unread: result.unread })
        }).catch((error) => {
            channel.postMessage({ type: 'failed', id, error: stopper.signal.aborted ? '그만두었습니다' : String(error?.message || error) })
        }).finally(() => running.delete(id))
    })
}
