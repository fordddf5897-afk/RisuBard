// 방주: 챗봇 사이트 기반 작품(K1·K2).
// 사이트(에덴챗 구성 + 루나톡의 규칙 칸·그림 번호·로어북 항목)와 같은 칸에 적은 내용을
// RisuAI가 읽는 봇의 칸으로 옮긴다. 적은 원문은 그대로 봇 안(`extentions.bangju`)에 같이 둔다:
// 같은 화면으로 다시 열어 고칠 수 있고, 옮기는 규칙이 바뀌면 다시 옮길 수 있다.
//
// 이 파일은 앱의 다른 부분을 불러오지 않는다(계산만 한다). 봇에 실제로 적는 일은 siteWorkApply.ts가 한다.
// 값이 없는 봇은 RisuAI 기반이고, 방주는 그런 봇에 아무것도 쓰지 않는다.

export const BANGJU_KEY = 'bangju'
export const SITE_WORK_VERSION = 1

/** 설명 칸 하나로 합칠 때 붙이는 구분용 제목. 모델에 들어가는 글이므로 여기 두 가지뿐이다. */
export const WORLD_HEADING = '[세계관]'
export const characterHeading = (name: string) => `[등장인물: ${name}]`

/**
 * 그림 목록(D-2). 사이트는 올린 그림의 코드와 설명을 뒤에서 모델에 알려 주지만 RisuAI에는 그 장치가 없다.
 * 그래서 설명이 적힌 그림이 있을 때만, 아래 두 줄과 `코드: 설명` 줄들을 항상 켜지는 로어북 항목 하나로 넣는다.
 * 모델에 들어가는 글이고, 문구는 승인받은 그대로다. 한 글자도 승인 없이 바꾸지 않는다.
 */
/** 매 응답 규칙이 비어 있을 때 프리셋 노트를 담는 로어북 항목의 이름. */
export const NOTES_LORE_NAME = '프리셋 노트'
export const IMAGE_LIST_NAME = '그림 목록'
export const IMAGE_LIST_HEADING = '[그림]'
export const IMAGE_LIST_RULE = '답에 그림을 넣을 때는 {{img::코드}} 라고 쓴다. 아래 목록에 있는 코드만 쓴다.'
/** 그림이 이보다 많으면 목록이 길어진다고 알린다. */
export const IMAGE_LIST_WARN = 100

/** 방주가 만든 화면 표시 규칙의 이름 앞머리. 다시 저장할 때 이 앞머리가 붙은 규칙만 갈아 끼운다. */
export const DISPLAY_RULE_MARK = '방주 · '

export interface SiteCharacter {
    id: string
    name: string
    detail: string
    /** Asset path of the character's picture, '' when none. */
    image: string
    imageExt: string
}

export interface SiteAsset {
    id: string
    /** How the text calls the picture (에덴챗: 이미지 코드). Starts as its number. */
    code: string
    path: string
    ext: string
    description: string
    fileName: string
}

export interface SiteStart {
    id: string
    title: string
    description: string
    /** The opening message. */
    body: string
    /** 보조 프롬프트: sent only in chats begun from this start. */
    extra: string
}

export interface SiteLore {
    id: string
    name: string
    content: string
    /** 항상 (에덴챗) · 글로벌 항목 (루나톡). */
    always: boolean
    /** 켜는 키워드 · 키워드. */
    onKeys: string[]
    /** 끄는 키워드 · 금지 키워드. */
    offKeys: string[]
    /** 최근 N턴 안에서 찾기 · 검색 깊이. null = the app's own setting. */
    turns: number | null
    /** 순서 (루나톡: 낮을수록 우선). null = no preference. */
    order: number | null
    /** 최소 턴 (루나톡). */
    minTurn: number | null
    /** 최대 턴 (루나톡). RisuAI has nothing for it; kept here and reported. */
    maxTurn: number | null
}

/**
 * 프리셋 노트(S8): 대화하다가 켜고 끄는 글쓰기 지시. 켜져 있는 동안만 그 내용이 모델에 간다.
 * 켜고 끈 상태는 채팅마다 따로, RisuAI의 채팅 변수(`bangju_note_<id>`: '1' 켬, '0' 끔, 없으면 `on`의 값)에 둔다.
 */
export interface SiteNote {
    id: string
    name: string
    content: string
    /** 새 채팅에서 처음부터 켜 둘지. */
    on: boolean
}

