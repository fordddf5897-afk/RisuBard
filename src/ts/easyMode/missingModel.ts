// 방주(g41): 고른 모델이 플러그인이 주는 모델인데 그 모델이 지금 없을 때.
//
// RisuBard(와 RisuAI)는 모르는 모델 이름을 "OpenAI와 같은 꼴의 모델"로 친다(modellist.ts의 getModelInfo 맨 끝). 그래서 플러그인이
// 꺼져 있거나 플러그인에서 그 모델이 없어지면, 대화 내용이 담긴 요청이 api.openai.com으로 갔다가 "API 키가 없다"는 답으로 돌아왔다.
// 화면에는 OpenAI 키 얘기만 나와서 까닭을 알 수 없었다(2026-12-22 사용자의 복사본, 바드위키).
//
// 여기서는 보내기 전에 본다: 플러그인 모델(pluginmodel:::…)인데 없으면 아무 데도 보내지 않고, 무엇을 찾지 못했는지 말한다.
// 앱을 연 직후에는 플러그인이 아직 제 모델을 알리지 않았을 수 있어서 잠깐 기다린다. 다른 모델은 건드리지 않는다.
import { customV3ProviderMetaStore } from '../plugins/apiV3/v3.svelte'
import { DBState, loadedStore } from '../stores.svelte'
import type { ModelModeExtended } from '../process/request/shared'

const PREFIX = 'pluginmodel:::'
/** For this long after the app is ready, a plugin may still be on its way to telling the app its models. */
export const PLUGIN_START_MS = 15_000

let readyAt = 0
// (request.ts loads this file in the middle of the app's own files loading each other: the store may not be there yet at this point)
function watchReady(): void {
    try {
        loadedStore.subscribe((loaded) => { if (loaded && !readyAt) readyAt = Date.now() })
    } catch {
        setTimeout(watchReady, 50)
    }
}
setTimeout(watchReady, 0)

const TASKS: Partial<Record<ModelModeExtended, string>> = { memory: '장기 기억', translate: '번역', emotion: '감정', otherAx: '기타' }

/** What is said when the model is not there. `separate`: the model came from "보조 모델 분리" for this task. */
export function missingModelText(id: string, mode: ModelModeExtended, separate = false): string {
    const name = id.replace(PREFIX, '').trim() || '(이름 없음)'
    const which = mode === 'model' ? '메인 모델' : '보조 모델'
    const task = separate ? TASKS[mode] : undefined
    return `${which}을 찾을 수 없습니다: ${name}${task ? ` (보조 모델 분리 → ${task})` : ''}. `
        + `이 모델을 주는 플러그인이 꺼져 있거나 그 모델이 플러그인에서 없어졌습니다. 플러그인을 켜거나 ${which}을 다시 골라 주세요. 아무 데도 보내지 않았습니다.`
}

interface Ways {
    has: (id: string) => boolean
    /** A plugin that could still bring the model is switched on. */
    expected: () => boolean
    sinceReady: () => number
    sleep: (ms: number) => Promise<void>
}
const ways: Ways = {
    has: (id) => customV3ProviderMetaStore.some((model) => model.id === id),
    expected: () => (DBState.db?.plugins ?? []).some((plugin) => plugin?.enabled && plugin.version === '3.0'),
    sinceReady: () => (readyAt ? Date.now() - readyAt : 0),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** True when `id` is a plugin's model and no running plugin has it (after waiting for the plugins, right after the start). */
export async function pluginModelMissing(id: string | undefined | null, signal?: AbortSignal | null, use: Ways = ways): Promise<boolean> {
    if (!id?.startsWith(PREFIX)) return false
    while (!use.has(id)) {
        if (signal?.aborted || !use.expected() || use.sinceReady() >= PLUGIN_START_MS) return true
        await use.sleep(250)
    }
    return false
}

/** For request.ts: the failed answer to give instead of sending, or null when the request may go on. */
export async function missingModelAnswer(id: string | undefined | null, mode: ModelModeExtended, separate: boolean, signal?: AbortSignal | null) {
    if (!await pluginModelMissing(id, signal)) return null
    return { type: 'fail' as const, noRetry: true, result: missingModelText(id ?? '', mode, separate) }
}
