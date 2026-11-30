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

/** The piece being typed right now: what follows the last comma or line break. */
export function typingFragment(input: string): string {
    return clean(input.slice(Math.max(input.lastIndexOf(','), input.lastIndexOf('\n')) + 1))
}

export interface TagSuggestion {
    tag: string
    count: number
    /** Where the typed piece sits in the tag: at its start, inside it, or (nothing typed) nowhere. */
    match: 'start' | 'inside' | null
}

/**
 * Known tags for the piece being typed, ignoring upper and lower case: the ones that start with it first,
 * then the ones that contain it; each part keeps the given order (most used first). Nothing typed: the given order.
 */
export function suggestTags(known: readonly { tag: string; count: number }[], fragment: string, limit = 60): TagSuggestion[] {
    const typed = clean(fragment).toLocaleLowerCase()
    if (!typed) return known.slice(0, limit).map((item) => ({ ...item, match: null }))
    const starts: TagSuggestion[] = []
    const inside: TagSuggestion[] = []
    for (const item of known) {
        const at = item.tag.toLocaleLowerCase().indexOf(typed)
        if (at === 0) starts.push({ ...item, match: 'start' })
        else if (at > 0) inside.push({ ...item, match: 'inside' })
    }
    return [...starts, ...inside].slice(0, limit)
}

/** The box after a suggestion is chosen: the piece being typed becomes the tag, ready for the next one. */
export function completeTag(input: string, tag: string): string {
    const cut = Math.max(input.lastIndexOf(','), input.lastIndexOf('\n')) + 1
    const before = parseTagInput(input.slice(0, cut)).filter((item) => item !== clean(tag))
    return `${[...before, clean(tag)].join(', ')}, `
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
