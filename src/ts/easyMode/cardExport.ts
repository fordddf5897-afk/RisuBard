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
    id: 'charx' | 'charx-jpeg' | 'png' | 'json' | 'json-lean' | 'png-v2'
    /** Short, so that it never needs more than one line. */
    name: string
    /** Said under the name; this one may wrap. */
    about: string
    /** What RisuBard's exportCharacterCard takes. */
    type: 'charx' | 'charxJpeg' | 'png' | 'json'
    spec: 'v3' | 'v2'
    /** The copy handed to the export has its extra pictures taken out first (the cover stays). */
    lean?: boolean
}

/** The same kinds RisuBard's own window offers, in the order of its list (V2 last, as the old one). */
export const EXPORT_KINDS: readonly ExportKind[] = [
    { id: 'charx', name: 'CHARX (권장)', about: '그림과 에셋까지 한 파일에 담습니다.', type: 'charx', spec: 'v3' },
    { id: 'charx-jpeg', name: 'CHARX-JPEG', about: 'CHARX와 같은 내용이고, 겉모양만 그림 파일(.jpeg)입니다.', type: 'charxJpeg', spec: 'v3' },
    { id: 'png', name: 'PNG 카드', about: '표지 그림 안에 설정을 담은 카드입니다.', type: 'png', spec: 'v3' },
    { id: 'json', name: 'JSON', about: '글 파일 하나입니다. 그림과 에셋도 전부 글자로 바꿔 그 안에 넣습니다.', type: 'json', spec: 'v3' },
    { id: 'json-lean', name: 'JSON · 에셋 빼고', about: '설정, 로어북, 시작 상황 같은 글과 표지 그림만 담습니다. 추가 그림과 감정 그림은 빠집니다.', type: 'json', spec: 'v3', lean: true },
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

// ---- JSON과 에셋의 크기 (g36) ----
// JSON 카드는 에셋을 전부 글자(base64)로 바꿔 글 한 덩어리에 넣는다(RisuBard의 exportCharacterCard, RisuAI도 같다).
// 브라우저가 만들 수 있는 글 한 덩어리의 길이에는 한계가 있어서(크롬: 약 5억 3천만 글자), 에셋이 큰 작품은 다 읽은 끝에
// "Invalid string length"로 멈춘다(2026-12-19 사용자의 원본). base64는 원래 크기의 4/3이므로 에셋이 약 400MB를 넘으면 안 된다.
// 여유를 두고 350MB부터 막는다. 크기는 서버에 물어서 안다(파일은 열지 않는다). 모르면 막지 않고, 실패했을 때 까닭을 말한다.
// 앱의 "이미지 압축"이 켜져 있으면 png·jpg·gif·bmp는 들어가면서 줄어든다(얼마나 줄지는 미리 알 수 없다). 그래서 막는 것은
// "줄지 않는 것만으로도 넘는" 작품뿐이고, 줄면 될 수도 있는 작품은 막지 않고 그렇다고 말해 준다.
export const JSON_ASSET_LIMIT = 350 * 1024 * 1024

interface AssetHolder { image?: unknown; emotionImages?: unknown; additionalAssets?: unknown; ccAssets?: unknown }
const pathOf = (value: unknown): string => (typeof value === 'string' && value.startsWith('assets/') ? value : '')

/** The stored files a JSON export of this bot would turn into text: the cover, the emotion pictures, the additional assets. Each once. */
export function exportAssetPaths(bot: AssetHolder | null | undefined): string[] {
    const paths = new Set<string>()
    const add = (value: unknown) => { const path = pathOf(value); if (path) paths.add(path) }
    add(bot?.image)
    for (const list of [bot?.emotionImages, bot?.additionalAssets]) {
        if (Array.isArray(list)) for (const item of list) if (Array.isArray(item)) add(item[1])
    }
    if (Array.isArray(bot?.ccAssets)) for (const item of bot.ccAssets) add((item as { uri?: unknown } | null)?.uri)
    return [...paths]
}

/** The name the server knows a stored file by (the hex of its path), the same form the small-picture requests use. */
export function assetHexKey(path: string): string {
    return [...new TextEncoder().encode(path)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * What is known about the size of the assets a JSON export would turn into text.
 * `certain`: how much of it is sure to go in at its full size. With the app's image compression on (설정의 "이미지 압축", on by
 * default) png·jpg·gif·bmp are made smaller on the way in and nobody can tell beforehand by how much; webp, avif and
 * everything that is not a picture go in as they are. With it off, everything does.
 */
export interface AssetSizes { total: number; certain: number; count: number; compression: boolean }

/** Extensions of stored files the app's image compression makes smaller (compressImage: JPEG, PNG, GIF, BMP). */
const SHRUNK = new Set(['png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp'])

/** From the server's answer (the sum, the count, sums by extension) and the app's setting. A file without an extension may be a picture: it is not counted as certain. */
export function assetSizes(answer: { bytes: number; known: number; byExt?: Record<string, number> | null }, compression: boolean): AssetSizes {
    const total = Math.max(0, Number(answer.bytes) || 0)
    let certain = total
    if (compression) {
        certain = 0
        // (an answer without sums by extension: nothing is certain)
        for (const [ext, bytes] of Object.entries(answer.byExt ?? {})) if (ext && !SHRUNK.has(ext)) certain += Math.max(0, Number(bytes) || 0)
    }
    return { total, certain: Math.min(certain, total), count: Math.max(0, Number(answer.known) || 0), compression }
}

/** Why the whole bot cannot be made into one JSON file; '' when it can, when it may, or when the size is not known. */
export function jsonRefusal(sizes: AssetSizes | null): string {
    if (!sizes || !(sizes.certain > JSON_ASSET_LIMIT)) return ''
    const size = sizes.certain < sizes.total ? `${exportSize(sizes.total)}이고 그중 그림 압축으로 줄지 않는 것만 ${exportSize(sizes.certain)}` : exportSize(sizes.total)
    return `이 작품은 에셋이 ${size}라서 JSON 한 파일로는 만들 수 없습니다(브라우저가 만들 수 있는 글의 길이를 넘습니다). CHARX로 내보내거나 "JSON · 에셋 빼고"를 쓰세요.`
}

/** What the JSON choice says about itself once the size of the assets is known ('' when there is nothing to say). */
export function jsonAbout(sizes: AssetSizes | null): string {
    if (!sizes || sizes.total <= 0) return ''
    const head = `이 작품의 에셋 ${sizes.count}개(${exportSize(sizes.total)})가 글자로 바뀌어 들어`
    const file = exportSize(Math.round(sizes.total * 4 / 3))
    if (!sizes.compression) return `${head}가 파일은 약 ${file}가 됩니다.`
    if (sizes.total > JSON_ASSET_LIMIT) return `${head}갑니다. 앱의 그림 압축이 켜져 있어 얼마나 줄지는 만들어 봐야 압니다. 줄어든 뒤에도 너무 크면 만들지 못하고, 그때는 까닭을 알려 드립니다. 확실한 것은 CHARX입니다.`
    return `${head}가 파일은 많아야 약 ${file}입니다(앱의 그림 압축이 켜져 있어 더 작아질 수 있습니다).`
}

/** Said when the export failed because the text got too long after all (the size was not known beforehand). */
export const JSON_TOO_LONG = '에셋이 너무 커서 JSON 한 파일로는 만들 수 없습니다(브라우저가 만들 수 있는 글의 길이를 넘었습니다). CHARX로 내보내거나 "JSON · 에셋 빼고"를 쓰세요. 작품은 그대로입니다.'

/** The copy for "JSON · 에셋 빼고": the same bot without its emotion pictures and additional assets (the cover stays). The original is not touched. */
export function leanCopy<T extends AssetHolder>(copy: T): T {
    return { ...copy, emotionImages: [], additionalAssets: [], ccAssets: [] }
}

