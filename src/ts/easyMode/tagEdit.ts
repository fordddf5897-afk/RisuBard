// 방주: 태그 한꺼번에 넣기·빼기의 계산.
// 태그는 봇 안의 `tags` 목록 하나다. 모델에 보내는 글에는 들어가지 않고, 카드로 내보낼 때 같이 나간다.
// 이 파일은 앱의 다른 부분을 불러오지 않는다(계산만 한다). 봇에 실제로 적는 일은 tagApply.ts가 한다.

export type TagMode = 'add' | 'remove'

const clean = (tag: string): string => tag.trim().replace(/^#+/, '').trim()

/** Splits what was typed in the tag box: commas or line breaks; a leading # and blanks are dropped, repeats too. */
export function parseTagInput(input: string): string[] {
    const tags: string[] = []
    for (const part of input.split(/[,\n]/)) {
        const tag = clean(part)
        if (tag && !tags.includes(tag)) tags.push(tag)
    }
    return tags
}

/** The work's tags with the new ones at the end. Tags it already has are left where they are. */
export function addTags(current: readonly string[] | undefined, tags: readonly string[]): { tags: string[]; changed: boolean } {
    const next = [...(current ?? [])]
    const have = new Set(next.map(clean))
    let changed = false
    for (const tag of tags.map(clean)) {
        if (!tag || have.has(tag)) continue
        have.add(tag)
        next.push(tag)
        changed = true
    }
    return { tags: next, changed }
}

/** The work's tags without the given ones. */
export function removeTags(current: readonly string[] | undefined, tags: readonly string[]): { tags: string[]; changed: boolean } {
    const drop = new Set(tags.map(clean).filter(Boolean))
    const before = current ?? []
    const next = before.filter((tag) => !drop.has(clean(tag)))
    return { tags: next, changed: next.length !== before.length }
}

export const changeTags = (mode: TagMode, current: readonly string[] | undefined, tags: readonly string[]) =>
    (mode === 'add' ? addTags(current, tags) : removeTags(current, tags))

/**
 * A site-based work makes its tags from the form's 장르 and 해시태그 each time the form is saved.
 * The same change is therefore made in the form's own values, or saving the form later would undo it.
 */
export function changeSiteTags(mode: TagMode, site: { genre: string; tags: readonly string[] }, tags: readonly string[]): { genre: string; tags: string[] } {
    const wanted = tags.map(clean).filter(Boolean)
    if (mode === 'add') {
        const have = new Set([site.genre, ...site.tags].map(clean))
        const next = [...site.tags]
        for (const tag of wanted) {
            if (have.has(tag)) continue
            have.add(tag)
            next.push(tag)
        }
        return { genre: site.genre, tags: next }
    }
    const drop = new Set(wanted)
    return { genre: drop.has(clean(site.genre)) ? '' : site.genre, tags: site.tags.filter((tag) => !drop.has(clean(tag))) }
}

/** How many of the chosen works the change would touch, and how many already are as wanted. */
export function planTags(works: readonly { chaId: string; tags: readonly string[] }[], chosen: ReadonlySet<string>, tags: readonly string[], mode: TagMode): { change: number; skip: number } {
    let change = 0
    let skip = 0
    for (const work of works) {
        if (!chosen.has(work.chaId)) continue
        if (changeTags(mode, work.tags, tags).changed) change += 1
        else skip += 1
    }
    return { change, skip }
}
