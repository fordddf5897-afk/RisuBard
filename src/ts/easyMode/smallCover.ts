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

// ---- 에셋 미리보기의 작은 그림 ----
// 모듈·봇의 에셋 목록과 그림 뷰어의 격자는 그림을 여러 장 한꺼번에 보여 준다. 거기서는 원본(한 장에 수 MB일 수 있다) 대신
// 서버가 줄여 둔 작은 그림을 받는다. 크게 볼 때와 대화 본문 안의 그림은 원본 그대로다(여기서 건드리지 않는다).

/** The side of the small pictures in previews of assets (must be one the server makes: cover-routes.cjs). */
export const PREVIEW_SIDE = 256

/** For a preview: the address of the small version of a stored picture, or the address given when there is no small version to ask for. */
export function previewUrl(resolved: string): string {
    const small = smallCoverUrl(resolved)
    return small ? `${small}?side=${PREVIEW_SIDE}` : resolved
}

/**
 * For the <img> of a preview: when the small version cannot be had (the server could not read the picture),
 * the original is shown instead — once for that original, so that a picture that is broken itself does not loop.
 */
export function showOriginalOnError(original: string): (event: Event) => void {
    return (event) => {
        const img = event.currentTarget as HTMLImageElement | null
        if (!img || !original || img.dataset.bangjuOriginal === original) return
        img.dataset.bangjuOriginal = original
        img.src = original
    }
}
