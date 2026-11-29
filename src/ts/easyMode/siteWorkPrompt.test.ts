// 방주 D-2: 변환한 글을 RisuAI의 실제 해석기에 넣어 본다.
// 로어북·설명·규칙은 모델에 보내기 전에 이 해석기를 거친다. 그림 목록 문구가 그대로 남는지,
// 바꿔 넣은 무작위 문법이 RisuAI에서 실제로 값을 내는지를 여기서 확인한다.
import { writable } from 'svelte/store'
import { expect, test, vi } from 'vitest'
import { risuChatParser } from '../parser/parser.svelte'
import { IMAGE_LIST_NAME, convertSiteSyntax, convertSiteWork, emptySiteWork } from './siteWork'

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