export interface SiteWork {
    version: number
    title: string
    subtitle: string
    intro: string
    comment: string
    genre: string
    tags: string[]
    /** Asset path of the cover, '' when none. */
    cover: string
    /** 상세 설정 (에덴챗) · 배경 세계관 (루나톡). */
    world: string
    characters: SiteCharacter[]
    assets: SiteAsset[]
    /** Index 0 is the 대표 시작상황. */
    starts: SiteStart[]
    lore: SiteLore[]
    /** 매 응답에 적용할 규칙 (루나톡). */
    rule: string
    /** 프리셋 노트(S8). */
    notes: SiteNote[]
}

/** A lorebook entry as RisuAI stores it (the fields this file fills). */
export interface ConvertedLore {
    key: string
    secondkey: string
    insertorder: number
    comment: string
    content: string
    mode: 'normal'
    alwaysActive: boolean
    selective: boolean
    /** Marks entries this conversion made, so saving again replaces only those. */
    extentions: { bangju: true }
}

/** A display-only regex script as RisuAI stores it. It changes what the screen shows, never the stored text or the request. */
export interface ConvertedScript {
    comment: string
    in: string
    out: string
    type: 'editdisplay'
    flag: string
    ableFlag: true
}

export interface ConvertedWork {
    name: string
    desc: string
    firstMessage: string
    alternateGreetings: string[]
    creatorNotes: string
    /**
     * 매 응답 규칙. Stored as the bot's depth prompt at depth 0: RisuAI then sends it at the very end of
     * every request in every chat, whatever preset is in use. (RisuAI's "post history instructions" field
     * is copied into one chat's note only, so a new chat would not get the rule.)
     * 여기 값은 적은 그대로(무작위 문법만 바뀜)이고 화면에 보여 주는 값이다. 봇에 적는 값은 storedRule.
     */
    rule: string
    /** 봇에 실제로 적는 값: 매 응답 규칙 뒤에, 켜져 있을 때만 들어가는 프리셋 노트가 이어진다. 노트가 없으면 rule과 같다. */
    storedRule: string
    /** 쓸 수 있는 프리셋 노트(내용이 있는 것). 내용은 무작위 문법이 바뀐 뒤의 글. */
    presetNotes: SiteNote[]
    tags: string[]
    image: string
    /** [name, path, ext], as in character.additionalAssets. */
    assets: [string, string, string][]
    lore: ConvertedLore[]
    /** 화면 표시 규칙: 사이트 문법으로 적힌 그림·이름표를 화면에서만 바꿔 보여 준다. */
    scripts: ConvertedScript[]
    subtitle: string
    startTitles: string[]
    startDescriptions: string[]
    /** What could not be carried over, in plain words. */
    notes: string[]
}

