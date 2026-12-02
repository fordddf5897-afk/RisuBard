import { describe, expect, it } from 'vitest'
import {
    BANGJU_KEY, DISPLAY_RULE_MARK, IMAGE_LIST_HEADING, IMAGE_LIST_NAME, IMAGE_LIST_RULE, NOTES_LORE_NAME, WORLD_HEADING, characterHeading,
    emptyNote, noteIsOn, noteVariable, usableNotes,
    convertSiteSyntax, convertSiteWork, emptyLore, emptySiteWork, imageListText, isSiteBased, loreOrder,
    mergeSiteAssets, mergeSiteLore, mergeSiteScripts, readSiteWork, sanitizeSiteWork, siteAssets, siteDisplayScripts, siteWorkEntry, splitKeys,
    type ConvertedScript, type SiteWork,
} from './siteWork'

function sample(): SiteWork {
    const work = emptySiteWork()
    work.title = '  에덴하임의 사서  '
    work.subtitle = '봉인된 서고'
    work.intro = '도서관 이야기'
    work.comment = '즐겁게 해 주세요'
    work.genre = '판타지/SF'
    work.tags = ['#도서관', '판타지/SF', ' 사서 ']
    work.world = '왕도 지하에 서고가 있다.'
    work.characters = [
        { id: 'c1', name: '하와', detail: '대사서. 조용하다.', image: 'assets/hawa.png', imageExt: 'png' },
        { id: 'c2', name: '', detail: '', image: '', imageExt: '' },
        { id: 'c3', name: '리노', detail: '', image: '', imageExt: '' },
    ]
    work.assets = [
        { id: 'a1', code: '1', path: 'assets/one.png', ext: 'png', description: '웃는 얼굴', fileName: 'smile.png' },
        { id: 'a2', code: 'smi02', path: 'assets/two.webp', ext: 'webp', description: '', fileName: 'x.webp' },
    ]
    work.starts = [
        { id: 's1', title: '첫 만남', description: '서고 앞', body: '<<나레이션>> 문이 열렸다.', extra: '' },
        { id: 's2', title: '', description: '', body: '두 번째 시작', extra: '이 시작에서는 밤이다.' },
    ]
    work.lore = [
        { ...emptyLore(), id: 'l1', name: '서고', content: '봉인된 서고다.', onKeys: ['서고', '봉인'], offKeys: ['꿈'], turns: 5, order: 2, minTurn: 3, maxTurn: 20 },
        { ...emptyLore(), id: 'l2', name: '세계 규칙', content: '마법이 있다.', always: true, onKeys: ['무시됨'], offKeys: ['무시됨'], turns: 5 },
        { ...emptyLore(), id: 'l3', name: '', content: '' },
    ]
    work.rule = '상태창을 매번 출력한다.'
    return work
}

