// 방주: 작품 하나가 "앱을 열 때 받는 저장 파일"에서 차지하는 크기.
// 대화 내용과 그림 파일은 들어 있지 않다(채팅을 열 때, 그림을 볼 때 따로 받는다).
// /bangju/size 화면("무엇이 큰가")의 봇 크기와 같은 뜻의 숫자다. 보관함의 용량(디스크, 대화·그림 포함)과는 다르다.

/** Bytes the text takes as UTF-8, without building the bytes. */
export function utf8Length(text: string): number {
    let bytes = 0
    for (let at = 0; at < text.length; at += 1) {
        const code = text.charCodeAt(at)
        if (code < 0x80) bytes += 1
        else if (code < 0x800) bytes += 2
        else if (code >= 0xd800 && code <= 0xdbff && at + 1 < text.length) { bytes += 4; at += 1 }
        else bytes += 3
    }
    return bytes
}

/** The size of one bot without its conversations. */
export function sizeOfCharacter(character: object | null | undefined): number {
    if (!character || typeof character !== 'object') return 0
    try {
        return utf8Length(JSON.stringify({ ...(character as Record<string, unknown>), chats: undefined }) ?? '')
    } catch {
        return 0
    }
}

export function formatBytes(bytes: number): string {
    const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
    if (value >= 1048576) return `${(value / 1048576).toFixed(value >= 104857600 ? 0 : 1)}MB`
    if (value >= 1024) return `${Math.round(value / 1024)}KB`
    return `${value}B`
}
