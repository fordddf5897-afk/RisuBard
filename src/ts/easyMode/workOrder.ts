// 방주: 작품 고르는 목록(태그 관리, 폴더 편집)과 홈의 줄 세우기. 계산만 한다.
//   이름 · 새로 추가 · 최근 대화는 works.ts의 정렬 그대로,
//   용량은 큰 것부터, 태그는 "비슷한 태그끼리" 붙여서.
// 어느 것이든 뒤집을 수 있다(위아래 버튼).
import { sortWorks, type EasyWork, type EasyWorkSort } from './works'

export type WorkOrder = EasyWorkSort | 'size' | 'tags'

const clean = (tag: string): string => tag.trim().replace(/^#+/, '').trim()
const byName = (a: EasyWork, b: EasyWork) => a.name.localeCompare(b.name, 'ko')

/**
 * 비슷한 태그끼리 붙이는 순서.
 * 먼저 태그마다 몇 작품이 쓰는지 센다. 작품마다 자기 태그를 "많이 쓰이는 것부터" 늘어놓은 것이 그 작품의 줄이고,
 * 작품들은 그 줄을 앞에서부터 견주어 세운다. 그래서 가장 흔한 태그가 같은 작품끼리 모이고,
 * 그 안에서는 둘째로 흔한 태그가 같은 작품끼리 다시 모인다. 태그가 없는 작품은 맨 뒤다.
 * `lead`는 작품마다의 첫 태그(묶음의 이름표)다. 없으면 ''.
 */
export function orderByTags(works: readonly EasyWork[]): { works: EasyWork[]; lead: Map<string, string> } {
    const counts = new Map<string, number>()
    const tagsOf = new Map<string, string[]>()
    for (const work of works) {
        const tags = [...new Set(work.tags.map(clean).filter(Boolean))]
        tagsOf.set(work.chaId, tags)
        for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    const ranked = [...counts.keys()].sort((a, b) => (counts.get(b)! - counts.get(a)!) || a.localeCompare(b, 'ko'))
    const rank = new Map(ranked.map((tag, at) => [tag, at]))
    const line = new Map<string, number[]>()
    const lead = new Map<string, string>()
    for (const work of works) {
        const ranks = (tagsOf.get(work.chaId) ?? []).map((tag) => rank.get(tag)!).sort((a, b) => a - b)
        line.set(work.chaId, ranks)
        lead.set(work.chaId, ranks.length ? ranked[ranks[0]] : '')
    }
    const ordered = [...works].sort((a, b) => {
        const left = line.get(a.chaId)!
        const right = line.get(b.chaId)!
        if (!left.length || !right.length) return (left.length ? 0 : 1) - (right.length ? 0 : 1) || byName(a, b)
        for (let at = 0; at < Math.min(left.length, right.length); at += 1) {
            if (left[at] !== right[at]) return left[at] - right[at]
        }
        return (left.length - right.length) || byName(a, b)
    })
    return { works: ordered, lead }
}

export interface OrderedWorks {
    works: EasyWork[]
    /** Only for the tag order: chaId → the tag its group goes by ('' = no tag). */
    lead: Map<string, string> | null
}

/** The works in the chosen order. `sizes` (chaId → bytes) is needed for the size order; a work without a size counts as 0. */
export function orderWorks(works: readonly EasyWork[], order: WorkOrder, options: { flipped?: boolean; sizes?: ReadonlyMap<string, number> } = {}): OrderedWorks {
    let ordered: EasyWork[]
    let lead: Map<string, string> | null = null
    if (order === 'size') {
        const sizes = options.sizes ?? new Map<string, number>()
        ordered = [...works].sort((a, b) => ((sizes.get(b.chaId) ?? 0) - (sizes.get(a.chaId) ?? 0)) || byName(a, b))
    } else if (order === 'tags') {
        const result = orderByTags(works)
        ordered = result.works
        lead = result.lead
    } else {
        ordered = sortWorks(works, order)
    }
    if (options.flipped) ordered.reverse()
    return { works: ordered, lead }
}

/** How many of the given works each tag group holds (for the group headings). */
export function groupCounts(works: readonly EasyWork[], lead: ReadonlyMap<string, string>): Map<string, number> {
    const counts = new Map<string, number>()
    for (const work of works) {
        const tag = lead.get(work.chaId) ?? ''
        counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
    return counts
}