describe('site work conversion', () => {
    it('moves the fields without adding sentences, except the two headings', () => {
        const converted = convertSiteWork(sample())
        expect(converted.name).toBe('에덴하임의 사서')
        expect(converted.desc).toBe(`${WORLD_HEADING}\n왕도 지하에 서고가 있다.\n\n${characterHeading('하와')}\n대사서. 조용하다.\n\n${characterHeading('리노')}`)
        expect(converted.firstMessage).toBe('<<나레이션>> 문이 열렸다.')
        expect(converted.alternateGreetings).toEqual(['두 번째 시작'])
        expect(converted.creatorNotes).toBe('도서관 이야기\n\n즐겁게 해 주세요')
        expect(converted.rule).toBe('상태창을 매번 출력한다.')
        expect(converted.tags).toEqual(['판타지/SF', '도서관', '사서'])
        expect(converted.subtitle).toBe('봉인된 서고')
        expect(converted.startTitles).toEqual(['첫 만남', ''])
        expect(converted.startDescriptions).toEqual(['서고 앞', ''])
    })

    it('leaves the description empty when nothing was written', () => {
        const converted = convertSiteWork(emptySiteWork())
        expect(converted.desc).toBe('')
        expect(converted.firstMessage).toBe('')
        expect(converted.alternateGreetings).toEqual([])
        expect(converted.lore).toEqual([])
        expect(converted.name).toBe('이름 없는 작품')
    })

    it('turns lorebook settings into RisuAI marks and reports what has no counterpart', () => {
        const converted = convertSiteWork(sample())
        const [vault, rules, extra, pictures] = converted.lore
        expect(converted.lore).toHaveLength(4)
        expect(pictures.comment).toBe(IMAGE_LIST_NAME)
        expect(vault).toMatchObject({ key: '서고,봉인', comment: '서고', alwaysActive: false, mode: 'normal', insertorder: loreOrder(2), extentions: { bangju: true } })
        expect(vault.content).toBe('@@exclude_keys 꿈\n@@scan_depth 5\n@@activate_only_after 3\n봉인된 서고다.')
        // always on: keywords and the search window do not apply
        expect(rules).toMatchObject({ key: '', alwaysActive: true, content: '마법이 있다.' })
        // 보조 프롬프트 of the second start: only in chats begun from it
        expect(extra).toMatchObject({ key: '', alwaysActive: true, comment: '보조 프롬프트 · 시작 상황 2', content: '@@is_greeting 1\n이 시작에서는 밤이다.' })
        expect(converted.notes).toEqual([
            '로어북 "서고": 최대 턴(20)은 RisuAI에 맞는 기능이 없어 옮기지 못했습니다. 적어 둔 값은 남아 있습니다.',
            '설명이 없는 그림 1장은 그림 목록에서 뺐습니다. 직접 적은 곳에서는 그대로 나옵니다.',
        ])
    })

    it('warns about an entry that can never turn on and about repeated picture codes', () => {
        const work = sample()
        work.lore = [{ ...emptyLore(), name: '잠든 항목', content: '내용' }]
        work.assets[1].code = '1'
        const notes = convertSiteWork(work).notes
        expect(notes.some((note) => note.includes('잠든 항목') && note.includes('켜지지 않습니다'))).toBe(true)
        expect(notes.some((note) => note.includes('그림 코드가 겹칩니다: 1'))).toBe(true)
    })

    it('a lower 루나톡 order is kept longer than a higher one, and an entry without one sits below both', () => {
        expect(loreOrder(1)).toBeGreaterThan(loreOrder(2))
        expect(loreOrder(2)).toBeGreaterThan(loreOrder(null))
        expect(loreOrder(5000)).toBe(0)
    })

    it('lists the pictures as bot assets: numbered ones by code, then one per character', () => {
        const work = sample()
        expect(siteAssets(work)).toEqual([['1', 'assets/one.png', 'png'], ['smi02', 'assets/two.webp', 'webp'], ['하와', 'assets/hawa.png', 'png']])
        work.assets[0].code = ''
        work.assets[1].code = '  '
        expect(siteAssets(work).slice(0, 2)).toEqual([['1', 'assets/one.png', 'png'], ['2', 'assets/two.webp', 'webp']])
        expect(convertSiteWork(work).image).toBe('assets/hawa.png')
        work.cover = 'assets/cover.png'
        expect(convertSiteWork(work).image).toBe('assets/cover.png')
    })
})

describe('site work storage', () => {
    it('reads back exactly what was stored', () => {
        const work = sample()
        work.tags = ['도서관', '사서']   // stored tags come back trimmed; everything else is kept letter for letter
        const character = { extentions: { [BANGJU_KEY]: JSON.parse(JSON.stringify(siteWorkEntry(work))), risuEasy: { subtitle: 'x' } } }
        expect(isSiteBased(character)).toBe(true)
        expect(readSiteWork(character)).toEqual(work)
    })

    it('a bot without the value is RisuAI-based', () => {
        expect(isSiteBased({})).toBe(false)
        expect(isSiteBased({ extentions: { risuEasy: {} } })).toBe(false)
        expect(isSiteBased({ extentions: { [BANGJU_KEY]: { base: 'other' } } })).toBe(false)
        expect(readSiteWork({ extentions: { [BANGJU_KEY]: 'broken' } })).toBeNull()
        expect(readSiteWork(null)).toBeNull()
    })

    it('odd stored data becomes empty fields, never an error', () => {
        const work = sanitizeSiteWork({ title: 3, tags: ['a', 5, ''], characters: 'x', starts: [], lore: [{ name: 'n', turns: -2, order: 'x', always: 'yes', onKeys: 'k' }], assets: [{ code: '1' }, { path: 'assets/p.png' }] })
        expect(work.title).toBe('')
        expect(work.tags).toEqual(['a'])
        expect(work.characters).toEqual([])
        expect(work.starts).toHaveLength(1)
        expect(work.lore[0]).toMatchObject({ name: 'n', turns: null, order: null, always: false, onKeys: [] })
        expect(work.assets).toHaveLength(1)
        expect(work.assets[0].path).toBe('assets/p.png')
    })

    it('splits typed keywords on commas and line breaks, without blanks or repeats', () => {
        expect(splitKeys(' 서고, 봉인 ,,서고\n대사서 ')).toEqual(['서고', '봉인', '대사서'])
        expect(splitKeys('')).toEqual([])
    })
})

