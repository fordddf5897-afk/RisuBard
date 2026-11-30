// 방주(E2): 작은 표지의 주소.
// 앱은 서버에 저장된 그림을 `/api/asset/<16진수 이름>`으로 받는다. 같은 이름을 방주의 작은 표지 길로 바꾼다.
// 서버 저장 그림이 아닌 주소(브라우저 안의 그림, 다른 사이트 주소 등)는 바꾸지 않는다.

const SERVER_ASSET = /^\/api\/asset\/((?:[0-9a-f]{2})+)$/i
const SMALL_TYPES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

function decodeHex(hex: string): string {
    const bytes = new Uint8Array(hex.length / 2)
    for (let at = 0; at < bytes.length; at += 1) bytes[at] = Number.parseInt(hex.slice(at * 2, at * 2 + 2), 16)
    return new TextDecoder().decode(bytes)
}

/** The small-cover address for a resolved picture address, or null when there is none to ask for. */
export function smallCoverUrl(resolved: string | null | undefined): string | null {
    const match = typeof resolved === 'string' ? SERVER_ASSET.exec(resolved) : null
    if (!match) return null
    const name = decodeHex(match[1])
    const extension = name.split('.').pop()?.toLowerCase() ?? ''
    if (!name.startsWith('assets/') || !SMALL_TYPES.has(extension)) return null
    return `/api/bangju/cover/${match[1]}`
}