let counter = 0
export function newId(): string {
    counter += 1
    return `${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function emptySiteWork(): SiteWork {
    return {
        version: SITE_WORK_VERSION,
        title: '', subtitle: '', intro: '', comment: '', genre: '', tags: [], cover: '',
        world: '',
        characters: [{ id: newId(), name: '', detail: '', image: '', imageExt: '' }],
        assets: [],
        starts: [{ id: newId(), title: '', description: '', body: '', extra: '' }],
        lore: [],
        rule: '',
        notes: [],
    }
}

export const emptyNote = (): SiteNote => ({ id: newId(), name: '', content: '', on: false })

export const emptyLore = (): SiteLore => ({ id: newId(), name: '', content: '', always: false, onKeys: [], offKeys: [], turns: null, order: null, minTurn: null, maxTurn: null })

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {})
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null)
const words = (value: unknown): string[] => list(value).map(text).map((item) => item.trim()).filter(Boolean)

/** Splits what was typed in a keyword box (commas or line breaks). */
export function splitKeys(input: string): string[] {
    const seen = new Set<string>()
    for (const part of input.split(/[,\n]/)) {
        const key = part.trim()
        if (key) seen.add(key)
    }
    return [...seen]
}

/** Reads stored site data leniently: a missing or odd field becomes empty, never an error. */
export function sanitizeSiteWork(raw: unknown): SiteWork {
    const value = record(raw)
    const work = emptySiteWork()
    return {
        version: SITE_WORK_VERSION,
        title: text(value.title), subtitle: text(value.subtitle), intro: text(value.intro), comment: text(value.comment),
        genre: text(value.genre), tags: words(value.tags), cover: text(value.cover), world: text(value.world), rule: text(value.rule),
        characters: list(value.characters).map(record).map((item) => ({ id: text(item.id) || newId(), name: text(item.name), detail: text(item.detail), image: text(item.image), imageExt: text(item.imageExt) })),
        assets: list(value.assets).map(record).filter((item) => text(item.path)).map((item) => ({ id: text(item.id) || newId(), code: text(item.code), path: text(item.path), ext: text(item.ext), description: text(item.description), fileName: text(item.fileName) })),
        starts: (() => {
            const starts = list(value.starts).map(record).map((item) => ({ id: text(item.id) || newId(), title: text(item.title), description: text(item.description), body: text(item.body), extra: text(item.extra) }))
            return starts.length ? starts : work.starts
        })(),
        lore: list(value.lore).map(record).map((item) => ({
            id: text(item.id) || newId(), name: text(item.name), content: text(item.content), always: item.always === true,
            onKeys: words(item.onKeys), offKeys: words(item.offKeys), turns: count(item.turns), order: count(item.order), minTurn: count(item.minTurn), maxTurn: count(item.maxTurn),
        })),
        notes: list(value.notes).map(record).map((item) => ({ id: noteId(text(item.id)) || newId(), name: text(item.name), content: text(item.content), on: item.on === true })),
    }
}

/** A note's id as it may appear in a variable name: letters, digits, _ and - only. */
const noteId = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, '')

/** The chat variable that holds whether a note is on in that chat. */
export const noteVariable = (id: string): string => `bangju_note_${noteId(id)}`

/** Whether a note is on, given what its chat variable holds ('null' or anything else = not chosen yet in this chat). */
export const noteIsOn = (note: Pick<SiteNote, 'on'>, value: string | null | undefined): boolean => (value === '1' ? true : value === '0' ? false : note.on)

/** The notes that can do something: the ones with content. A nameless note is called by its number in the form ("노트 2"), as the editor shows it. */
export function usableNotes(work: Pick<SiteWork, 'notes'>): SiteNote[] {
    return work.notes
        .map((note, at) => ({ ...note, id: noteId(note.id), name: note.name.trim() || `노트 ${at + 1}`, content: note.content.trim() }))
        .filter((note) => note.content && note.id)
}

/**
 * 노트 하나를 "켜져 있을 때만 들어가는 글"로 감싼다. RisuAI의 조건 문법이고, 꺼져 있으면 한 글자도 남지 않는다.
 * 방주가 노트 앞뒤에 붙이는 글은 없다(승인: 적은 내용만 그대로). 줄바꿈 하나만 노트를 앞글과 떼어 놓는다.
 *   after: 앞글(매 응답 규칙) 뒤에 이어 붙일 때. 줄바꿈이 앞에 온다.
 *   alone: 노트만 따로 둘 때. 줄바꿈이 뒤에 온다.
 */
function noteBlock(note: SiteNote, place: 'after' | 'alone'): string {
    const condition = `{{getvar::${noteVariable(note.id)}}}::${note.on ? 'isnot::0' : 'is::1'}`
    return `{{#when::keep::${condition}}}${place === 'after' ? `\n${note.content}` : `${note.content}\n`}{{/when}}`
}

/** The site data kept in a bot, or null when the bot is RisuAI-based. */
export function readSiteWork(character: { extentions?: Record<string, unknown> } | null | undefined): SiteWork | null {
    const stored = record(character?.extentions?.[BANGJU_KEY])
    if (stored.base !== 'site') return null
    return sanitizeSiteWork(stored.site)
}

export const isSiteBased = (character: { extentions?: Record<string, unknown> } | null | undefined): boolean =>
    record(character?.extentions?.[BANGJU_KEY]).base === 'site'

/** What goes into `extentions[BANGJU_KEY]`. */
export const siteWorkEntry = (work: SiteWork) => ({ base: 'site' as const, site: work })

/** The pictures a site work brings, as bot assets: the numbered ones first, then one per character. */
export function siteAssets(work: SiteWork): [string, string, string][] {
    const assets: [string, string, string][] = []
    const names = new Set<string>()
    const add = (name: string, path: string, ext: string) => {
        if (!path || !name || names.has(name)) return
        names.add(name)
        assets.push([name, path, ext])
    }
    work.assets.forEach((asset, at) => add(asset.code.trim() || String(at + 1), asset.path, asset.ext))
    for (const character of work.characters) add(character.name.trim(), character.image, character.imageExt)
    return assets
}

/**
 * The bot's picture list after saving the form: pictures the form had put there before are replaced by the
 * form's present ones; pictures added anywhere else (the classic editor, an import) stay, and keep their names.
 */
export function mergeSiteAssets(existing: readonly [string, string, string][] | undefined, before: SiteWork | null, converted: readonly [string, string, string][]): [string, string, string][] {
    const managed = new Set((before ? siteAssets(before) : []).map(([, path]) => path))
    const kept = (existing ?? []).filter((asset) => !managed.has(asset[1]))
    const names = new Set(kept.map((asset) => asset[0]))
    return [...kept, ...converted.filter(([name]) => !names.has(name))]
}

/** The bot's lorebook after saving the form: entries the form made are replaced, every other entry stays. */
export function mergeSiteLore<T extends { extentions?: Record<string, unknown> }>(existing: readonly T[] | undefined, converted: readonly ConvertedLore[]): (T | ConvertedLore)[] {
    return [...(existing ?? []).filter((entry) => entry.extentions?.[BANGJU_KEY] !== true), ...converted]
}

/** The bot's regex scripts after saving the form: the display rules the form made are replaced, every other script stays. */
export function mergeSiteScripts<T extends { comment?: string }>(existing: readonly T[] | undefined, converted: readonly ConvertedScript[]): (T | ConvertedScript)[] {
    return [...(existing ?? []).filter((script) => !(script.comment ?? '').startsWith(DISPLAY_RULE_MARK)), ...converted]
}

/**
 * 에덴챗의 무작위 문법을 RisuAI 문법으로 바꾼다. 붙여 넣은 글 자체가 바뀌므로 몇 곳을 바꿨는지 센다.
 *   {{random:1-100}} → {{randint::1::100}}     (두 수 사이의 정수 하나)
 *   {{pick:A|B|C}}   → {{random::A::B::C}}     (여럿 중 하나)
 * RisuAI 문법({{random::…}}, {{pick::…}})으로 이미 적힌 것은 건드리지 않는다.
 */
export function convertSiteSyntax(input: string): { text: string; changed: number } {
    let changed = 0
    const text = input
        .replace(/\{\{random:\s*(-?\d+)\s*-\s*(-?\d+)\s*\}\}/g, (_full, low: string, high: string) => {
            changed += 1
            return `{{randint::${low}::${high}}}`
        })
        .replace(/\{\{pick:(?!:)([^{}]*)\}\}/g, (_full, body: string) => {
            changed += 1
            const options = body.split('|').map((option) => option.trim()).filter(Boolean)
            return options.length > 1 ? `{{random::${options.join('::')}}}` : (options[0] ?? '')
        })
    return { text, changed }
}

/** The always-on lorebook text that tells the model which pictures exist. '' when no picture has a description. */
export function imageListText(work: SiteWork): string {
    const lines: string[] = []
    const seen = new Set<string>()
    work.assets.forEach((asset, at) => {
        const code = asset.code.trim() || String(at + 1)
        const description = asset.description.trim().replace(/\s+/g, ' ')
        if (!asset.path || !description || seen.has(code)) return
        seen.add(code)
        lines.push(`${code}: ${description}`)
    })
    return lines.length ? [IMAGE_LIST_HEADING, IMAGE_LIST_RULE, ...lines].join('\n') : ''
}

/** 사이트 표시(<<나레이션>>, 줄 맨 앞의 <<이름>>)가 글 어딘가에 쓰였는가. */
const SITE_MARKER = /<<나레이션>>|^[ \t]*<<[^<>\n]{1,40}>>/m

/**
 * 화면 표시 규칙. 저장된 글과 모델에 가는 글은 그대로 두고, 화면에 그릴 때만 바꾼다.
 * 그림 규칙은 올린 그림이 있을 때, 이름표 규칙은 글에 사이트 표시가 쓰였을 때만 만든다.
 */
export function siteDisplayScripts(work: SiteWork, texts: readonly string[]): ConvertedScript[] {
    const script = (name: string, input: string, out: string, flag: string): ConvertedScript => ({ comment: `${DISPLAY_RULE_MARK}${name}`, in: input, out, type: 'editdisplay', flag, ableFlag: true })
    const scripts: ConvertedScript[] = []
    if (work.assets.some((asset) => asset.path)) {
        // 루나톡: {img:번호}. `{{img::코드}}` 안쪽은 건드리지 않는다.
        scripts.push(script('그림 {img:번호}', '(?<!\\{)\\{img:(?!:)\\s*([^{}:\\s]+)\\s*\\}(?!\\})', '{{img::$1}}', 'g'))
        // 에덴챗: <<이미지>> 코드
        scripts.push(script('그림 <<이미지>> 코드', '<<이미지>>[ \\t]*([^\\s<>{}]+)', '{{img::$1}}', 'g'))
    }
    if (texts.some((value) => SITE_MARKER.test(value))) {
        // 지문 표시는 떼기만 한다. 지문은 RisuAI에서 그냥 글이다.
        scripts.push(script('지문 표시 <<나레이션>>', '<<나레이션>>[ \\t]*', '', 'g'))
        // 줄 맨 앞의 <<이름>>은 굵은 이름으로.
        scripts.push(script('이름표 <<이름>>', '^([ \\t]*)<<(?!이미지>>)([^<>\\n]{1,40})>>[ \\t]*', '$1**$2** ', 'gm'))
    }
    return scripts
}

/**
 * RisuAI keeps the entries with a higher number when the lorebook budget runs out.
 * 루나톡 counts the other way (낮을수록 우선), so its order is turned around.
 */
export const DEFAULT_LORE_ORDER = 100
export const loreOrder = (order: number | null): number => (order === null ? DEFAULT_LORE_ORDER : Math.max(0, 1000 - order))

/** Moves the site fields into the fields RisuAI reads. Adds no sentence of its own except the two headings. */
export function convertSiteWork(work: SiteWork): ConvertedWork {
    const notes: string[] = []
    const sections: string[] = []
    // 무작위 문법은 모델에 가는 칸마다 바꾸고, 바꾼 곳을 센다. 적어 둔 원문(봇 안의 사이트 칸)은 그대로다.
    let syntaxChanged = 0
    const moved = (value: string): string => {
        const result = convertSiteSyntax(value)
        syntaxChanged += result.changed
        return result.text
    }
    const world = moved(work.world.trim())
    if (world) sections.push(`${WORLD_HEADING}\n${world}`)
    for (const character of work.characters) {
        const name = character.name.trim()
        const detail = moved(character.detail.trim())
        if (!name && !detail) continue
        sections.push(`${characterHeading(name || '이름 없음')}${detail ? `\n${detail}` : ''}`)
    }

    const starts = work.starts.filter((start) => start.body.trim() || start.title.trim() || start.extra.trim())
    const lore: ConvertedLore[] = []
    for (const entry of work.lore) {
        const name = entry.name.trim()
        if (!name && !entry.content.trim()) continue
        const decorators: string[] = []
        if (!entry.always) {
            if (!entry.onKeys.length) notes.push(`로어북 "${name || '이름 없음'}": 켜는 키워드가 없어서 켜지지 않습니다. 키워드를 넣거나 "항상"으로 바꿔 주세요.`)
            if (entry.offKeys.length) decorators.push(`@@exclude_keys ${entry.offKeys.join(',')}`)
            if (entry.turns !== null && entry.turns > 0) decorators.push(`@@scan_depth ${entry.turns}`)
        }
        if (entry.minTurn !== null && entry.minTurn > 0) decorators.push(`@@activate_only_after ${entry.minTurn}`)
        if (entry.maxTurn !== null && entry.maxTurn > 0) notes.push(`로어북 "${name || '이름 없음'}": 최대 턴(${entry.maxTurn})은 RisuAI에 맞는 기능이 없어 옮기지 못했습니다. 적어 둔 값은 남아 있습니다.`)
        lore.push({
            key: entry.always ? '' : entry.onKeys.join(','),
            secondkey: '',
            insertorder: loreOrder(entry.order),
            comment: name,
            content: [...decorators, moved(entry.content.trim())].join('\n'),
            mode: 'normal',
            alwaysActive: entry.always,
            selective: false,
            extentions: { bangju: true },
        })
    }
    // 보조 프롬프트: only in chats begun from that start. RisuAI has a lorebook mark for exactly that.
    starts.forEach((start, at) => {
        if (!start.extra.trim()) return
        lore.push({
            key: '', secondkey: '', insertorder: DEFAULT_LORE_ORDER,
            comment: `보조 프롬프트 · ${start.title.trim() || `시작 상황 ${at + 1}`}`,
            content: `@@is_greeting ${at}\n${moved(start.extra.trim())}`,
            mode: 'normal', alwaysActive: true, selective: false, extentions: { bangju: true },
        })
    })
    // 그림 목록: 설명이 적힌 그림이 있을 때만. 어떤 그림이 있는지 모델이 알 방법이 이것뿐이다.
    const pictures = work.assets.filter((asset) => asset.path)
    const imageList = imageListText(work)
    if (imageList) {
        lore.push({
            key: '', secondkey: '', insertorder: DEFAULT_LORE_ORDER, comment: IMAGE_LIST_NAME, content: imageList,
            mode: 'normal', alwaysActive: true, selective: false, extentions: { bangju: true },
        })
    } else if (pictures.length) {
        notes.push('그림에 설명이 하나도 없어서 그림 목록을 만들지 않았습니다. 모델은 어떤 그림이 있는지 모릅니다. 미디어 에셋 탭에서 설명을 적으면 목록이 만들어집니다.')
    }
    const undescribed = pictures.filter((asset) => !asset.description.trim()).length
    if (imageList && undescribed) notes.push(`설명이 없는 그림 ${undescribed}장은 그림 목록에서 뺐습니다. 직접 적은 곳에서는 그대로 나옵니다.`)
    if (pictures.length > IMAGE_LIST_WARN) notes.push(`그림이 ${pictures.length}장입니다. 그림 목록이 길어져서 답할 때마다 그만큼 입력 토큰을 씁니다.`)

    const tags: string[] = []
    for (const tag of [work.genre, ...work.tags]) {
        const clean = tag.trim().replace(/^#/, '')
        if (clean && !tags.includes(clean)) tags.push(clean)
    }
    const assets = siteAssets(work)
    const codes = work.assets.map((asset, at) => asset.code.trim() || String(at + 1))
    const repeated = codes.filter((code, at) => codes.indexOf(code) !== at)
    if (repeated.length) notes.push(`그림 코드가 겹칩니다: ${[...new Set(repeated)].join(', ')}. 겹친 그림은 먼저 올린 것만 불립니다.`)

    const bodies = starts.map((start) => moved(start.body))
    const rule = moved(work.rule.trim())
    // 프리셋 노트: 매 응답 규칙이 있으면 그 바로 뒤에 이어 붙인다(같은 자리, 맨 끝).
    // 규칙이 비어 있으면 노트만 맨 끝에 들어가는 로어북 항목 하나로 둔다. 다 꺼져 있으면 그 항목은 빈 글이 되어 들어가지 않는다.
    const presetNotes = usableNotes(work).map((note) => ({ ...note, content: moved(note.content) }))
    const storedRule = rule && presetNotes.length ? rule + presetNotes.map((note) => noteBlock(note, 'after')).join('') : rule
    if (!rule && presetNotes.length) {
        lore.push({
            key: '', secondkey: '', insertorder: DEFAULT_LORE_ORDER, comment: NOTES_LORE_NAME, content: `@@depth 0\n${presetNotes.map((note) => noteBlock(note, 'alone')).join('')}`,
            mode: 'normal', alwaysActive: true, selective: false, extentions: { bangju: true },
        })
    }
    const blankNotes = work.notes.length - presetNotes.length
    if (blankNotes > 0) notes.push(`내용이 빈 프리셋 노트 ${blankNotes}개는 넣지 않았습니다.`)
    if (syntaxChanged) notes.push(`에덴챗 무작위 문법 ${syntaxChanged}곳을 RisuAI 문법으로 바꿨습니다({{random:1-100}} → {{randint::1::100}}, {{pick:A|B}} → {{random::A::B}}). 바뀐 글은 아래 칸에 그대로 보입니다.`)
    const scripts = siteDisplayScripts(work, [sections.join('\n'), ...bodies, ...lore.map((entry) => entry.content), rule])

    return {
        name: work.title.trim() || '이름 없는 작품',
        desc: sections.join('\n\n'),
        firstMessage: bodies[0] ?? '',
        alternateGreetings: bodies.slice(1),
        creatorNotes: [work.intro.trim(), work.comment.trim()].filter(Boolean).join('\n\n'),
        rule,
        storedRule,
        presetNotes,
        tags,
        image: work.cover || work.characters.find((character) => character.image)?.image || '',
        assets,
        lore,
        scripts,
        subtitle: work.subtitle.trim(),
        startTitles: starts.map((start) => start.title.trim()),
        startDescriptions: starts.map((start) => start.description.trim()),
        notes,
    }
}
