// 방주: 채팅에 든 값의 이름을 서버에 묻는다(읽기만 하는 길, 값은 오지 않는다). 규칙은 statusVars.ts에 있다.
import { forageStorage } from 'src/ts/globalApi.svelte'
import { readChatVarsAnswer, type ChatVarsAnswer } from './statusVars'

export type ChatVarsOutcome = { ok: true; answer: ChatVarsAnswer } | { ok: false; reason: string }

export async function askChatVars(): Promise<ChatVarsOutcome> {
    try {
        const response = await fetch('/api/bangju/chat-vars', { headers: { 'risu-auth': await forageStorage.createAuth() }, cache: 'no-store' })
        const body = await response.json().catch(() => null) as { error?: unknown } | null
        if (!response.ok) return { ok: false, reason: typeof body?.error === 'string' && body.error ? body.error : `서버가 ${response.status}로 답했습니다.` }
        const answer = readChatVarsAnswer(body)
        return answer ? { ok: true, answer } : { ok: false, reason: '서버의 답을 읽지 못했습니다.' }
    } catch {
        return { ok: false, reason: '서버에 닿지 못했습니다.' }
    }
}
