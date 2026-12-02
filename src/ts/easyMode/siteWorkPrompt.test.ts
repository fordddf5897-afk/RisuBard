// 방주 D-2: 변환한 글을 RisuAI의 실제 해석기에 넣어 본다.
// 로어북·설명·규칙은 모델에 보내기 전에 이 해석기를 거친다. 그림 목록 문구가 그대로 남는지,
// 바꿔 넣은 무작위 문법이 RisuAI에서 실제로 값을 내는지를 여기서 확인한다.
import { writable } from 'svelte/store'
import { expect, test, vi } from 'vitest'
import { risuChatParser } from '../parser/parser.svelte'
import { DBState } from '../stores.svelte'
import { IMAGE_LIST_NAME, NOTES_LORE_NAME, convertSiteSyntax, convertSiteWork, emptySiteWork, noteVariable } from './siteWork'

vi.mock(
    import('../storage/database.svelte'),
    () =>
        ({
            appVer: '1234.5.67',
            getCurrentCharacter: () => ({}),
            getDatabase: () => ({}),
        } as typeof import('../storage/database.svelte'))
)

vi.mock(import('../globalApi.svelte'), () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
}))

vi.mock(import('../stores.svelte'), () => {
    return {
        DBState: {
            db: {
                characters: [{ chatPage: 0, chats: [{ scriptstate: {} }], defaultVariables: '' }],
                globalChatVariables: {},
                templateDefaultVariables: '',
            },
        },
        selIdState: { selId: 0 },
        selectedCharID: writable(0),
    } as typeof import('../stores.svelte')
})

test('the picture list reaches the model exactly as written', () => {
    const work = emptySiteWork()
    work.title = '시험'
    work.assets = [
        { id: 'a1', code: '1', path: 'assets/1.png', ext: 'png', description: '미소', fileName: '1.png' },
        { id: 'a2', code: 'smi02', path: 'assets/2.png', ext: 'png', description: '화난 얼굴', fileName: '2.png' },
    ]
    const entry = convertSiteWork(work).lore.find((item) => item.comment === IMAGE_LIST_NAME)
    expect(entry).toBeTruthy()
    const expected = '[그림]\n답에 그림을 넣을 때는 {{img::코드}} 라고 쓴다. 아래 목록에 있는 코드만 쓴다.\n1: 미소\nsmi02: 화난 얼굴'
    expect(entry.content).toBe(expected)
    expect(risuChatParser(entry.content)).toBe(expected)
})

test('a picture written in the text is still there after the parser, for the screen to draw', () => {
    expect(risuChatParser('하와가 웃었다. {{img::1}}')).toBe('하와가 웃었다. {{img::1}}')
})

test('the converted random syntax gives values in RisuAI', () => {
    const dice = convertSiteSyntax('{{random:1-6}}').text
    const weather = convertSiteSyntax('{{pick:맑음|비|눈}}').text
    for (let at = 0; at < 60; at += 1) {
        const rolled = Number(risuChatParser(dice))
        expect(Number.isInteger(rolled) && rolled >= 1 && rolled <= 6).toBe(true)
        expect(['맑음', '비', '눈']).toContain(risuChatParser(weather))
    }
    const wide = convertSiteSyntax('{{random:50-55}}').text
    for (let at = 0; at < 30; at += 1) {
        const rolled = Number(risuChatParser(wide))
        expect(rolled >= 50 && rolled <= 55).toBe(true)
    }
})

// 프리셋 노트(S8): 봇에 적은 글이 RisuAI의 해석기를 거쳤을 때, 켜진 노트만 적은 그대로 남는지.
// 켜고 끈 상태는 채팅 변수에 있다. 이 시험의 "채팅"은 위에서 꾸민 DBState의 첫 채팅이다.
const chatState = () => (DBState.db.characters[0].chats[0] as { scriptstate: Record<string, string> }).scriptstate
const setNote = (id: string, value: '1' | '0' | null) => {
    const key = `$${noteVariable(id)}`
    if (value === null) delete chatState()[key]
    else chatState()[key] = value
}
const noteWork = () => {
    const work = emptySiteWork()
    work.title = '시험'
    work.rule = '매 응답 끝에 상태창을 붙인다.'
    work.notes = [
        { id: 'fight', name: '전투 묘사 길게', content: '전투 장면은 길고 자세하게 쓴다.', on: false },
        { id: 'short', name: '짧게 답하기', content: '답은 세 문단을 넘기지 않는다.\n대사는 줄이지 않는다.', on: false },
        { id: 'inner', name: '속마음', content: '인물의 속마음을 괄호로 덧붙인다.', on: true },
    ]
    return work
}

test('with every note off, the model gets the rule and nothing else', () => {
    for (const id of ['fight', 'short']) setNote(id, null)
    setNote('inner', '0')
    expect(risuChatParser(convertSiteWork(noteWork()).storedRule)).toBe('매 응답 끝에 상태창을 붙인다.')
})

test('a note that is on comes right after the rule, exactly as written, with nothing added', () => {
    setNote('fight', '1')
    setNote('short', null)
    setNote('inner', '0')
    expect(risuChatParser(convertSiteWork(noteWork()).storedRule)).toBe('매 응답 끝에 상태창을 붙인다.\n전투 장면은 길고 자세하게 쓴다.')
    setNote('short', '1')
    expect(risuChatParser(convertSiteWork(noteWork()).storedRule)).toBe('매 응답 끝에 상태창을 붙인다.\n전투 장면은 길고 자세하게 쓴다.\n답은 세 문단을 넘기지 않는다.\n대사는 줄이지 않는다.')
    setNote('fight', '0')
    expect(risuChatParser(convertSiteWork(noteWork()).storedRule)).toBe('매 응답 끝에 상태창을 붙인다.\n답은 세 문단을 넘기지 않는다.\n대사는 줄이지 않는다.')
})

test('a note set to start on is on in a chat where nothing was chosen yet, and off once it is switched off', () => {
    for (const id of ['fight', 'short', 'inner']) setNote(id, null)
    expect(risuChatParser(convertSiteWork(noteWork()).storedRule)).toBe('매 응답 끝에 상태창을 붙인다.\n인물의 속마음을 괄호로 덧붙인다.')
    setNote('inner', '0')
    expect(risuChatParser(convertSiteWork(noteWork()).storedRule)).toBe('매 응답 끝에 상태창을 붙인다.')
    setNote('inner', '1')
    expect(risuChatParser(convertSiteWork(noteWork()).storedRule)).toBe('매 응답 끝에 상태창을 붙인다.\n인물의 속마음을 괄호로 덧붙인다.')
})

test('without a rule, the notes entry is empty while all are off (so nothing is sent) and holds just the notes that are on', () => {
    const work = noteWork()
    work.rule = ''
    const entry = convertSiteWork(work).lore.find((item) => item.comment === NOTES_LORE_NAME)
    // the first line is RisuAI's own mark that puts the entry at the very end; the text sent is what follows it
    expect(entry.content.startsWith('@@depth 0\n')).toBe(true)
    const sent = () => risuChatParser(entry.content.slice('@@depth 0\n'.length))
    for (const id of ['fight', 'short']) setNote(id, null)
    setNote('inner', '0')
    expect(sent()).toBe('')
    setNote('short', '1')
    setNote('inner', null)
    expect(sent().trim()).toBe('답은 세 문단을 넘기지 않는다.\n대사는 줄이지 않는다.\n인물의 속마음을 괄호로 덧붙인다.')
})
