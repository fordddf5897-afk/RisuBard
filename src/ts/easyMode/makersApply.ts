// 방주: 만든 사람 두 칸을 쓰는 봇에 실제로 적는다. 계산은 makers.ts가 한다.
// 바꾸는 것은 봇의 extentions.bangjuMakers와, 태그에서 옮기며 "태그 빼기"를 골랐을 때의 태그(tagApply와 같은 길)뿐이다.
import { DBState } from 'src/ts/stores.svelte'
import { requestImmediateSave, trackCharacterForSave } from 'src/ts/globalApi.svelte'
import type { character } from 'src/ts/storage/database.svelte'
import { makersOf, planMakers, withMakers, type Makers, type MakersChange } from './makers'
import { applyTags, undoTags, type TagUndo } from './tagApply'

/** What a change replaced, so that it can be put back exactly. */
export interface MakersUndo {
    before: { chaId: string; makers: Makers }[]
    tags: TagUndo | null
}

export interface MakersResult {
    changed: number
    /** Bots that carry the tag but already had another value (not overwritten). */
    kept: number
    undo: MakersUndo
}

function findWork(chaId: string): character | null {
    const found = DBState.db.characters.find((item) => item?.chaId === chaId)
    return found && (found as { type?: string }).type !== 'group' && !found.trashTime ? found as character : null
}

/** Every bot in use (not a group, not in the trash). */
export function allWorkIds(): string[] {
    return DBState.db.characters.filter((item) => item && (item as { type?: string }).type !== 'group' && !item.trashTime).map((item) => item.chaId)
}

/** Applies the change to every given bot in use. Bots that already are as wanted are left untouched. */
export function applyMakers(chaIds: readonly string[], change: MakersChange): MakersResult {
    const undo: MakersUndo = { before: [], tags: null }
    const dropFrom: string[] = []
    let kept = 0
    let changed = 0
    for (const chaId of new Set(chaIds)) {
        const target = findWork(chaId)
        if (!target) continue
        const plan = planMakers(target, change)
        if (plan.kept) kept += 1
        if (!plan.changed) continue
        changed += 1
        const before = makersOf(target)
        if (before.community !== plan.makers.community || before.realm !== plan.makers.realm) {
            undo.before.push({ chaId, makers: before })
            target.extentions = withMakers(target.extentions, plan.makers)
            // These works are not the chat's selected character, so the app is told to save each of them.
            trackCharacterForSave(chaId)
        }
        if (plan.dropTag) dropFrom.push(chaId)
    }
    if ('fromTag' in change && dropFrom.length) undo.tags = applyTags(dropFrom, [change.fromTag.tag], 'remove').undo
    if (undo.before.length) void requestImmediateSave()
    return { changed, kept, undo }
}

/** Puts back what the change replaced. Returns how many bots were put back. */
export function undoMakers(undo: MakersUndo): number {
    const touched = new Set<string>()
    for (const item of undo.before) {
        const target = findWork(item.chaId)
        if (!target) continue
        target.extentions = withMakers(target.extentions, item.makers)
        trackCharacterForSave(item.chaId)
        touched.add(item.chaId)
    }
    if (undo.tags) { undoTags(undo.tags); for (const item of undo.tags.before) touched.add(item.chaId) }
    if (undo.before.length) void requestImmediateSave()
    return touched.size
}
