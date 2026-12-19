import { describe, expect, test } from 'vitest'
import {
    BOT_CAST_PROMPT, BOT_LINE_PROMPT, BOT_MATERIAL_LIMIT, CAST_EXCERPT, CAST_NAME_LIMIT, CAST_NOTE_LIMIT, LINE_LIMIT,
    castMaterial, castMessages, castSendingLine, cleanCast, lineMaterial, lineMessages, readCastAnswer, readLineAnswer, CAST_EDIT_HINT, castAsText } from './botIntro'
import { EASY_META_KEY, readEasyMeta, withEasyMeta } from './works'

const lore = (comment: string, content: string, extra: Record<string, unknown> = {}) => ({ key: '', comment, content, mode: 'normal', ...extra })

describe('asking the sub model for a bot\'s one-line introduction', () => {
    test('the instruction is the text the user approved, letter for letter', () => {
        expect(BOT_LINE_PROMPT).toBe([
            '아래는 캐릭터 챗봇의 설정 일부입니다. 이 챗봇이 어떤 작품인지 한국어로 한 문장(60자 이내)의 소개를 써 주세요.',
            '- 설정에 있는 것만 씁니다. 없는 내용을 지어내지 않습니다.',
            '- 누가 나오고 어떤 상황인지가 드러나게 씁니다.',
            '- 인사말, 머리말, 따옴표 없이 소개 한 문장만 출력합니다.',
        ].join('\n'))
    })

    test('the model receives that text and the part of the bot, and nothing else', () => {
        const bot = { name: '  달빛 여관  ', desc: '여관 주인 미라와 손님들의 이야기.', firstMessage: '"어서 오세요."', globalLore: [lore('비밀', '로어북의 비밀 내용')], creatorNotes: '제작자의 말', personality: '성격 칸', chats: [{ message: [{ data: '대화 내용' }] }], image: 'assets/x.png' }
        const messages = lineMessages(bot)
        expect(messages).toEqual([
            { role: 'system', content: BOT_LINE_PROMPT },
            { role: 'user', content: '챗봇 이름: 달빛 여관\n설명의 앞부분:\n여관 주인 미라와 손님들의 이야기.\n첫 메시지의 앞부분:\n"어서 오세요."' },
        ])
        const sent = JSON.stringify(messages)
        for (const kept of ['로어북의 비밀 내용', '제작자의 말', '성격 칸', '대화 내용', 'assets/x.png']) expect(sent).not.toContain(kept)
    })

    test('the whole never passes the limit: the description is cut first, the first message keeps a share', () => {
        const sent = lineMaterial({ name: '긴 봇', desc: '가'.repeat(20000), firstMessage: '나'.repeat(20000) })
        expect(sent.length).toBe(BOT_MATERIAL_LIMIT)
        expect(sent).toContain('\n첫 메시지의 앞부분:\n나나나')
        expect((sent.match(/나/g) ?? []).length).toBeGreaterThan(1400)
        expect((sent.match(/가/g) ?? []).length).toBeGreaterThan(4000)
        // a bot with a short description: the first message gets the room that is left
        const short = lineMaterial({ name: '짧은 봇', desc: '짧다', firstMessage: '나'.repeat(20000) })
        expect(short.length).toBe(BOT_MATERIAL_LIMIT)
        // nothing but a name
        expect(lineMaterial({ name: '', desc: '', firstMessage: undefined })).toBe('챗봇 이름: (이름 없음)')
        expect(lineMaterial({ name: '봇', desc: 7, firstMessage: null })).toBe('챗봇 이름: 봇')
    })

    test('the answer: its first line that says something, without quotes; kept within the limit', () => {
        expect(readLineAnswer('\n  "여관 주인 미라와 수상한 손님들의 하룻밤 이야기."  \n덧붙임')).toBe('여관 주인 미라와 수상한 손님들의 하룻밤 이야기.')
        expect(readLineAnswer('「달빛 아래의 여관」')).toBe('달빛 아래의 여관')
        expect(readLineAnswer('가'.repeat(500))).toHaveLength(LINE_LIMIT)
        expect(readLineAnswer('   \n  ')).toBe('')
        expect(readLineAnswer(undefined)).toBe('')
    })
})

