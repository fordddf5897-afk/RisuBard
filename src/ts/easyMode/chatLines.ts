// 방주: 작품 화면의 "대화 기록" — 대화마다 마지막 메시지 한 줄.
//
// 예전에는 대화마다 RisuBard의 /api/chat-preview를 한 번씩 묻고, **전부** 올 때까지 대화 기록과 "이어하기" 버튼을 보여 주지
// 않았다. 그 길은 서버의 색인에서 바로 읽지 못하는 대화를 만나면 저장 자료 전체를 다시 풀어 읽는다(사용자의 NAS에서
// 3.1~3.3초, 2026-12-18에 잼). 메시지가 없는 대화 하나 때문에 화면 전체가 3~5초 늦게 떴다.
//
// 지금은 (1) 앱이 이미 내용을 들고 있는 대화는 바로 그리고, (2) 나머지는 방주의 길(/api/bangju/chat-lines)에 한 번 묻는다.
// 그 길은 색인에 있는 대화의 끝만 읽고, 못 읽은 것은 못 읽었다고만 답한다. 여기는 그 답으로 "무엇을 할지"를 정하는 규칙이다.
// 서버 쪽은 server/node/bangju/chat-lines-routes.cjs.

export interface ChatLine {
    role: 'user' | 'char'
    data: string
    time: number
}

export type ChatLineState =
    | { state: 'last'; last: ChatLine }
    | { state: 'empty'; noFiles: boolean }
    | { state: 'unread'; why: string }

export interface ChatLinesAnswer {
    /** The server knows this work (it is in the server's list). */
    known: boolean
    /** How many chats the server's list has for it. */
    listed: number
    /** The list was longer than what the server read. */
    more: boolean
    chats: Map<string, ChatLineState>
}

/** The server's answer; null when it is not usable (an older server, the server not ready, or an answer of another shape). */
export function readChatLinesAnswer(body: unknown): ChatLinesAnswer | null {
    if (!body || typeof body !== 'object') return null
    const raw = body as { ready?: unknown; known?: unknown; listed?: unknown; more?: unknown; chats?: unknown }
    if (raw.ready !== true || !Array.isArray(raw.chats)) return null
    const chats = new Map<string, ChatLineState>()
    for (const item of raw.chats as Array<{ id?: unknown; state?: unknown; why?: unknown; lastMessage?: { role?: unknown; data?: unknown; time?: unknown } | null }>) {
        if (!item || typeof item.id !== 'string' || !item.id) continue
        if (item.state === 'last' && item.lastMessage && typeof item.lastMessage === 'object') {
            const time = Number(item.lastMessage.time)
            chats.set(item.id, { state: 'last', last: { role: item.lastMessage.role === 'user' ? 'user' : 'char', data: typeof item.lastMessage.data === 'string' ? item.lastMessage.data : '', time: Number.isFinite(time) ? time : 0 } })
        }
        else if (item.state === 'empty') chats.set(item.id, { state: 'empty', noFiles: item.why === 'no-files' })
        // (a state this app does not know is taken as "not read": the chat is then asked the other way)
        else chats.set(item.id, { state: 'unread', why: typeof item.why === 'string' ? item.why.slice(0, 40) : '' })
    }
    return { known: raw.known === true, listed: Number.isFinite(Number(raw.listed)) ? Number(raw.listed) : chats.size, more: raw.more === true, chats }
}

export type ChatLineVerdict =
    /** Show the chat with this last message. */
    | { kind: 'row'; last: ChatLine }
    /** A chat without messages: not shown in the history (as before). */
    | { kind: 'leave-out' }
    /** The server could not tell: ask RisuBard's own way for this chat alone. */
    | { kind: 'ask-app' }

/**
 * What to do with a chat the app holds only as an empty place (its content is on the server).
 * - no usable answer, or the server does not know the work → the app's own way
 * - the server's list does not have the chat → nothing is stored for it (the list is where every stored chat stands),
 *   so it is a chat without messages. (Unless the server read only a part of a long list: then it cannot be told.)
 */
export function chatLineFor(chatId: string, answer: ChatLinesAnswer | null): ChatLineVerdict {
    if (!answer || !answer.known) return { kind: 'ask-app' }
    const found = answer.chats.get(chatId)
    if (!found) return answer.more ? { kind: 'ask-app' } : { kind: 'leave-out' }
    if (found.state === 'last') return { kind: 'row', last: found.last }
    if (found.state === 'empty') return { kind: 'leave-out' }
    return { kind: 'ask-app' }
}

/**
 * One line for the browser's console (no names, no ids, no text of any chat): how the chats asked about came out.
 * It is there so that a slow work page can be understood from outside.
 */
export function chatLinesSummary(askedIds: readonly string[], answer: ChatLinesAnswer | null, tookMs: number): string {
    if (!answer) return `[방주] 대화 기록: 방주의 길을 쓰지 못해 앱의 길로 ${askedIds.length}개를 묻습니다 (${Math.round(tookMs)}ms)`
    let last = 0
    let empty = 0
    let noFiles = 0
    let absent = 0
    const unread: string[] = []
    for (const id of askedIds) {
        const found = answer.chats.get(id)
        if (!found) absent += 1
        else if (found.state === 'last') last += 1
        else if (found.state === 'empty') { empty += 1; if (found.noFiles) noFiles += 1 }
        else unread.push(found.why || '?')
    }
    return `[방주] 대화 기록: 물은 것 ${askedIds.length}개 · 서버 색인 ${answer.listed}개${answer.known ? '' : '(이 작품은 색인에 없음)'} · 내용 있음 ${last} · 비어 있음 ${empty}(파일 없음 ${noFiles}) · 색인에 없음 ${absent} · 못 읽음 ${unread.length}${unread.length ? `(${[...new Set(unread)].join(', ')})` : ''} · ${Math.round(tookMs)}ms`
}
