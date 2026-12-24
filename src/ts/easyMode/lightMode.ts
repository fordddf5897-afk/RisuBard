// 방주(g44): 저사양 모드 — 휴대폰처럼 느린 기기에서 무거운 꾸밈(흐림, 부드러운 움직임, 그림자)을 끈다.
//   이 기기에만 기억하고(easyPrefs.light), 저장 자료에는 아무것도 적지 않는다. 간편 모드와 기존 화면 모두에 듣는다.
//   무엇을 끄는지는 lightMode.css에 있다.
import './lightMode.css'

export const LIGHT_ATTRIBUTE = 'data-bangju-light'

/** Puts the mark on the page that lightMode.css looks for, or takes it away. */
export function applyLightMode(on: boolean): void {
    if (typeof document !== 'undefined') document.documentElement.toggleAttribute(LIGHT_ATTRIBUTE, on)
}
