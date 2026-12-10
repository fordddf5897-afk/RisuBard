// 방주: 업데이트 확인 화면(/bangju/update)을 새 탭으로 가지 않고 앱 위의 팝업 창으로 띄운다.
// 화면은 지금 것 그대로를 창 안에 넣는다(화면이 하나라 내용이 어긋날 일이 없다). 글자만 있는 가벼운 화면이라 탭 메모리에 거의 영향이 없다.
// /bangju/update 주소는 그대로 남아 있다: 앱이 열리지 않을 때도 그 주소로 들어갈 수 있다.
// 창 안의 화면은 앱의 로그인을 그대로 쓴다(앱이 이미 가진 로그인 쿠키, 또는 여기서 건네주는 로그인표). 비밀번호를 다시 묻지 않는다.
// 간편 모드에서도, 원래 화면(왼쪽 메뉴의 "업데이트 확인")에서도 같이 쓰도록 화면 틀(컴포넌트)에 기대지 않고 직접 만든다.

export const UPDATE_POPUP_ID = 'bangju-update-popup'
export const UPDATE_FRAME_ID = 'bangju-update-frame'

/** The address shown inside the popup: the update screen, told that it is inside the app. */
export const popupAddress = (path: string): string => `${path}?in=app`

/** Whether a message is the update screen inside our popup saying it is ready for the app's sign-in. */
export function isReadyMessage(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, origin: string, frameWindow: unknown): boolean {
    const data = event.data as { type?: unknown } | null
    return event.origin === origin && event.source === frameWindow && Boolean(data) && typeof data === 'object' && data?.type === 'bangju-update-ready'
}

export function openUpdatePopup(path: string): void {
    if (typeof document === 'undefined') return
    let dialog = document.getElementById(UPDATE_POPUP_ID) as HTMLDialogElement | null
    if (!dialog) {
        dialog = document.createElement('dialog')
        dialog.id = UPDATE_POPUP_ID
        dialog.setAttribute('aria-label', '방주 업데이트')
        dialog.style.cssText = 'width:min(960px,96vw);height:88vh;max-width:none;max-height:none;padding:0;border:1px solid var(--risu-theme-darkborderc,#8884);border-radius:12px;overflow:hidden;background:var(--risu-theme-bgcolor,#fff);color:var(--risu-theme-textcolor,#111);'
        const bar = document.createElement('div')
        bar.style.cssText = 'display:flex;align-items:center;gap:12px;height:46px;padding:0 12px;border-bottom:1px solid var(--risu-theme-darkborderc,#8884);font-size:14px;'
        const title = document.createElement('b')
        title.textContent = '방주 업데이트'
        title.style.flex = '1'
        const tab = document.createElement('a')
        tab.href = path
        tab.target = '_blank'
        tab.rel = 'noopener'
        tab.textContent = '새 탭에서 열기'
        tab.style.cssText = 'text-decoration:underline;font-size:13px;'
        const close = document.createElement('button')
        close.type = 'button'
        close.dataset.bangjuUpdateClose = ''
        close.textContent = '닫기'
        close.style.cssText = 'padding:4px 12px;border:1px solid var(--risu-theme-darkborderc,#8884);border-radius:8px;font-size:13px;'
        const frame = document.createElement('iframe')
        frame.id = UPDATE_FRAME_ID
        frame.title = '방주 업데이트'
        // (no background here: the screen inside paints its own, to go with its own colour scheme)
        frame.style.cssText = 'display:block;width:100%;height:calc(88vh - 47px);border:0;'
        dialog.append(bar, frame)
        bar.append(title, tab, close)
        document.body.append(dialog)
        const built = dialog
        close.addEventListener('click', () => built.close())
        // closing lets go of the screen inside (it is read anew the next time)
        built.addEventListener('close', () => { frame.src = 'about:blank' })
        // the screen inside asks for the app's sign-in: it is handed the app's own token (nothing else)
        window.addEventListener('message', (event) => {
            if (!isReadyMessage(event, location.origin, frame.contentWindow)) return
            void (async () => {
                let token: string | null = null
                try {
                    const { forageStorage } = await import('src/ts/globalApi.svelte')
                    token = await forageStorage.createAuth()
                } catch { /* the screen inside asks for the password itself */ }
                frame.contentWindow?.postMessage({ type: 'bangju-auth', token: typeof token === 'string' && token ? token : null }, location.origin)
            })()
        })
    }
    const frame = document.getElementById(UPDATE_FRAME_ID) as HTMLIFrameElement | null
    if (frame) frame.src = popupAddress(path)
    if (!dialog.open) dialog.showModal()
}
