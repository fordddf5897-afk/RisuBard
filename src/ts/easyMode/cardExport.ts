// 방주: 작품 화면의 "카드 내보내기".
// 카드의 내용을 만드는 일은 RisuBard의 것(exportCharacterCard)을 그대로 부른다. 여기에는 네 가지만 있다.
//  1) "내보내도 되는가": RisuBard의 기존 화면은 만든 사람이 아래 라이선스를 건 봇에는 내보내기 버튼을 보여 주지 않는다.
//     간편 모드도 같은 규칙을 따른다(버튼은 보이되 눌리지 않고, 까닭을 말한다).
//  2) "어떤 파일로": RisuBard의 형식 고르는 창은 "지금 선택된 캐릭터"가 있다고 믿고 그려져서, 캐릭터를 선택해 두지 않는
//     간편 모드의 작품 화면에서는 뜨다가 멈춘다(2026-12-18 시험에서 확인). 그래서 고르는 곳은 방주가 작품 화면 안에 둔다.
//     고를 수 있는 것은 RisuBard의 창과 같다(Character Card V3의 CHARX · CHARX-JPEG · PNG · JSON, 그리고 V2).
//  3) "파일 이름": RisuBard가 붙이는 이름과 같게.
//  4) "진행을 알리는 글": RisuBard가 영어로 알려 주는 단계를 우리말로.
// 파일을 사용자에게 넘기는 길은 cardExportRun.ts에 있다(바깥 페이지와 팝업을 쓰지 않는 까닭도 거기에).
const RESTRICTED = ['CC BY-NC-SA 4.0', 'CC BY-SA 4.0', 'CC BY-ND 4.0', 'CC BY-NC-ND 4.0']

/** Why this bot cannot be exported; '' when it can. */
export function exportRefusal(license: unknown): string {
    if (typeof license !== 'string' || !RESTRICTED.includes(license)) return ''
    return `만든 사람이 건 라이선스(${license}) 때문에 내보낼 수 없습니다. 기존 화면에서도 같은 규칙입니다.`
}

export interface ExportKind {
    id: 'charx' | 'charx-jpeg' | 'png' | 'json' | 'png-v2'
    /** Short, so that it never needs more than one line. */
    name: string
    /** Said under the name; this one may wrap. */
    about: string
    /** What RisuBard's exportCharacterCard takes. */
    type: 'charx' | 'charxJpeg' | 'png' | 'json'
    spec: 'v3' | 'v2'
}

/** The same kinds RisuBard's own window offers, in the order of its list (V2 last, as the old one). */
export const EXPORT_KINDS: readonly ExportKind[] = [
    { id: 'charx', name: 'CHARX (권장)', about: '그림과 에셋까지 한 파일에 담습니다.', type: 'charx', spec: 'v3' },
    { id: 'charx-jpeg', name: 'CHARX-JPEG', about: 'CHARX와 같은 내용이고, 겉모양만 그림 파일(.jpeg)입니다.', type: 'charxJpeg', spec: 'v3' },
    { id: 'png', name: 'PNG 카드', about: '표지 그림 안에 설정을 담은 카드입니다.', type: 'png', spec: 'v3' },
    { id: 'json', name: 'JSON', about: '글 파일 하나입니다.', type: 'json', spec: 'v3' },
    { id: 'png-v2', name: 'PNG 카드 · 옛 V2 형식', about: '옛 프로그램용입니다. 일부 내용이 빠질 수 있습니다.', type: 'png', spec: 'v2' },
]

/** The words over the choices. `hasAssets`: the bot uses several pictures or other assets (RisuBard then advises CHARX). */
export function exportQuestion(hasAssets: boolean): string {
    return `어떤 파일로 내보낼지 골라 주세요. 작품은 바뀌지 않습니다.${hasAssets ? ' 이 작품은 그림 같은 에셋을 여러 개 씁니다. 다 담으려면 CHARX가 좋습니다.' : ''}`
}

/**
 * The file's name, the way RisuBard's own export names it (characterCards.ts: characters a file name cannot hold become "_",
 * dots and spaces at the end go, an empty name becomes "character"; CHARX-JPEG is "<name> charx.jpeg").
 * JSON is not here: RisuBard hands that file over itself, under its own name.
 */
export function exportFileName(name: unknown, type: ExportKind['type']): string {
    const base = (typeof name === 'string' ? name : '').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim().replace(/[. ]+$/, '') || 'character'
    if (type === 'charxJpeg') return `${base} charx.jpeg`
    return `${base}.${type === 'charx' ? 'charx' : type === 'json' ? 'json' : 'png'}`
}

/** 1536 → "1.5KB", 12.3MB, 1.20GB. */
export function exportSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0KB'
    if (bytes < 1024 * 1024) return `${Math.max(0.1, bytes / 1024).toFixed(1)}KB`
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)}GB`
}

/**
 * The line shown while the file is being made. `step` is what RisuBard's export reports ("Loading... (Adding Assets)" and the
 * like), `percent` its number, `bytes` how much of the file has been gathered so far.
 */
export function exportProgressLine(step: unknown, percent: number, bytes: number): string {
    const words = typeof step === 'string' ? step : ''
    const stage = /Adding Assets/i.test(words) ? '에셋 담는 중'
        : /Adding Emotions/i.test(words) ? '감정 그림 담는 중'
        : /Writing/i.test(words) ? '파일 마무리하는 중'
        : words.replace(/^Loading\.\.\.\s*/i, '').replace(/^\((.*)\)$/, '$1').trim() || '준비하는 중'
    const share = Number.isFinite(percent) && percent > 0 && percent < 100 ? ` ${Math.floor(percent)}%` : ''
    return `카드 파일을 만드는 중입니다 · ${stage}${share}${bytes > 0 ? ` · 지금까지 ${exportSize(bytes)}` : ''}`
}

/** Said when the file has been handed to the browser. */
export function exportDoneLine(fileName: string, bytes: number): string {
    return `"${fileName}"${bytes > 0 ? ` (${exportSize(bytes)})` : ''}을(를) 브라우저에 넘겼습니다. 브라우저의 다운로드 폴더에 있습니다.`
}
