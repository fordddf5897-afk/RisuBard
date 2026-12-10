// 방주: 모듈의 소개글을 보조 모델에게 부탁하기(모델에 보낼 글을 만드는 부분).
// 모델에 가는 글은 둘뿐이다:
//   1. MODULE_INTRO_PROMPT — 사용자의 승인을 받은 글이다. 한 글자라도 바꾸려면 먼저 사용자에게 보여 주고 승인을 받아야 한다
//      (moduleIntro.test.ts가 글을 그대로 붙들고 있다).
//   2. introMaterial()이 만드는 "모듈 내용의 일부" — 사용자에게 말한 그대로: 모듈 이름, 정규식과 트리거의 개수,
//      로어북 항목의 이름들, 내용의 앞부분. 합쳐서 INTRO_MATERIAL_LIMIT 글자를 넘지 않는다.
//      "항목 이름만 보내기"를 켜면 내용의 앞부분은 보내지 않는다(이름, 개수, 항목 이름들만 간다).
// 답은 여기서 어디에도 적지 않는다. 화면이 보여 주고, 사용자가 넣겠다고 할 때만 모듈의 설명 칸에 넣는다.

export const MODULE_INTRO_PROMPT = `아래는 캐릭터 챗봇 프로그램에서 쓰는 "모듈"(여러 봇에 덧붙여 쓰는 설정 묶음)의 내용 일부입니다. 이 모듈이 무엇을 하는지 한국어로 2~3문장의 소개글을 써 주세요.
- 내용에 있는 것만 씁니다. 없는 내용을 지어내지 않습니다.
- 무엇에 쓰는 모듈인지(세계관, 문체, 상태창, 그림 묶음 등)와 눈에 띄는 특징을 적습니다.
- 인사말, 머리말, 따옴표, 목록 기호 없이 소개글만 출력합니다.`

/** The most characters of a module that go to the model in one request. */
export const INTRO_MATERIAL_LIMIT = 6000
/** The most characters the list of entry names may take of that (the rest is for the beginning of the content). */
const NAMES_LIMIT = 1500

export interface IntroMessage {
    role: 'system' | 'user'
    content: string
}

interface LoreLike { key?: unknown; comment?: unknown; content?: unknown }
interface ModuleLike { name?: unknown; lorebook?: unknown; regex?: unknown; trigger?: unknown }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const count = (value: unknown): number => (Array.isArray(value) ? value.length : 0)
const entryName = (entry: LoreLike): string => text(entry.comment).trim() || text(entry.key).trim()

/**
 * The part of a module that is sent: its name, how many scripts and triggers it has, the names of its lore entries,
 * and the beginning of their content — cut so that the whole never passes `limit` characters. Nothing else of the
 * module goes out (no pictures, no scripts, no settings).
 */
export function introMaterial(module: ModuleLike, limit = INTRO_MATERIAL_LIMIT, namesOnly = false): string {
    const entries = (Array.isArray(module.lorebook) ? module.lorebook : []).filter((entry): entry is LoreLike => Boolean(entry) && typeof entry === 'object')
    const lines = [`모듈 이름: ${text(module.name).trim() || '(이름 없음)'}`, `정규식 ${count(module.regex)}개, 트리거 ${count(module.trigger)}개`]
    const names = entries.map(entryName).filter(Boolean)
    let listed = names.join(', ')
    // with names only, the names may take the whole room (there is no content after them)
    const namesRoom = namesOnly ? Math.max(0, limit - lines.join('\n').length - 40) : NAMES_LIMIT
    if (listed.length > namesRoom) listed = `${listed.slice(0, namesRoom)} …`
    lines.push(`로어북 항목 ${entries.length}개의 이름: ${listed || '(이름 없음)'}`)
    let out = lines.join('\n')
    if (namesOnly) return out.slice(0, limit)
    const withContent = entries.filter((entry) => text(entry.content).trim())
    if (!withContent.length) return out.slice(0, limit)
    out += '\n내용의 앞부분:'
    for (const entry of withContent) {
        const room = limit - out.length
        if (room <= 0) break
        const piece = `\n[${entryName(entry) || '이름 없는 항목'}]\n${text(entry.content).trim()}`
        out += piece.length > room ? piece.slice(0, room) : piece
    }
    return out.slice(0, limit)
}

/** What the model receives: the approved text, then the part of the module. Nothing else. */
export function introMessages(module: ModuleLike, namesOnly = false): IntroMessage[] {
    return [
        { role: 'system', content: MODULE_INTRO_PROMPT },
        { role: 'user', content: introMaterial(module, INTRO_MATERIAL_LIMIT, namesOnly) },
    ]
}

/** The model's answer as an introduction: trimmed; '' when there is nothing in it. */
export function readIntroAnswer(answer: unknown): string {
    return text(answer).trim()
}
