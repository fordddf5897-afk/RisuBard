import { describe, expect, it } from 'vitest'
import { cleanSign, findStatus, formsOf, isStatusWord, labelsOf, linesOf, pairsOf, sameSign, statusBlocks, statusWords, type StatusSign } from './statusFind'

const answer = (html: string, skip: string[] = []) => { const root = document.createElement('span'); root.className = 'chattext'; root.innerHTML = `<span data-painter-body style="display: contents">${html}</span>`; return { blocks: statusBlocks(root, skip) } }
const found = (html: string[], skip: string[] = []) => { const it = findStatus(html.map((one) => answer(one, skip))); return it ? { at: it.at, words: statusWords(it.block.lines), kind: it.block.sign.kind } : null }
const card = (place: string, time: string, liking: number, mood: string) => `<p>파도가 방파제를 넘었다. 시간은 느리게 흘렀다.</p><p><mark>“장소는 여기야: 항구.”</mark></p><div class="x-risu-st" style="border:1px solid #333"><div>🌊 ${place} <span>${time} · 비</span></div><div><div style="display:flex"><b>미카의 호감도</b><span>${liking} / 100</span></div><div style="height:8px"><div style="width:${liking}%"></div></div><div>기분 · ${mood}</div><div>소지품 · 낡은 표, 등불</div></div></div>`

