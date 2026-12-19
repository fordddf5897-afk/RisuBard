// 방주: 번역 이름(봇의 이름은 그대로 두고 화면에 같이 보여 주는 이름)을 서버에서 받아 온다.
// 번역 이름은 봇 안이 아니라 방주가 따로 두는 파일에 있다(server/node/bangju/names.cjs). 여기서는 읽기만 한다:
// 간편 홈이 원래 이름 밑에 보여 주고, 검색에서 같이 찾는다. 못 받으면 번역 이름 없이 보여 준다.
import { writable } from 'svelte/store'
import { forageStorage } from 'src/ts/globalApi.svelte'
import { sha256Digest } from 'src/ts/secureCrypto'
import type { EasyWork } from './works'

export interface TranslatedNames {
    /** bot id (as the archive knows it) -> translated name */
    names: Record<string, string>
    /** chaId -> bot id, for the few bots whose chaId is not usable as an id as it is */
    keys: Record<string, string>
}

export const translatedNames = writable<TranslatedNames>({ names: {}, keys: {} })

const FRESH_FOR = 30_000
let loadedAt = 0
let loading: Promise<void> | null = null

/** What the server sent, tidied: only text names are kept. */
export function readTranslatedNames(body: unknown): Record<string, string> {
    const raw = body && typeof body === 'object' ? (body as { names?: unknown }).names : null
    const names: Record<string, string> = {}
    if (!raw || typeof raw !== 'object') return names
    for (const [id, name] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof name === 'string' && name.trim()) names[id] = name.trim()
    }
    return names
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** The id the server gives a bot (the same rule as the server's stableId): the chaId itself when it is a plain one. */
export async function botIdOf(chaId: string): Promise<string> {
    const raw = typeof chaId === 'string' ? chaId.trim() : ''
    if (SAFE_ID.test(raw) || !raw) return raw
    // (g36) 앱을 http:// 주소로 열면 브라우저에 crypto.subtle이 없다. 그때는 RisuBard가 쓰는 대체 계산(같은 값이 나온다)으로 간다.
    // 고치기 전에는 여기서 "Cannot read properties of undefined (reading 'digest')"가 났다.
    const digest = await sha256Digest(new TextEncoder().encode(raw))
    return 'character-' + [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 24)
}

/** Asks the server for the translated names (at most every half minute unless `force`). */
export async function loadTranslatedNames(chaIds: readonly string[] = [], force = false): Promise<void> {
    if (!force && Date.now() - loadedAt < FRESH_FOR) return
    loading ??= (async () => {
        try {
            const response = await fetch('/api/bangju/names', { headers: { 'risu-auth': await forageStorage.createAuth() }, cache: 'no-store' })
            if (!response.ok) return
            const names = readTranslatedNames(await response.json())
            const keys: Record<string, string> = {}
            for (const chaId of chaIds) {
                if (typeof chaId === 'string' && !SAFE_ID.test(chaId.trim())) keys[chaId] = await botIdOf(chaId)
            }
            translatedNames.set({ names, keys })
            loadedAt = Date.now()
        } catch {
            // no server of this kind, or it cannot be reached: shown without translated names
        } finally {
            loading = null
        }
    })()
    return loading
}

/** The works with their translated names filled in ('' where there is none). */
export function withTranslatedNames(works: readonly EasyWork[], known: TranslatedNames): EasyWork[] {
    return works.map((work) => {
        const alias = known.names[known.keys[work.chaId] ?? work.chaId] ?? ''
        return alias && alias !== work.name ? { ...work, alias } : work
    })
}
