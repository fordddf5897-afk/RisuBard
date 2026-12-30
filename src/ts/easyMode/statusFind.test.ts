import { describe, expect, it } from 'vitest'
import { cleanSign, findStatus, isStatusWord, labelsOf, linesOf, pairsOf, sameSign, statusBlocks, statusWords } from './statusFind'

const answer = (html: string, skip: string[] = []) => { const root = document.createElement('span'); root.className = 'chattext'; root.innerHTML = `<span data-painter-body style="display: contents">${html}</span>`; return { blocks: statusBlocks(root, skip) } }
const found = (html: string[], skip: string[] = []) => { const it = findStatus(html.map((one) => answer(one, skip))); return it ? { at: it.at, words: statusWords(it.block.lines), kind: it.block.sign.kind } : null }
const card = (place: string, time: string, liking: number, mood: string) => `<p>파도가 방파제를 넘었다. 시간은 느리게 흘렀다.</p><p><mark>“장소는 여기야: 항구.”</mark></p><div class="x-risu-st" style="border:1px solid #333"><div>🌊 ${place} <span>${time} · 비</span></div><div><div style="display:flex"><b>미카의 호감도</b><span>${liking} / 100</span></div><div style="height:8px"><div style="width:${liking}%"></div></div><div>기분 · ${mood}</div><div>소지품 · 낡은 표, 등불</div></div></div>`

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
        expect(findStatus(answers, phone)?.block.nodes[0].className).toBe('x-risu-phone')
        expect(findStatus([answer('<p>글.</p>')], phone)).toBeNull()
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
