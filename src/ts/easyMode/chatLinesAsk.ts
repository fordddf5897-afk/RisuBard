// 방주: 작품 하나의 대화마다 마지막 메시지를 서버에 한 번에 묻는다(읽기만 하는 길). 규칙은 chatLines.ts에 있다.
import { forageStorage } from 'src/ts/globalApi.svelte'
import { readChatLinesAnswer, type ChatLinesAnswer } from './chatLines'

/** null: the answer is not usable (an older server without this way, the server not ready, the network) — the caller asks the app's own way. */
export async function askChatLines(chaId: string): Promise<ChatLinesAnswer | null> {
    try {
        const response = await fetch(`/api/bangju/chat-lines/${encodeURIComponent(chaId)}`, { headers: { 'risu-auth': await forageStorage.createAuth() }, cache: 'no-store' })
        if (!response.ok) return null
        return readChatLinesAnswer(await response.json().catch(() => null))
    } catch {
        return null
    }
}

// What RisuBard's own preview said for a chat that had to be asked that way (it can be slow on a large library).
// Kept for a while so that coming back to the same work does not ask again; RisuBard's own memory lasts 30 seconds.
const KEEP_MS = 10 * 60_000
const kept = new Map<string, { at: number; value: unknown }>()
export function keptAppPreview<T>(key: string): { value: T } | null {
    const found = kept.get(key)
    if (!found) return null
    if (Date.now() - found.at > KEEP_MS) { kept.delete(key); return null }
    return { value: found.value as T }
}
export function keepAppPreview(key: string, value: unknown): void {
    kept.set(key, { at: Date.now(), value })
    if (kept.size > 500) { const first = kept.keys().next().value; if (first !== undefined) kept.delete(first) }
}