describe('the one that is folded, in the other forms it takes (g55)', () => {
    const code = (...lines: string[]) => `<pre class="hljs"><code>${lines.join('\n')}</code></pre>`
    const signs = (...parts: string[]) => answer(`<p>글.</p>${parts.join('<p>글.</p>')}`).blocks.map((block) => block.sign)
    /** Which of these answers have something folded in them, and what: by the first label. */
    const folded = (seen: StatusSign[][], sign = seen[0][0]) => {
        const forms = formsOf(sign, seen, () => findStatus([...seen].reverse().slice(0, 5).map((own) => ({ blocks: own.map((one) => ({ nodes: [], sign: one, lines: one.keys.map((key) => `${key}: 1`), edge: true, score: 0 })) })))?.block.sign)
        return seen.map((own) => own.filter((one) => forms.some((form) => sameSign(form, one))).map((one) => one.keys[0]).join('+') || '-').join(' ')
    }
    const state = (n: number) => code('[상태창]', '장소: 숲', '시간: 밤', `체력: ${n}/100`)
    const other = code('마나: 3', '레벨: 4', '골드: 5')
    it('somebody else is told of; a line more each time; other lines under the same heading', () => {
        const of = (who: string) => signs(code(`${who} 기분: 좋음`, `${who} 복장: 외투`))
        expect(folded([of('미카'), of('미카'), of('노아')])).toBe('미카 기분 미카 기분 노아 기분')
        expect(folded([of('미카'), of('노아'), of('준'), of('미카')])).toBe('미카 기분 노아 기분 준 기분 미카 기분')
        const labels = ['가', '나', '다', '라', '장소', '시간', '날씨', '기분', '복장']
        expect(folded([4, 5, 6, 7, 8, 9].map((count) => signs(code(...labels.slice(0, count).map((label) => `${label}: 1`)))))).toBe('가 가 가 가 가 가')
        // (labels of its own that say nothing by themselves)
        const person = ['이름', '나이', '직업', '취미', '별명', '학교', '가족', '습관', '말투']
        expect(folded([0, 1, 2, 3, 4, 5].map((from) => signs(code(...person.slice(from, from + 4).map((label) => `${label}: 1`)))))).toBe('이름 나이 직업 취미 별명 학교')
        expect(folded([signs(state(1)), signs(code('[상태창]', '마나: 3', '이름: 노아'))])).toBe('장소 마나')
        for (const make of [(who: string) => `<table><tbody><tr><td>${who} 기분</td><td>좋음</td></tr><tr><td>${who} 복장</td><td>외투</td></tr></tbody></table>`, (who: string) => `<div><div>${who} 기분: 좋음</div><div>${who} 복장: 외투</div></div>`, (who: string) => `<ul><li>${who} 기분: 좋음</li><li>${who} 복장: 외투</li><li>${who} 체력: 3</li></ul>`]) {
            expect(folded([signs(make('미카')), signs(make('노아'))])).toBe('미카 기분 노아 기분')
        }
    })
    it('quite other labels: when it has come twice since, not before; and no more when the first one is back', () => {
        const plain = signs(code('장소: 숲', '시간: 밤', '체력: 3'))
        const english = signs(code('[Status]', 'Place: Forest', 'Time: Night', 'Health: 3'))
        expect(folded([signs(state(1)), english])).toBe('장소 -')
        expect(folded([signs(state(1)), english, english])).toBe('장소 Place Place')
        expect(folded([plain, signs(other), signs(other), plain])).toBe('장소 - - 장소')
        // twice another one, and the last for a long time: the one between stays
        const last = signs(code('목표: 가', '관계: 나', '피로: 3'))
        expect(folded([plain, signs(other), signs(other), last, last, last, last])).toBe('장소 마나 마나 목표 목표 목표 목표')
    })
    it('a chat where it never was: the one that is found there, if it is of the same kind (g55-2)', () => {
        const sign = signs(state(1))[0]
        expect(folded([signs(other)], sign)).toBe('마나')
        expect(folded([signs(other), signs('<p>글.</p>')], sign)).toBe('마나 -')
        // (found in an answer that is not among those looked at)
        expect(formsOf(sign, [], () => signs(other)[0]).map((one) => one.keys[0])).toEqual(['장소', '마나'])
        expect(formsOf(sign, [])).toEqual([sign])
        expect(folded([signs('<div><div>마나: 3</div><div>레벨: 4</div><div>골드: 5</div></div>')], sign)).toBe('-')
        expect(folded([signs('<div class="x-risu-st"><div>마나: 3</div><div>레벨: 4</div><div>골드: 5</div></div>')], sign)).toBe('-')
    })
    it('something else is not taken for it (2-2)', () => {
        const phone = code('[메신저]', '미카: 어디야', '노아: 학교', '시간: 오후 3시')
        const talk = '<div><div>지금 시간 돼</div><div>기분 좋아 보여</div><div>건강 조심해</div></div>'
        const todo = code('[할 일]', '목표: 표', '장소: 매표소', '보상: 3000원')
        expect(folded([signs(state(1)), signs(state(2)), ...Array.from({ length: 5 }, () => signs(phone))])).toBe('장소 장소 - - - - -')
        // (without a heading: one label of a status window among names is not enough)
        const noHeading = code('미카: 어디야', '노아: 학교', '시간: 오후 3시')
        expect(folded([signs(code('장소: 숲', '시간: 밤', '체력: 3')), signs(noHeading), signs(noHeading), signs(noHeading)])).toBe('장소 - - -')
        expect(folded([signs(state(1)), signs(todo), signs(todo), signs(todo)])).toBe('장소 - - -')
        expect(folded([signs(phone), signs(phone)], signs(state(1))[0])).toBe('- -')
        expect(folded([signs(todo), signs(todo)], signs(state(1))[0])).toBe('- -')
        // (without a heading, where the window has one)
        const quest = signs(code('목표: 표', '장소: 매표소', '보상: 3000원'))
        expect(folded([signs(state(1)), signs(state(2)), quest, quest, quest])).toBe('장소 장소 - - -')
        const box = '<div><div>장소: 숲</div><div>시간: 밤</div></div>'
        expect(folded([signs(box), signs(talk), signs(talk), signs(talk)])).toBe('장소 - - -')
        const saying = '<div><div>지금이 무슨 시간이야</div><div>내 기분이라니</div></div>'
        expect(folded([signs(box), signs(saying), signs(saying), signs(saying)])).toBe('장소 - - -')
        // it stands beside it in an answer
        const bare = code('장소: 숲', '시간: 밤', '체력: 3')
        expect(folded([signs(bare, other), signs(bare, other), signs(other), signs(other)])).toBe('장소 장소 - -')
        // of two people side by side one is folded; when only the other one is told of from then on, it is that one
        const two = (...who: string[]) => signs(...who.map((name) => code(`${name} 기분: 좋음`, `${name} 복장: 외투`)))
        expect(folded([two('미카', '노아'), two('미카', '노아'), two('노아')])).toBe('미카 기분 미카 기분 -')
        expect(folded([two('미카', '노아'), two('노아'), two('노아')])).toBe('미카 기분+노아 기분 노아 기분 노아 기분')
        // one a script draws is known by how it is built, and by that alone
        const drawn = signs('<div class="x-risu-st"><div>장소: 숲</div><div>시간: 밤</div></div>')
        const plain = signs('<div><div>마나: 3</div><div>레벨: 4</div><div>골드: 5</div></div>')
        expect(formsOf(drawn[0], [drawn, plain, plain, plain])).toEqual([drawn[0]])
    })
    it('takes no time to speak of, even when no two answers have the same labels', () => {
        const odd = Array.from({ length: 160 }, (_, at) => signs(...[0, 1, 2].map((box) => code(...Array.from({ length: 20 }, (_, line) => `기분${at}-${box}-${line % 7} 말${(at * line) % 11}: 1`)))))
        const start = performance.now()
        formsOf(odd[0][0], odd)
        expect(performance.now() - start).toBeLessThan(700)
    })
    it('its heading is kept with it, and one kept before that is still read', () => {
        const [sign] = signs(state(1))
        expect(sign).toEqual({ kind: 'code', look: '', keys: ['장소', '시간', '체력'], title: '상태창' })
        expect(cleanSign(JSON.parse(JSON.stringify(sign)))).toEqual(sign)
        expect(cleanSign({ kind: 'code', look: '', keys: ['장소'], title: 3 })).toEqual({ kind: 'code', look: '', keys: ['장소'] })
        expect(folded([signs(state(1)), signs(state(2))], { kind: 'code', look: '', keys: ['장소', '시간', '체력'] })).toBe('장소 장소')
    })
})