describe('saving the form again', () => {
    it('replaces the pictures the form made and keeps pictures added elsewhere', () => {
        const before = sample()
        const after = sample()
        after.assets = [after.assets[0]]                       // the second picture was removed in the form
        const elsewhere: [string, string, string] = ['bgm', 'assets/song.mp3', 'mp3']
        const clash: [string, string, string] = ['1', 'assets/other.png', 'png']   // added elsewhere under a name the form also uses
        const existing = [...siteAssets(before), elsewhere, clash]
        expect(mergeSiteAssets(existing, before, siteAssets(after))).toEqual([elsewhere, clash, ['하와', 'assets/hawa.png', 'png']])
        // the first save of a bot that already had pictures keeps all of them
        expect(mergeSiteAssets([elsewhere], null, siteAssets(after))).toEqual([elsewhere, ['1', 'assets/one.png', 'png'], ['하와', 'assets/hawa.png', 'png']])
        expect(mergeSiteAssets(undefined, null, [])).toEqual([])
    })

    it('replaces the lorebook entries the form made and keeps every other entry', () => {
        const mine = { key: '직접', content: '직접 넣은 항목', extentions: { risu_case_sensitive: true } }
        const plain = { key: '또 하나', content: '표시 없는 항목' }
        const old = { key: '옛', content: '폼이 전에 만든 항목', extentions: { [BANGJU_KEY]: true } }
        const made = convertSiteWork(sample()).lore
        const entries: { key: string; content: string; extentions?: Record<string, unknown> }[] = [mine, old, plain]
        expect(mergeSiteLore(entries, made)).toEqual([mine, plain, ...made])
        expect(mergeSiteLore(undefined, made)).toEqual(made)
    })
})

/** Applies display rules the way RisuAI does: in order, each one over the whole text. */
function shown(text: string, scripts: ConvertedScript[]): string {
    return scripts.reduce((value, script) => value.replace(new RegExp(script.in, script.flag), script.out), text)
}

