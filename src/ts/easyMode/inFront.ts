// 방주: Esc를 누가 받는지 가리기 — 지금 맨 앞에, Esc를 스스로 받는 것이 떠 있는가.
// 앱의 팝업(bits-ui 대화상자)과 그림 뷰어는 Esc를 자기가 받아 닫힌다. 그 뒤에 있는 방주의 창(간편 모드의 시트, 옆 창)은
// 같은 Esc에 같이 닫히면 안 된다. 그래서 키가 눌리는 순간(다른 처리기가 닫기 전)에 이것으로 적어 두고, 그 값으로 정한다.
import { assetViewerStore } from 'src/ts/assetViewer.svelte'

/** One of the app's dialogs, or the picture viewer, is open right now. */
export function modalInFront(): boolean {
    return assetViewerStore.open || (typeof document !== 'undefined' && Boolean(document.querySelector('.risu-modal-overlay')))
}
