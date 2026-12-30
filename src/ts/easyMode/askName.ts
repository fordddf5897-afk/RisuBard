// 방주(g56): 이름처럼 한 줄인 것을 앱의 적는 창으로 묻기.
//   RisuBard 1.2.6부터 그 창은 여러 줄을 받는다(Shift+Enter, 여러 줄 붙여 넣기). 폴더 · 모듈 · 시작 상황의 이름과 한 줄 소개는
//   한 줄이어야 하므로, 줄바꿈은 공백 하나로 바꿔서 돌려준다.
import { alertInput } from '../alert'

export const oneLine = (text: unknown): string => (typeof text === 'string' ? text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim() : '')

/** '' when it was called off or left empty (the app's window does not tell the two apart). */
export const askName = async (words: string, current = ''): Promise<string> => oneLine(await alertInput(words, [], current))