describe('asking the sub model for a bot\'s cast', () => {
    test('the instruction is the text the user approved, letter for letter', () => {
        expect(BOT_CAST_PROMPT).toBe([
            '아래는 캐릭터 챗봇의 이름과 설정 자료입니다. 이 자료에서 등장인물(사람이나 인격이 있는 존재)만 골라 한국어로 정리해 주세요.',
            '- 자료에 있는 것만 적습니다. 없는 인물을 지어내지 않습니다.',
            '- 장소, 물건, 단체, 규칙, 세계관 설명처럼 인물이 아닌 것은 적지 않습니다.',
            '- 한 줄에 한 명씩 적습니다. 자료에 설명할 내용이 있으면 "이름: 한 줄 설명"으로, 이름밖에 없으면 이름만 적습니다.',
            '- 인물이면 빠짐없이 모두 적습니다. 사용자(주인공) 자신은 적지 않습니다.',
            '- 인사말, 머리말, 목록 기호 없이 그 줄들만 출력합니다.',
        ].join('\n'))
    })

    const bot = {
        name: '왕립 학원', desc: '설명 칸의 긴 설정', firstMessage: '첫 메시지의 글',
        globalLore: [
            lore('아리아', '학생회장.\n  차갑지만   정이 많다.'),
            lore('', '열쇠로만 불리는 항목', { key: '검은 달, 조직' }),
            lore('인물 폴더', '', { mode: 'folder' }),
            lore('', '', {}),
            'not an entry',
        ],
        chats: [{ message: [{ data: '대화 내용' }] }], image: 'assets/x.png',
    }

    test('the model receives that text and the list of lore entries — names and the beginning of each content — and nothing else', () => {
        const messages = castMessages(bot)
        expect(messages).toEqual([
            { role: 'system', content: BOT_CAST_PROMPT },
            { role: 'user', content: '챗봇 이름: 왕립 학원\n로어북 항목 3개:\n[아리아] 학생회장. 차갑지만 정이 많다.\n[검은 달, 조직] 열쇠로만 불리는 항목\n[이름 없는 항목]' },
        ])
        const sent = JSON.stringify(messages)
        for (const kept of ['설명 칸의 긴 설정', '첫 메시지의 글', '대화 내용', 'assets/x.png', '인물 폴더']) expect(sent).not.toContain(kept)
    })

    test('with names only, no content of any entry is sent', () => {
        const material = castMaterial(bot, BOT_MATERIAL_LIMIT, true)
        expect(material).toEqual({ text: '챗봇 이름: 왕립 학원\n로어북 항목 3개:\n[아리아]\n[검은 달, 조직]\n[이름 없는 항목]', from: 'lore', entries: 3, sent: 3, excerpts: false })
        expect(castMessages(bot, true)?.[1].content).toBe(material.text)
    })

    test('each entry sends at most the first hundred characters of its content', () => {
        const material = castMaterial({ name: '봇', globalLore: [lore('긴 항목', '가'.repeat(5000)), lore('짧은 항목', '나')] })
        expect(material.text).toBe(`챗봇 이름: 봇\n로어북 항목 2개:\n[긴 항목] ${'가'.repeat(CAST_EXCERPT)}\n[짧은 항목] 나`)
        expect(material.excerpts).toBe(true)
    })

    test('when the room runs out the content is cut first, so that every name still goes; then the names themselves', () => {
        // 300 entries: all names fit, each content gets an equal, smaller share
        const many = castMaterial({ name: '큰 봇', globalLore: Array.from({ length: 300 }, (_, at) => lore(`인물${at}`, '다'.repeat(400))) })
        expect(many.text.length).toBeLessThanOrEqual(BOT_MATERIAL_LIMIT)
        expect([many.sent, many.entries, many.excerpts]).toEqual([300, 300, true])
        expect(many.text).toContain('[인물299] 다')
        const perEntry = (many.text.match(/다/g) ?? []).length / 300
        expect(perEntry).toBeGreaterThanOrEqual(10)
        expect(perEntry).toBeLessThan(CAST_EXCERPT)
        // 700 entries: the names alone nearly fill the room, so only names go
        const more = castMaterial({ name: '더 큰 봇', globalLore: Array.from({ length: 700 }, (_, at) => lore(`인물${at}`, '다'.repeat(400))) })
        expect(more.text.length).toBeLessThanOrEqual(BOT_MATERIAL_LIMIT)
        expect([more.sent, more.excerpts]).toEqual([700, false])
        expect(more.text).not.toContain('다')
        // 3000 entries: not even every name fits; as many as fit go, whole, and it says how many
        const most = castMaterial({ name: '가장 큰 봇', globalLore: Array.from({ length: 3000 }, (_, at) => lore(`인물${at}`, '다'.repeat(400))) })
        expect(most.text.length).toBeLessThanOrEqual(BOT_MATERIAL_LIMIT)
        expect(most.sent).toBeLessThan(3000)
        expect(most.sent).toBeGreaterThan(500)
        expect(most.entries).toBe(3000)
        expect(most.text.endsWith(`[인물${most.sent - 1}]`)).toBe(true)
        expect(castSendingLine(most, false)).toBe(`로어북 항목 3000개 가운데 앞의 ${most.sent}개의 이름만 보냅니다.`)
    })

    test('a bot with no lore entries sends the beginning of its description instead; with names only it sends nothing', () => {
        const plain = { name: '단독 봇', desc: '미라는 여관 주인이다. '.repeat(1000), firstMessage: '첫 메시지', globalLore: [lore('폴더', '', { mode: 'folder' })] }
        const material = castMaterial(plain)
        expect(material.from).toBe('description')
        expect(material.text.startsWith('챗봇 이름: 단독 봇\n설명의 앞부분:\n미라는 여관 주인이다.')).toBe(true)
        expect(material.text.length).toBe(BOT_MATERIAL_LIMIT)
        expect(material.text).not.toContain('첫 메시지')
        expect(castMaterial(plain, BOT_MATERIAL_LIMIT, true)).toEqual({ text: '', from: 'none', entries: 0, sent: 0, excerpts: false })
        expect(castMessages(plain, true)).toBeNull()
        expect(castMessages({ name: '빈 봇' })).toBeNull()
    })

    test('what the page says will be sent', () => {
        expect(castSendingLine(castMaterial(bot), false)).toBe('로어북 항목 3개의 이름과 각 항목 내용의 앞부분을 보냅니다.')
        expect(castSendingLine(castMaterial(bot, BOT_MATERIAL_LIMIT, true), true)).toBe('로어북 항목 3개의 이름만 보냅니다.')
        expect(castSendingLine(castMaterial({ name: 'a', desc: '설명' }), false)).toBe('로어북이 없는 작품이라 설명의 앞부분을 보냅니다.')
        expect(castSendingLine(castMaterial({ name: 'a', desc: '설명' }, BOT_MATERIAL_LIMIT, true), true)).toBe('로어북이 없는 작품이라 이름만으로는 찾을 수 없습니다. "항목 이름만 보내기"를 끄면 설명의 앞부분을 보냅니다.')
        expect(castSendingLine(castMaterial({ name: 'a' }), false)).toBe('로어북도 설명도 없어서 보낼 것이 없습니다.')
    })

    test('the answer: one person a line, "name: note" or the name alone; list marks dropped, a name kept once, no limit of eight', () => {
        expect(readCastAnswer('아리아: 학생회장. 차갑지만 정이 많다.\n- 레온\n2. 미라：여관 주인: 비밀이 많다\n\n* "카이"\n아리아: 두 번째로 나온 같은 이름\n   \n: 이름 없는 줄')).toEqual([
            { name: '아리아', note: '학생회장. 차갑지만 정이 많다.' },
            { name: '레온', note: '' },
            { name: '미라', note: '여관 주인: 비밀이 많다' },
            { name: '카이', note: '' },
        ])
        expect(readCastAnswer(Array.from({ length: 30 }, (_, at) => `인물${at}: 설명`).join('\n'))).toHaveLength(30)
        const long = readCastAnswer(`${'가'.repeat(300)}: ${'나'.repeat(900)}`)
        expect([long[0].name.length, long[0].note.length]).toEqual([CAST_NAME_LIMIT, CAST_NOTE_LIMIT])
        expect(readCastAnswer('')).toEqual([])
        expect(readCastAnswer(undefined)).toEqual([])
    })

    test('the cast is kept with the work beside its one-line introduction, and a broken one reads as none', () => {
        const cast = [{ name: '아리아', note: '학생회장' }, { name: '레온', note: '' }]
        const extentions = withEasyMeta({ other: 1, [EASY_META_KEY]: { subtitle: '한 줄', startTitles: ['a'] } }, { cast })
        expect(extentions).toEqual({ other: 1, [EASY_META_KEY]: { subtitle: '한 줄', startTitles: ['a'], cast } })
        expect(readEasyMeta({ extentions }).cast).toEqual(cast)
        // taking it away again
        expect(withEasyMeta(extentions, { cast: undefined })[EASY_META_KEY]).toEqual({ subtitle: '한 줄', startTitles: ['a'] })
        expect(readEasyMeta({ extentions: { [EASY_META_KEY]: { cast: 'bad' } } }).cast).toBeUndefined()
        expect(readEasyMeta({ extentions: { [EASY_META_KEY]: { cast: [{ note: 'no name' }, null, 7] } } }).cast).toBeUndefined()
        expect(cleanCast([{ name: '  미라  ', note: ' 여관\n주인 ' }, { name: '' }, 'x'])).toEqual([{ name: '미라', note: '여관 주인' }])
    })
})

