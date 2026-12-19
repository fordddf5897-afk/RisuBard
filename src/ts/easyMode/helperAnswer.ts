// 방주: AI 도우미가 받은 답에서 모델의 "생각" 부분을 걷어낸다. 계산만 한다.
// RisuAI 계열은 모델의 생각(추론)을 <Thoughts>…</Thoughts>로 감싸 답의 글 앞에 같이 넣는다(플러그인이 주는 모델도 같은 관례).
// 대화 화면은 그 부분을 접어서 보여 주지만, 방주의 한 줄 소개·등장인물·모듈 소개글·이름 번역은 답의 글을 그대로 읽으므로
// 걷어내지 않으면 "<Thoughts>"가 답으로 들어간다(2026-12-19 사용자의 원본: 한 줄 소개가 "<Thoughts>" 한 줄이 됨).
// 모델에 보내는 글과는 상관없다. 받은 글만 다룬다.

const TAGS = 'thoughts?|think(?:ing)?|reasoning'
const BLOCK = new RegExp(`<\\s*(${TAGS})\\b[^>]*>[\\s\\S]*?<\\s*/\\s*\\1\\s*>`, 'gi')
const OPENED = new RegExp(`<\\s*(?:${TAGS})\\b[^>]*>`, 'i')

/** What is left of the answer without its thought blocks, and whether there were any. */
export interface Stripped { text: string; hadThoughts: boolean }

export function stripThoughts(answer: unknown): Stripped {
    const raw = typeof answer === 'string' ? answer : ''
    let text = raw.replace(BLOCK, '')
    // A block that was opened and never closed: the answer ended inside the thoughts. Nothing after the tag is an answer.
    const open = text.search(OPENED)
    if (open >= 0) text = text.slice(0, open)
    text = text.trim()
    return { text, hadThoughts: text !== raw.trim() }
}

/** Said when the model sent thoughts and no answer after them. */
export const ONLY_THOUGHTS = '모델이 생각만 보내고 답은 쓰지 않았습니다. 다시 받아 보세요(계속 그러면 다른 모델을 골라 보세요).'