describe('the picture list (D-2)', () => {
    it('is the approved wording, then one line per described picture', () => {
        expect(IMAGE_LIST_HEADING).toBe('[그림]')
        expect(IMAGE_LIST_RULE).toBe('답에 그림을 넣을 때는 {{img::코드}} 라고 쓴다. 아래 목록에 있는 코드만 쓴다.')
        const work = sample()
        work.assets = [
            { id: 'a1', code: '1', path: 'assets/1.png', ext: 'png', description: '미소', fileName: '1.png' },
            { id: 'a2', code: '', path: 'assets/2.png', ext: 'png', description: ' 놀람 ', fileName: '2.png' },
            { id: 'a3', code: 'smi02', path: 'assets/3.png', ext: 'png', description: '화난\n얼굴', fileName: '3.png' },
            { id: 'a4', code: '4', path: 'assets/4.png', ext: 'png', description: '', fileName: '4.png' },
        ]
        expect(imageListText(work)).toBe('[그림]\n답에 그림을 넣을 때는 {{img::코드}} 라고 쓴다. 아래 목록에 있는 코드만 쓴다.\n1: 미소\n2: 놀람\nsmi02: 화난 얼굴')
        const entry = convertSiteWork(work).lore.find((item) => item.comment === IMAGE_LIST_NAME)
        expect(entry).toMatchObject({ key: '', alwaysActive: true, content: imageListText(work), extentions: { bangju: true } })
    })

    it('adds nothing when there is no picture, and says so when no picture has a description', () => {
        const none = sample()
        none.assets = []
        expect(imageListText(none)).toBe('')
        expect(convertSiteWork(none).lore.some((item) => item.comment === IMAGE_LIST_NAME)).toBe(false)
        expect(convertSiteWork(none).notes.some((note) => note.includes('그림'))).toBe(false)

        const blank = sample()
        blank.assets = blank.assets.map((asset) => ({ ...asset, description: '' }))
        const converted = convertSiteWork(blank)
        expect(converted.lore.some((item) => item.comment === IMAGE_LIST_NAME)).toBe(false)
        expect(converted.notes.some((note) => note.includes('그림 목록을 만들지 않았습니다'))).toBe(true)
    })

    it('lists a repeated code once and warns when the list gets long', () => {
        const work = sample()
        work.assets = Array.from({ length: 101 }, (_, at) => ({ id: `a${at}`, code: at < 2 ? 'same' : '', path: `assets/${at}.png`, ext: 'png', description: `그림 ${at}`, fileName: `${at}.png` }))
        const text = imageListText(work)
        expect(text.split('\n').filter((line) => line.startsWith('same:'))).toEqual(['same: 그림 0'])
        expect(convertSiteWork(work).notes.some((note) => note.includes('그림이 101장'))).toBe(true)
    })
})

describe('에덴챗 random syntax (D-2)', () => {
    it('becomes RisuAI syntax, and RisuAI syntax is left alone', () => {
        expect(convertSiteSyntax('주사위 {{random:1-100}} / {{ random: 5 - 10 }}')).toEqual({ text: '주사위 {{randint::1::100}} / {{ random: 5 - 10 }}', changed: 1 })
        expect(convertSiteSyntax('{{random: 5 - 10}}').text).toBe('{{randint::5::10}}')
        expect(convertSiteSyntax('{{pick:맑음|비| 눈 }}')).toEqual({ text: '{{random::맑음::비::눈}}', changed: 1 })
        expect(convertSiteSyntax('{{pick:하나}}').text).toBe('하나')
        expect(convertSiteSyntax('{{random::a::b}} {{pick::a::b}} {{randint::1::6}} {{user}}')).toEqual({ text: '{{random::a::b}} {{pick::a::b}} {{randint::1::6}} {{user}}', changed: 0 })
    })

    it('is applied to every field the model reads, counted once in the notes, and the stored original stays', () => {
        const work = sample()
        work.world = '날씨는 {{pick:맑음|비}}.'
        work.characters[0].detail = '기분 {{random:1-10}}'
        work.starts[0].body = '주사위 {{random:1-6}}'
        work.starts[1].extra = '밤 {{pick:깊다|얕다}}'
        work.lore[0].content = '봉인 {{random:1-3}}'
        work.rule = '매번 {{random:1-100}}'
        const converted = convertSiteWork(work)
        expect(converted.desc).toContain('날씨는 {{random::맑음::비}}.')
        expect(converted.desc).toContain('기분 {{randint::1::10}}')
        expect(converted.firstMessage).toBe('주사위 {{randint::1::6}}')
        expect(converted.lore.find((item) => item.comment.startsWith('보조 프롬프트'))?.content).toBe('@@is_greeting 1\n밤 {{random::깊다::얕다}}')
        expect(converted.lore[0].content.endsWith('봉인 {{randint::1::3}}')).toBe(true)
        expect(converted.rule).toBe('매번 {{randint::1::100}}')
        expect(converted.notes.filter((note) => note.includes('무작위 문법 6곳'))).toHaveLength(1)
        // the form's own text is not rewritten
        expect(work.rule).toBe('매번 {{random:1-100}}')
        expect(convertSiteWork(sample()).notes.some((note) => note.includes('무작위 문법'))).toBe(false)
    })
})

