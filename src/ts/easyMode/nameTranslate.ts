// 방주: 봇 이름을 한국어로 옮기기(모델에게 부탁하는 부분).
// 모델에 보내는 글은 아래 NAME_TRANSLATE_PROMPT 와 이름 목록(JSON 배열)뿐이다. 이 글은 사용자의 승인을 받은 글이다:
// 한 글자라도 바꾸려면 먼저 사용자에게 보여 주고 승인을 받아야 한다(nameTranslate.test.ts가 글을 그대로 붙들고 있다).
// 번역한 이름은 봇의 이름을 바꾸지 않는다: 화면에 같이 보여 줄 "번역 이름"으로 따로 적힌다(server/node/bangju/names.cjs).

export const NAME_TRANSLATE_PROMPT = `아래는 캐릭터 챗봇의 이름 목록입니다(JSON 배열). 각 이름을 한국어로 옮겨 주세요.
- 사람 이름과 고유명사는 뜻을 풀지 말고 소리 나는 대로 한글로 적습니다.
- 뜻이 있는 낱말과 설명 부분은 한국어로 번역합니다.
- 이미 한국어인 이름은 그대로 둡니다.
- 설명이나 다른 말 없이, 입력과 같은 순서·같은 개수의 JSON 문자열 배열만 출력합니다.`

/** How many names go to the model in one request. */
export const NAME_BATCH = 40
const MAX_NAME = 120

export interface NameMessage {
    role: 'system' | 'user'
    content: string
}

/** What the model receives for one batch: the approved text, then the names as a JSON array. Nothing else. */
export function nameMessages(names: readonly string[]): NameMessage[] {
    return [
        { role: 'system', content: NAME_TRANSLATE_PROMPT },
        { role: 'user', content: JSON.stringify(names) },
    ]
}

/** A name that is Korean already (no letters of another script): there is nothing to translate. */
export function isKoreanOnly(name: string): boolean {
    return !/[^\s\d\p{P}\p{S}가-힣ᄀ-ᇿ㄰-㆏]/u.test(name)
}

const tidy = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)

/**
 * The names in a model's answer: the JSON array of `count` strings it was asked for. Models sometimes wrap the array
 * in a code fence or a sentence, so the first '[' to the last ']' is read. Anything else is not trusted: null.
 */
export function readNameAnswer(answer: string, count: number): string[] | null {
    if (typeof answer !== 'string') return null
    const start = answer.indexOf('[')
    const end = answer.lastIndexOf(']')
    if (start < 0 || end <= start) return null
    let parsed: unknown
    try {
        parsed = JSON.parse(answer.slice(start, end + 1))
    } catch {
        return null
    }
    if (!Array.isArray(parsed) || parsed.length !== count || parsed.some((item) => typeof item !== 'string')) return null
    return (parsed as string[]).map(tidy)
}

export interface NameTranslation {
    /** One per name asked for, in the same order; '' where the model's answer could not be read. */
    names: string[]
    /** How many names were left '' because an answer could not be read as the list asked for. */
    unread: number
}

/**
 * Translates names a batch at a time. `ask` sends one batch's messages to the model and returns its text (it throws
 * when the request fails, which stops the run). An answer that is not the list asked for is asked for once more;
 * if it still is not, that batch is left empty rather than guessed.
 */
export async function translateNames(
    names: readonly string[],
    ask: (messages: NameMessage[]) => Promise<string>,
    onPart?: (at: number, part: string[], done: number, total: number) => void,
): Promise<NameTranslation> {
    const out: string[] = []
    let unread = 0
    for (let at = 0; at < names.length; at += NAME_BATCH) {
        const batch = names.slice(at, at + NAME_BATCH)
        let read = readNameAnswer(await ask(nameMessages(batch)), batch.length)
        if (!read) read = readNameAnswer(await ask(nameMessages(batch)), batch.length)
        if (!read) {
            read = batch.map(() => '')
            unread += batch.length
        }
        out.push(...read)
        onPart?.(at, read, Math.min(at + batch.length, names.length), names.length)
    }
    return { names: out, unread }
}
