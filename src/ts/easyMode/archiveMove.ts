// 방주: 간편 모드에서 쓰는 봇을 바로 보관함으로 옮긴다.
//
// 보관함 화면이 쓰는 것과 같은 길(서버의 /api/bangju/archive/move)로 옮긴다. 새 저장 방식은 없다.
//   1. 앱이 아직 서버에 보내지 않은 것을 먼저 저장한다(앱에 원래 있는 requestImmediateSave: 앱 자신도 이렇게 한다).
//   2. 서버에 옮겨 달라고 한다. 채팅과 그림도 같이 보관되고, 폴더 자리는 서버가 적어 둔다.
//   3. 옮겨진 것이 하나라도 있으면 앱을 한 번 다시 불러온다. 켜져 있는 앱은 그 봇을 아직 들고 있기 때문이다
//      (서버는 옮긴 뒤 열려 있던 화면의 저장을 받지 않고, 다시 불러오는 화면에는 새 자료를 준다).

import { forageStorage, requestImmediateSave } from '../globalApi.svelte'
import { botIdOf } from './translatedNames'

/** Kept across the reload, to tell what was done once the app is back. */
export const MOVED_NOTE_KEY = 'bangju.easy.moved'

export interface MoveOutcome {
    /** How many bots are in the archive now because of this. */
    moved: number
    /** How many of those asked for could not be moved. */
    failed: number
    /** What to tell the user. */
    message: string
}

const REASONS: Record<string, string> = {
    BANGJU_ARCHIVE_BUSY: '서버가 다른 일을 하는 중이라 옮기지 못했어요. 잠시 뒤에 다시 해 주세요.',
}

/** Reads the server's answer to a move. Nothing is assumed: an answer that cannot be read counts as nothing moved. */
export function describeMove(status: number, body: unknown, asked: number): MoveOutcome {
    const answer = (body && typeof body === 'object' ? body : {}) as { moved?: unknown; failed?: unknown; code?: unknown; error?: unknown }
    const moved = Array.isArray(answer.moved) ? answer.moved.length : 0
    const failedList = Array.isArray(answer.failed) ? answer.failed : []
    if (status < 200 || status >= 300) {
        const code = typeof answer.code === 'string' ? answer.code : ''
        const detail = typeof answer.error === 'string' ? answer.error : `서버가 ${status}번으로 답했어요`
        return { moved: 0, failed: asked, message: REASONS[code] ?? `보관함으로 옮기지 못했어요: ${detail}` }
    }
    // 답에 나오지 않은 봇은 옮겨지지 않은 것으로 센다.
    const failed = Math.max(failedList.length, asked - moved, 0)
    if (moved === 0) {
        const first = failedList[0] as { error?: unknown } | undefined
        return { moved: 0, failed, message: `보관함으로 옮기지 못했어요${typeof first?.error === 'string' ? `: ${first.error}` : '.'}` }
    }
    if (failed > 0) return { moved, failed, message: `보관함으로 ${moved}개 옮겼고, ${failed}개는 옮기지 못했어요. 보관함 화면에서 확인해 주세요.` }
    return { moved, failed: 0, message: `보관함으로 ${moved}개 옮겼어요. 보관함 화면에서 다시 불러올 수 있어요.` }
}

/** Moves the bots to the archive. Never throws: what went wrong is in the outcome. */
export async function moveWorksToArchive(chaIds: readonly string[]): Promise<MoveOutcome> {
    const wanted = [...new Set(chaIds.filter((id) => typeof id === 'string' && id))]
    if (!wanted.length) return { moved: 0, failed: 0, message: '옮길 작품을 고르지 않았어요.' }
    try {
        await requestImmediateSave({ flushServer: true, rejectOnFailure: true })
    } catch (error) {
        return { moved: 0, failed: wanted.length, message: `아직 저장하지 못한 것이 있어 옮기지 않았어요: ${error instanceof Error ? error.message : String(error)}` }
    }
    try {
        const ids = await Promise.all(wanted.map((chaId) => botIdOf(chaId)))
        const response = await fetch('/api/bangju/archive/move', {
            method: 'POST',
            headers: { 'risu-auth': await forageStorage.createAuth(), 'content-type': 'application/json' },
            body: JSON.stringify({ ids, direction: 'archive' }),
        })
        let body: unknown = null
        try { body = await response.json() } catch { /* an answer that is no JSON is read as nothing moved */ }
        return describeMove(response.status, body, wanted.length)
    } catch (error) {
        // 답을 받지 못했다: 옮겨졌는지 알 수 없다. 추측하지 않고 그렇게 말한다.
        return { moved: 0, failed: wanted.length, message: `서버의 답을 받지 못했어요(${error instanceof Error ? error.message : String(error)}). 옮겨졌는지는 보관함 화면에서 확인해 주세요.` }
    }
}
