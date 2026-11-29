// 방주: 태그 한꺼번에 넣기·빼기를 봇에 실제로 적는다. 계산은 tagEdit.ts가 한다.
// 바꾸는 것은 봇의 `tags`와, 사이트 기반 작품이면 그 작품의 사이트 칸(장르·해시태그)뿐이다.
import { DBState } from 'src/ts/stores.svelte'
import { requestImmediateSave, trackCharacterForSave } from 'src/ts/globalApi.svelte'
import type { character } from 'src/ts/storage/database.svelte'
import { BANGJU_KEY } from './siteWork'
import { changeSiteTags, changeTags, type TagMode } from './tagEdit'

type SiteEntry = { base?: unknown; site?: Record<string, unknown> }

/** What a change replaced, so that it can be put back exactly. */
export interface TagUndo {
    mode: TagMode
    tags: string[]
    before: { chaId: string; tags: string[] | undefined; site: { genre: unknown; tags: unknown } | null }[]
}

export interface TagResult {
    changed: number
    skipped: number
    undo: TagUndo
}

function findWork(chaId: string): character | null {
    const found = DBState.db.characters.find((item) => item?.chaId === chaId)
    return found && (found as { type?: string }).type !== 'group' && !found.trashTime ? found as character : null
}

function siteEntry(target: character): SiteEntry | null {
    const entry = target.extentions?.[BANGJU_KEY] as SiteEntry | undefined
    return entry && entry.base === 'site' && entry.site && typeof entry.site === 'object' ? entry : null
}

function writeSite(target: character, entry: SiteEntry, genre: unknown, tags: unknown) {
    target.extentions = { ...(target.extentions ?? {}), [BANGJU_KEY]: { ...entry, site: { ...entry.site, genre, tags } } }
}

/** Adds the tags to, or removes them from, every given work. Works that already are as wanted are left untouched. */
export function applyTags(chaIds: readonly string[], tags: readonly string[], mode: TagMode): TagResult {
    const undo: TagUndo = { mode, tags: [...tags], before: [] }
    let skipped = 0
    for (const chaId of new Set(chaIds)) {
        const target = findWork(chaId)
        if (!target) continue
        const next = changeTags(mode, target.tags, tags)
        if (!next.changed) {
            skipped += 1
            continue
        }
        const entry = siteEntry(target)
        undo.before.push({ chaId, tags: target.tags ? [...target.tags] : undefined, site: entry ? { genre: entry.site.genre, tags: entry.site.tags } : null })
        target.tags = next.tags
        if (entry) {
            const site = changeSiteTags(mode, {
                genre: typeof entry.site.genre === 'string' ? entry.site.genre : '',
                tags: Array.isArray(entry.site.tags) ? entry.site.tags.filter((tag): tag is string => typeof tag === 'string') : [],
            }, tags)
            writeSite(target, entry, site.genre, site.tags)
        }
        // These works are not the chat's selected character, so the app is told to save each of them.
        trackCharacterForSave(chaId)
    }
    if (undo.before.length) void requestImmediateSave()
    return { changed: undo.before.length, skipped, undo }
}

/** Puts back what the change replaced. Returns how many works were put back. */
export function undoTags(undo: TagUndo): number {
    let restored = 0
    for (const item of undo.before) {
        const target = findWork(item.chaId)
        if (!target) continue
        target.tags = item.tags ? [...item.tags] : []
        const entry = siteEntry(target)
        if (entry && item.site) writeSite(target, entry, item.site.genre, item.site.tags)
        trackCharacterForSave(item.chaId)
        restored += 1
    }
    if (restored) void requestImmediateSave()
    return restored
}