describe('editing a cast by hand (g36)', () => {
    test('a cast becomes one person a line, "name: note", and reading it back gives the same cast', () => {
        const people = [{ name: '미라', note: '여관 주인. 비밀이 많다.' }, { name: '레온', note: '' }, { name: '검은 달', note: '수상한 조직의 우두머리: 정체 불명' }]
        const asText = castAsText(people)
        expect(asText).toBe('미라: 여관 주인. 비밀이 많다.\n레온\n검은 달: 수상한 조직의 우두머리: 정체 불명')
        expect(readCastAnswer(asText)).toEqual(people)
        expect(castAsText([])).toBe('')
    })
    test('what the user types is read by the same rules as a model\'s answer: empty lines and a repeated name go, list marks are dropped', () => {
        expect(readCastAnswer('미라: 주인\n\n- 레온\n미라: 또 적음\n   \n2) 새 사람: 손으로 넣음')).toEqual([{ name: '미라', note: '주인' }, { name: '레온', note: '' }, { name: '새 사람', note: '손으로 넣음' }])
    })
    test('the hint over the box says the form', () => {
        expect(CAST_EDIT_HINT).toBe('한 줄에 한 명씩 적습니다. "이름: 설명" 모양이고, 설명은 없어도 됩니다.')
    })
})

