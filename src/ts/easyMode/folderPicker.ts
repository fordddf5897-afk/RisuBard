// 방주: 폴더에 작품을 넣고 빼는 화면의 목록 계산.
// 목록을 셋으로 나눈다: 폴더 없는 작품 / 다른 폴더 작품 / 이 폴더 작품.
// 누른 줄이 손가락 밑에서 다른 곳으로 튀지 않게, 목록을 그릴 때 각 작품이 어디 있었는지 적어 두고(스냅샷)
// 목록을 바꿔 보기 전까지는 그 자리에 둔다. 이 파일은 계산만 한다.
import type { EasyWork } from './works'

export type PickerView = 'none' | 'other' | 'inside'

/** chaId → the folder it sat in when the list was drawn ('' = outside folders). */
export type PickerSnapshot = Map<string, string>

export const PICKER_VIEWS: { value: PickerView; label: string }[] = [
    { value: 'none', label: '폴더 없는 작품' },
    { value: 'other', label: '다른 폴더 작품' },
    { value: 'inside', label: '이 폴더 작품' },
]

export function takeSnapshot(works: readonly EasyWork[], where: ReadonlyMap<string, string>): PickerSnapshot {
    return new Map(works.map((work) => [work.chaId, where.get(work.chaId) ?? '']))
}

/** Which list a work belongs to, given the folder it sits in. */
export function viewOf(home: string | undefined, folderId: string): PickerView {
    if (home === folderId) return 'inside'
    return home ? 'other' : 'none'
}

/** How many works each list would hold right now. */
export function pickerCounts(works: readonly EasyWork[], where: ReadonlyMap<string, string>, folderId: string): Record<PickerView, number> {
    const counts: Record<PickerView, number> = { none: 0, other: 0, inside: 0 }
    for (const work of works) counts[viewOf(where.get(work.chaId), folderId)] += 1
    return counts
}

/**
 * The works of one list. A work stays in the list it was in when the snapshot was taken, even after a tap
 * moved it; a work the snapshot has not seen (made since) is placed by where it is now.
 */
export function pickerRows(works: readonly EasyWork[], snapshot: ReadonlyMap<string, string>, where: ReadonlyMap<string, string>, folderId: string, view: PickerView): EasyWork[] {
    return works.filter((work) => viewOf(snapshot.has(work.chaId) ? snapshot.get(work.chaId) : where.get(work.chaId), folderId) === view)
}

/**
 * Where a tap sends the work. Outside this folder: into it. Inside it: back to the folder it came from,
 * or out of folders when it was here (or nowhere) to begin with.
 */
export function tapTarget(chaId: string, snapshot: ReadonlyMap<string, string>, where: ReadonlyMap<string, string>, folderId: string): string {
    if (where.get(chaId) !== folderId) return folderId
    const home = snapshot.get(chaId) ?? ''
    return home === folderId ? '' : home
}

/** The list to open on: works without a folder when there are any, since adding is what the screen is mostly for. */
export function defaultView(counts: Record<PickerView, number>): PickerView {
    if (counts.none > 0) return 'none'
    if (counts.inside > 0) return 'inside'
    return counts.other > 0 ? 'other' : 'none'
}
