import { describe, expect, test } from 'vitest'
import { INTRO_MATERIAL_LIMIT, MODULE_INTRO_PROMPT, introMaterial, introMessages, readIntroAnswer } from './moduleIntro'

const lore = (comment: string, content: string, key = '') => ({ key, comment, content, mode: 'normal' })

describe('asking the sub model for a module\'s introduction', () => {
    test('the instruction is the text the user approved, letter for letter', () => {
        expect(MODULE_INTRO_PROMPT).toBe([
            '아래는 캐릭터 챗봇 프로그램에서 쓰는 "모듈"(여러 봇에 덧붙여 쓰는 설정 묶음)의 내용 일부입니다. 이 모듈이 무엇을 하는지 한국어로 2~3문장의 소개글을 써 주세요.',
            '- 내용에 있는 것만 씁니다. 없는 내용을 지어내지 않습니다.',
            '- 무엇에 쓰는 모듈인지(세계관, 문체, 상태창, 그림 묶음 등)와 눈에 띄는 특징을 적습니다.',
            '- 인사말, 머리말, 따옴표, 목록 기호 없이 소개글만 출력합니다.',
        ].join('\n'))
    })

    test('the model receives that text and the part of the module, and nothing else', () => {
        const module = { name: '세계관', description: '보내지 않는 설명', lorebook: [lore('숲', '깊은 숲')], regex: [{ in: 'a', out: 'secret-script' }], trigger: [], assets: [['그림', 'assets/a.png', 'png']], customModuleToggle: '토글' }
        const messages = introMessages(module)
        expect(messages).toHaveLength(2)
        expect(messages[0]).toEqual({ role: 'system', content: MODULE_INTRO_PROMPT })
        expect(messages[1].role).toBe('user')
        expect(messages[1].content).toBe('모듈 이름: 세계관\n정규식 1개, 트리거 0개\n로어북 항목 1개의 이름: 숲\n내용의 앞부분:\n[숲]\n깊은 숲')
        // what is not said to be sent is not sent
        for (const hidden of ['보내지 않는 설명', 'secret-script', 'assets/a.png', '토글']) expect(messages[1].content).not.toContain(hidden)
    })

    test('an entry is named by its name, else by its key; an entry without content is named but adds nothing to the content', () => {
        const material = introMaterial({ name: 'M', lorebook: [lore('', '키로 부른 내용', '열쇠'), lore('빈 항목', '   '), lore('', '이름 없는 내용')], regex: [], trigger: [{}, {}] })
        expect(material).toBe('모듈 이름: M\n정규식 0개, 트리거 2개\n로어북 항목 3개의 이름: 열쇠, 빈 항목\n내용의 앞부분:\n[열쇠]\n키로 부른 내용\n[이름 없는 항목]\n이름 없는 내용')
    })

    test('a module without lore sends only its name and its counts', () => {
        expect(introMaterial({ name: '', regex: [{}, {}, {}] })).toBe('모듈 이름: (이름 없음)\n정규식 3개, 트리거 0개\n로어북 항목 0개의 이름: (이름 없음)')
    })

    test('the whole never passes the limit: the content is cut, the list of names too', () => {
        const big = { name: '큰 모듈', lorebook: Array.from({ length: 400 }, (_, at) => lore(`항목 이름 ${at}`, '가나다라마바사 '.repeat(200))), regex: [], trigger: [] }
        const material = introMaterial(big)
        expect(material.length).toBeLessThanOrEqual(INTRO_MATERIAL_LIMIT)
        expect(material.length).toBeGreaterThan(INTRO_MATERIAL_LIMIT - 10)
        expect(material).toContain('로어북 항목 400개의 이름: 항목 이름 0, 항목 이름 1')
        expect(material).toContain(' …\n내용의 앞부분:\n[항목 이름 0]\n가나다라마바사')
        expect(introMaterial(big, 300).length).toBeLessThanOrEqual(300)
    })

    test('with names only, the content of the entries is not sent: the name, the counts and the entry names go', () => {
        const module = { name: '세계관', lorebook: [lore('왕국', '왕국의 비밀스러운 내용'), lore('', '열쇠로 불리는 항목의 내용', '열쇠말')], regex: [1], trigger: [] }
        expect(introMaterial(module, INTRO_MATERIAL_LIMIT, true)).toBe('모듈 이름: 세계관\n정규식 1개, 트리거 0개\n로어북 항목 2개의 이름: 왕국, 열쇠말')
        const messages = introMessages(module, true)
        expect(messages).toHaveLength(2)
        expect(messages[0]).toEqual({ role: 'system', content: MODULE_INTRO_PROMPT })
        expect(messages[1].content).not.toContain('비밀스러운')
        expect(messages[1].content).not.toContain('내용의 앞부분')
        // without it the content goes, as before
        expect(introMessages(module)[1].content).toContain('왕국의 비밀스러운 내용')
        // many names: they may take the whole room, and the whole still never passes the limit
        const many = { name: '큰 모듈', lorebook: Array.from({ length: 2000 }, (_, at) => lore(`항목${at}`, '내용')), regex: [], trigger: [] }
        const sent = introMaterial(many, INTRO_MATERIAL_LIMIT, true)
        expect(sent.length).toBeLessThanOrEqual(INTRO_MATERIAL_LIMIT)
        expect(sent.length).toBeGreaterThan(INTRO_MATERIAL_LIMIT - 100)
        expect(sent).not.toContain('내용의 앞부분')
    })

    test('the answer is taken as it is, without the blanks around it; nothing but blanks is nothing', () => {
        expect(readIntroAnswer('  숲과 탑의 세계관 모듈입니다.\n')).toBe('숲과 탑의 세계관 모듈입니다.')
        expect(readIntroAnswer('   ')).toBe('')
        expect(readIntroAnswer(undefined)).toBe('')
    })
})