describe('display rules (D-2)', () => {
    it('are display-only scripts, marked so that saving again replaces only them', () => {
        const scripts = convertSiteWork(sample()).scripts
        expect(scripts.map((script) => script.comment)).toEqual(['방주 · 그림 {img:번호}', '방주 · 그림 <<이미지>> 코드', '방주 · 지문 표시 <<나레이션>>', '방주 · 이름표 <<이름>>'])
        expect(scripts.every((script) => script.type === 'editdisplay' && script.ableFlag === true && script.comment.startsWith(DISPLAY_RULE_MARK))).toBe(true)
        for (const script of scripts) expect(() => new RegExp(script.in, script.flag)).not.toThrow()
    })

    it('picture rules exist only with pictures, name rules only when the text uses the site marks', () => {
        const plain = sample()
        plain.assets = []
        plain.starts[0].body = '문이 열렸다.'
        expect(convertSiteWork(plain).scripts).toEqual([])
        plain.assets = sample().assets
        expect(convertSiteWork(plain).scripts.map((script) => script.comment)).toEqual(['방주 · 그림 {img:번호}', '방주 · 그림 <<이미지>> 코드'])
        plain.assets = []
        plain.rule = '답은 이렇게 쓴다.\n<<하와>> "대사"'
        expect(convertSiteWork(plain).scripts.map((script) => script.comment)).toEqual(['방주 · 지문 표시 <<나레이션>>', '방주 · 이름표 <<이름>>'])
    })

    it('every way of writing a picture ends as {{img::코드}}, and a finished one is not touched', () => {
        const scripts = siteDisplayScripts(sample(), [])
        expect(shown('{img:3} / {img: smi02 } / <<이미지>> smi02 / <<이미지>>7', scripts)).toBe('{{img::3}} / {{img::smi02}} / {{img::smi02}} / {{img::7}}')
        expect(shown('이미 {{img::3}} 과 {{img::smi02}}', scripts)).toBe('이미 {{img::3}} 과 {{img::smi02}}')
    })

    it('the narration mark is dropped and a name at the start of a line becomes a bold name', () => {
        const scripts = siteDisplayScripts(sample(), ['<<나레이션>> x'])
        const text = '<<나레이션>> 문이 열렸다.\n<<하와>> "왔어?"\n  <<리노>>"응."\n책 <<금서 목록>> 을 폈다.\n<<이미지>> 3'
        expect(shown(text, scripts)).toBe('문이 열렸다.\n**하와** "왔어?"\n  **리노** "응."\n책 <<금서 목록>> 을 폈다.\n{{img::3}}')
    })

    it('saving again swaps the rules the form made and keeps the user\'s own scripts', () => {
        const mine = { comment: '내 정규식', in: 'a', out: 'b', type: 'editdisplay' }
        const old = { comment: '방주 · 옛 규칙', in: 'x', out: 'y', type: 'editdisplay' }
        const scripts = convertSiteWork(sample()).scripts
        expect(mergeSiteScripts([mine, old], scripts)).toEqual([mine, ...scripts])
        expect(mergeSiteScripts(undefined, [])).toEqual([])
    })
})

