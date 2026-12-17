// 방주: 작품 화면의 "카드 내보내기".
// 파일을 만드는 일은 RisuBard의 것(exportCharacterCard)을 그대로 부른다. 여기에는 두 가지만 있다.
//  1) "내보내도 되는가": RisuBard의 기존 화면은 만든 사람이 아래 라이선스를 건 봇에는 내보내기 버튼을 보여 주지 않는다.
//     간편 모드도 같은 규칙을 따른다(버튼은 보이되 눌리지 않고, 까닭을 말한다).
//  2) "어떤 파일로": RisuBard의 형식 고르는 창은 "지금 선택된 캐릭터"가 있다고 믿고 그려져서, 캐릭터를 선택해 두지 않는
//     간편 모드의 작품 화면에서는 뜨다가 멈춘다(2026-12-18 시험에서 확인). 그 창 때문에 캐릭터를 선택 상태로 바꾸면
//     "최근 대화" 순서가 바뀌는 등 내보내기와 상관없는 것이 달라지므로, 고르는 창만 방주가 따로 띄운다.
//     고를 수 있는 것은 RisuBard의 창과 같다(Character Card V3의 CHARX · CHARX-JPEG · PNG · JSON, 그리고 V2).
const RESTRICTED = ['CC BY-NC-SA 4.0', 'CC BY-SA 4.0', 'CC BY-ND 4.0', 'CC BY-NC-ND 4.0']

/** Why this bot cannot be exported; '' when it can. */
export function exportRefusal(license: unknown): string {
    if (typeof license !== 'string' || !RESTRICTED.includes(license)) return ''
    return `만든 사람이 건 라이선스(${license}) 때문에 내보낼 수 없습니다. 기존 화면에서도 같은 규칙입니다.`
}

export interface ExportKind {
    label: string
    /** What RisuBard's exportCharacterCard takes. */
    type: 'charx' | 'charxJpeg' | 'png' | 'json'
    spec: 'v3' | 'v2'
}

/** The same kinds RisuBard's own window offers, in the order of its list (V2 last, as the old one). */
export const EXPORT_KINDS: readonly ExportKind[] = [
    { label: 'CHARX — 그림과 에셋까지 한 파일에 (권장)', type: 'charx', spec: 'v3' },
    { label: 'CHARX-JPEG — CHARX와 같은 내용, 그림 파일(.jpeg) 모양', type: 'charxJpeg', spec: 'v3' },
    { label: 'PNG 카드 — 표지 그림에 설정을 담은 카드', type: 'png', spec: 'v3' },
    { label: 'JSON — 글 파일 하나', type: 'json', spec: 'v3' },
    { label: 'PNG 카드 (옛 V2 형식) — 옛 프로그램용, 일부 내용이 빠질 수 있음', type: 'png', spec: 'v2' },
]
export const EXPORT_CANCEL = '취소'
export const exportChoices = (): string[] => [...EXPORT_KINDS.map((kind) => kind.label), EXPORT_CANCEL]

/** The words over the choices. `hasAssets`: the bot uses several pictures or other assets (RisuBard then advises CHARX). */
export function exportQuestion(name: unknown, hasAssets: boolean): string {
    const shown = (typeof name === 'string' ? name.trim() : '') || '이름 없는 작품'
    return `"${shown}"을(를) 어떤 파일로 내보낼까요? 작품은 바뀌지 않습니다.${hasAssets ? ' 이 작품은 그림 같은 에셋을 여러 개 씁니다. 다 담으려면 CHARX가 좋습니다.' : ''}`
}

/** The kind for the answer of the choosing window (the number of the chosen line); null when it was closed or "취소". */
export function pickedExportKind(answer: unknown): ExportKind | null {
    if (!/^\d+$/.test(String(answer))) return null
    return EXPORT_KINDS[Number(answer)] ?? null
}
