// 방주: 글을 클립보드에 넣기. https가 아니어도 된다(NAS는 http로 여는 일이 많고, 그때 브라우저의 클립보드 기능은 없다).
function copyTheOldWay(text: string): boolean {
    const box = document.createElement('textarea')
    box.value = text
    box.setAttribute('readonly', '')
    box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
    document.body.appendChild(box)
    box.select()
    let done = false
    try { done = document.execCommand('copy') } catch { done = false }
    box.remove()
    return done
}
/** False: this browser would not; the text has to be picked by hand. */
export async function copyText(text: string): Promise<boolean> {
    try { await navigator.clipboard.writeText(text); return true } catch { return copyTheOldWay(text) }
}
