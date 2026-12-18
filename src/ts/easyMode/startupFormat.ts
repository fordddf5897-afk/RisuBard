// 방주: 크기와 시간을 화면에 적는 글로 바꾼다(시작 화면의 줄과 여는 시간 기록이 같이 쓴다). 계산만 한다.
export function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0KB'
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`
    const mb = bytes / (1024 * 1024)
    return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)}MB`
}

export function formatSeconds(ms: number): string {
    const seconds = Math.max(0, ms) / 1000
    if (seconds < 10) return `${seconds.toFixed(1)}초`
    if (seconds < 60) return `${Math.round(seconds)}초`
    return `${Math.floor(seconds / 60)}분 ${Math.round(seconds % 60)}초`
}