describe('프리셋 노트 (S8)', () => {
    const withNotes = () => {
        const work = sample()
        work.notes = [
            { id: 'n1', name: '전투 묘사 길게', content: ' 전투 장면은 길고 자세하게 쓴다. ', on: false },
            { id: 'n2', name: '', content: '답은 세 문단을 넘기지 않는다.', on: true },
            { id: 'n3', name: '빈 노트', content: '   ', on: true },
        ]
        return work
    }

    it('a new note is off and empty, and old works without notes read as having none', () => {
        expect(emptyNote()).toMatchObject({ name: '', content: '', on: false })
        expect(emptySiteWork().notes).toEqual([])
        const old = JSON.parse(JSON.stringify(sample())) as Record<string, unknown>
        delete old.notes
        expect(sanitizeSiteWork(old).notes).toEqual([])
        expect(sanitizeSiteWork({ notes: [{ id: 'a b::c}', name: 3, content: '글', on: 'yes' }, 'x'] }).notes.map((note) => [note.id, note.name, note.content, note.on])).toEqual([['abc', '', '글', false], [expect.any(String), '', '', false]])
    })

    it('only notes with content count; a note without a name gets a number', () => {
        expect(usableNotes(withNotes()).map((note) => [note.id, note.name, note.content, note.on])).toEqual([
            ['n1', '전투 묘사 길게', '전투 장면은 길고 자세하게 쓴다.', false],
            ['n2', '노트 2', '답은 세 문단을 넘기지 않는다.', true],
        ])
        // the number is the note's place in the form, as the editor shows it, even when an earlier note is left out
        expect(usableNotes({ notes: [{ id: 'a', name: '', content: '', on: false }, { id: 'b', name: '', content: '글', on: false }] }).map((note) => note.name)).toEqual(['노트 2'])
    })

    it('a note is on or off by its chat variable, and by its own setting until one is chosen', () => {
        expect(noteVariable('n1')).toBe('bangju_note_n1')
        expect(noteVariable('a b::c}')).toBe('bangju_note_abc')
        expect(noteIsOn({ on: false }, '1')).toBe(true)
        expect(noteIsOn({ on: true }, '0')).toBe(false)
        expect(noteIsOn({ on: true }, 'null')).toBe(true)
        expect(noteIsOn({ on: false }, 'null')).toBe(false)
        expect(noteIsOn({ on: true }, undefined)).toBe(true)
    })

    it('with a rule, the notes follow it in the same place: the rule as written, then each note only while it is on', () => {
        const converted = convertSiteWork(withNotes())
        expect(converted.rule).toBe('상태창을 매번 출력한다.')
        expect(converted.storedRule).toBe(
            '상태창을 매번 출력한다.'
            + '{{#when::keep::{{getvar::bangju_note_n1}}::is::1}}\n전투 장면은 길고 자세하게 쓴다.{{/when}}'
            + '{{#when::keep::{{getvar::bangju_note_n2}}::isnot::0}}\n답은 세 문단을 넘기지 않는다.{{/when}}',
        )
        expect(converted.lore.some((entry) => entry.comment === NOTES_LORE_NAME)).toBe(false)
        expect(converted.notes).toContain('내용이 빈 프리셋 노트 1개는 넣지 않았습니다.')
    })

    it('without a rule, the notes are one always-on entry at the very end that is empty while every note is off', () => {
        const work = withNotes()
        work.rule = ''
        const converted = convertSiteWork(work)
        expect(converted.storedRule).toBe('')
        const entry = converted.lore.find((item) => item.comment === NOTES_LORE_NAME)
        expect(entry).toMatchObject({ key: '', alwaysActive: true, extentions: { bangju: true } })
        expect(entry?.content).toBe(
            '@@depth 0\n'
            + '{{#when::keep::{{getvar::bangju_note_n1}}::is::1}}전투 장면은 길고 자세하게 쓴다.\n{{/when}}'
            + '{{#when::keep::{{getvar::bangju_note_n2}}::isnot::0}}답은 세 문단을 넘기지 않는다.\n{{/when}}',
        )
    })

    it('a work without notes is stored exactly as before', () => {
        const converted = convertSiteWork(sample())
        expect(converted.storedRule).toBe(converted.rule)
        expect(converted.presetNotes).toEqual([])
        expect(converted.lore.some((entry) => entry.comment === NOTES_LORE_NAME)).toBe(false)
        expect(converted.notes.some((note) => note.includes('프리셋 노트'))).toBe(false)
    })

    it('에덴챗 random syntax inside a note is changed like everywhere else, and the form keeps what was typed', () => {
        const work = sample()
        work.notes = [{ id: 'n1', name: '주사위', content: '판정은 {{random:1-20}} 으로 한다.', on: false }]
        const converted = convertSiteWork(work)
        expect(converted.presetNotes[0].content).toBe('판정은 {{randint::1::20}} 으로 한다.')
        expect(converted.storedRule.endsWith('\n판정은 {{randint::1::20}} 으로 한다.{{/when}}')).toBe(true)
        expect(work.notes[0].content).toBe('판정은 {{random:1-20}} 으로 한다.')
        expect(readSiteWork({ extentions: { [BANGJU_KEY]: siteWorkEntry(work) } })?.notes).toEqual(work.notes)
    })
})