describe('finding the status window in an answer (g50)', () => {
    it('a box a script of the work draws; the newest is shown', () => {
        expect(found([card('등대 아래', '오후 7시', 34, '두근거림'), card('북쪽 항구', '오후 6시', 28, '서운함')])).toEqual({ at: 0, words: '등대 아래 오후 7시 · 비 · 미카의 호감도 34 / 100 · 기분 · 두근거림 · 소지품 · 낡은 표, 등불', kind: 'box' })
        // the first message alone is enough when it says so plainly
        expect(found([card('등대 아래', '오후 7시', 34, '두근거림')])?.at).toBe(0)
        // the last answer has none: the one before is still known
        expect(found(['<p>아무 일도 없었다.</p>', card('북쪽 항구', '오후 6시', 28, '서운함'), card('집', '아침', 20, '졸림')])?.at).toBe(1)
    })
    it('a code box, a table, and plain lines', () => {
        const code = (n: number) => `<p>이야기.</p><pre class="hljs"><code>[상태창]\n장소: 숲\n체력: ${n}/100\n소지품: 활</code></pre>`
        expect(found([code(80), code(90)])).toEqual({ at: 0, words: '장소: 숲 · 체력: 80/100 · 소지품: 활', kind: 'code' })
        const table = (n: number) => `<p>이야기.</p><table><thead><tr><th>항목</th><th>값</th></tr></thead><tbody><tr><td>장소</td><td>숲</td></tr><tr><td>시간</td><td>밤</td></tr><tr><td>호감도</td><td>${n}</td></tr></tbody></table>`
        expect(found([table(3), table(2)])?.kind).toBe('table')
        const lines = (n: number) => `<p>이야기가 이어졌다. 그는 웃었다.</p><hr><p><strong>[상태]</strong></p><ul><li>장소: 숲</li><li>시간: 밤</li><li>호감도: ${n}</li></ul>`
        expect(found([lines(3), lines(2)])).toEqual({ at: 0, words: '장소: 숲 · 시간: 밤 · 호감도: 3', kind: 'text' })
        expect(found(['<p>📅 날짜: 5월 3일 | 🕐 시각: 저녁 | 📍 위치: 골목 | ☁ 날씨: 흐림</p><p>골목은 조용했다.</p>', '<p>📅 날짜: 5월 2일 | 🕐 시각: 낮 | 📍 위치: 학교 | ☁ 날씨: 맑음</p><p>종이 울렸다.</p>'])?.kind).toBe('text')
        expect(found(['<div>Location: Harbor<br>Time: 7 PM<br>Mood: calm</div>', '<div>Location: Home<br>Time: 9 PM<br>Mood: sleepy</div>'])?.words).toBe('Location: Harbor · Time: 7 PM · Mood: calm')
    })
    it('lines that stand straight in a box, with no tags between them', () => {
        const box = (n: number) => `<p>글.</p><div class="x-risu-st">\n시간: 밤\n장소: 집\n호감도: ${n}\n</div>`
        expect(found([box(3)])).toEqual({ at: 0, words: '시간: 밤 · 장소: 집 · 호감도: 3', kind: 'box' })
        // (a line break of the text itself is still only a space)
        const root = document.createElement('p'); root.innerHTML = '그는 말했다: 가자.\n비가 왔다.'
        expect(linesOf([root])).toEqual(['그는 말했다: 가자. 비가 왔다.'])
    })
    it('small pictures in place of labels', () => {
        const line = (place: string, time: string) => `<p>📅 5월 3일 | ${time} | 📍 ${place} | ☁️ 흐림</p><p>골목은 조용했다.</p>`
        expect(found([line('골목', '🕕 18:30'), line('학교', '🕐 13:00')])).toEqual({ at: 0, words: '5월 3일 · 🕕 18:30 · 📍 골목 · ☁️ 흐림', kind: 'text' })
        expect(found(['<p>❤️ 고마워!</p><p>안녕 😊</p>', '<p>❤️ 고마워!</p><p>안녕 😊</p>'])).toBeNull()
    })
    it('nothing in a chat that has none: talk, choices, a messenger, pictures, thoughts, a code that is code', () => {
        const none = (html: string) => expect(found([html, html, html], ['생각의 사슬'])).toBeNull()
        none('<p>시간이 흘렀다. 장소: 항구. 관계는 이상했다.</p><p>“상태가 안 좋아?”</p>')
        none('<p>미카: 안녕</p><p>노아: 왔어?</p><p>미카: 응</p><p>준: 시간 됐다</p>')
        none('<p>미카: “안녕”</p><p>노아: “왔어?”</p><p>준: “가자”</p>')
        none('<p>글.</p><div class="x-risu-choice"><button risu-btn="1">문을 연다</button><button risu-btn="2">기다린다</button><button risu-btn="3">돌아간다</button></div>')
        none('<div class="x-risu-chat"><div>미카</div><div>어디야?</div><div>오후 7:05</div></div><p>글.</p>')
        none('<details><summary>생각의 사슬</summary><p>장소: 항구</p><p>시간: 밤</p><p>호감도: 3</p><p>기분: 좋음</p></details><p>글.</p>')
        none('<div class="x-risu-risu-inlay-image" data-inlay-id="x"><img src="/a.png"></div><p>글.</p>')
        none('<p>글.</p><pre class="hljs"><code>const a = 1\nfunction run() {}\nreturn a</code></pre>')
        none('<p>그냥 글.</p>')
        none('')
    })
    it('inside one box around the whole answer', () => {
        const wrapped = (n: number) => `<div class="x-risu-page"><p>${'긴 이야기가 이어졌다. '.repeat(12)}</p><div class="x-risu-info"><div>장소: 숲</div><div>시간: 밤</div><div>호감도: ${n}</div></div></div>`
        expect(found([wrapped(4), wrapped(3)])?.words).toBe('장소: 숲 · 시간: 밤 · 호감도: 4')
    })
    it('what was chosen goes before what looks most like one, and is known again by how it is built or by its labels', () => {
        const two = (n: number) => `<div class="x-risu-phone"><div>새 글 ${n}개</div><div>좋아요 ${n}</div></div><p>글.</p><div class="x-risu-st"><div>장소: 숲</div><div>시간: 밤</div><div>기분: 좋음</div></div>`
        const answers = [answer(two(3)), answer(two(2))]
        expect(findStatus(answers)?.block.sign.look).toContain('x-risu-st')
        const phone = answers[1].blocks[0].sign
        expect(findStatus(answers, [phone])?.block.nodes[0].className).toBe('x-risu-phone')
        expect(findStatus([answer('<p>글.</p>')], [phone])).toBeNull()
        expect(sameSign({ kind: 'code', look: '', keys: ['장소', '시간', '체력'] }, { kind: 'code', look: '', keys: ['장소', '시간', '소지품'] })).toBe(true)
        expect(sameSign({ kind: 'code', look: '', keys: ['장소', '시간'] }, { kind: 'text', look: '', keys: ['장소', '시간'] })).toBe(false)
        expect(sameSign({ kind: 'code', look: '', keys: [] }, { kind: 'code', look: '', keys: [] })).toBe(false)
        expect(cleanSign(JSON.parse(JSON.stringify(phone)))).toEqual(phone)
        for (const bad of [null, 3, {}, { kind: 'box' }, { kind: 'other', look: 'x' }, { kind: 'box', keys: 'x' }]) expect(cleanSign(bad)).toBeUndefined()
    })
    it('two boxes that both look like one: the one shown until now stays', () => {
        const both = '<div class="x-risu-a"><div>장소: 숲</div><div>시간: 밤</div></div><p>글.</p><div class="x-risu-b"><div>기분: 좋음</div><div>복장: 외투</div></div>'
        const answers = () => [answer(both), answer(both)]
        const a = answers()[0].blocks.find((block) => block.sign.look.includes('x-risu-a'))!.sign
        const b = answers()[0].blocks.find((block) => block.sign.look.includes('x-risu-b'))!.sign
        expect(findStatus(answers(), undefined, a)?.block.sign.look).toBe(a.look)
        expect(findStatus(answers(), undefined, b)?.block.sign.look).toBe(b.look)
    })
    it('a box with a very long style of its own is known again from what was kept of it (g55)', () => {
        // no labels to know it by: a mark and a number
        const bar = (n: number, end = 'red') => answer(`<p>글.</p><div style="${'background-image:linear-gradient(90deg,#111,#222);'.repeat(20)}color:${end}"><i>◆</i> ${n}회</div>`).blocks[0].sign
        const kept = cleanSign(JSON.parse(JSON.stringify(bar(3))))!
        expect(kept.look.length).toBeLessThanOrEqual(600)
        expect(sameSign(kept, bar(70))).toBe(true)
        // the same up to there, and another one after it
        expect(sameSign(kept, bar(4, 'blue'))).toBe(false)
        expect(cleanSign(kept)).toEqual(kept)
    })
    it('how much is enough: one label word more or less (g50)', () => {
        // two such words at the end of the answer are not enough, three are
        const box = (...words: string[]) => found([`<p>글.</p><div class="x-risu-talk">${words.map((word) => `<div>${word}</div>`).join('')}</div>`])
        expect(box('시간', '기분', '우산')).toBeNull()
        expect(box('시간', '기분', '장소')?.kind).toBe('box')
        expect(found(['<p>글.</p><div class="x-risu-talk"><div class="x-risu-you">지금 시간 돼</div><div class="x-risu-me">응 왜</div></div><p>글.</p>'])).toBeNull()
    })
    it('one the work keeps folded, and its buttons are not among the words', () => {
        const folded = (n: number) => `<p>글.</p><details><summary>상태창</summary><div>장소: 숲</div><div>체력: ${n}</div><button risu-btn="x">쉬기</button></details>`
        const it = findStatus([answer(folded(3)), answer(folded(2))])!
        expect(it.block.nodes[0].tagName).toBe('DETAILS')
        expect(statusWords(linesOf(it.block.nodes, false))).toBe('장소: 숲 · 체력: 3')
    })
    it('lines, labels and pairs', () => {
        const root = document.createElement('div'); root.innerHTML = '<b>HP</b> 72<br>장소 : 숲<div>기분 · 좋음</div><style>.x{color:red}</style><table><tr><td>돈</td><td>3</td></tr></table>'
        const lines = linesOf([root])
        expect(lines).toEqual(['HP 72', '장소 : 숲', '기분 · 좋음', '돈 | 3'])
        expect(pairsOf(lines)).toEqual([{ label: 'HP', value: '72' }, { label: '장소', value: '숲' }, { label: '기분', value: '좋음' }, { label: '돈', value: '3' }])
        expect(labelsOf(['장소', '항구.', '“시간이 없어”'])).toEqual(['장소'])
        expect(isStatusWord('미카의 호감도')).toBe(true); expect(isStatusWord('안녕')).toBe(false); expect(isStatusWord('Timeless')).toBe(false)
        expect(statusWords(['[상태창]', '가'.repeat(200)])).toHaveLength(90)
    })
})
