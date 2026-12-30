import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { backBlocks, findBeside, panelBlock, sameSign, cleanSign } from './statusFind'
import { codeLabels, cut, howLine, judge, judgePlugin, literalsOf, moduleMaterial, NOTHING, piecesOf, plainPiece, plainText, TOLD, withEverywhere, withModules, type HuntMaterial } from './statusHunt'

const ROOT = join(__dirname, '../../..')
const none: HuntMaterial = { scripts: [], back: '', first: [], answers: [], code: [], told: false }
const of = (part: Partial<HuntMaterial>) => { const found = judge({ ...none, ...part }); return { level: found.level, how: found.how.join(), labels: found.labels.join(), seen: found.seen } }
const script = (out: string, taken = '\\[상태\\|(.+?)\\|(.+?)\\]', name = '') => ({ name, in: taken, out, type: 'editdisplay' })
const card = '<div class="st"><div>장소: $1</div><div>시간: $2</div><div>호감도: {{getvar::love}} / 100</div></div>'

describe('telling a status window from the files of a bot (g51)', () => {
    it('a script that draws one, told by what it puts out; no script of the work is run', () => {
        expect(of({ scripts: [script(card)] })).toEqual({ level: 'sure', how: 'script', labels: '장소,시간,호감도', seen: false })
        // the piece of its pattern that stands in the last answer letter for letter: it is there when the chat is opened
        expect(of({ scripts: [script(card)], answers: ['비가 내렸다.\n\n[상태|항구|밤]'] })).toEqual({ level: 'sure', how: 'script', labels: '장소,시간,호감도', seen: true })
        // a pattern that would never come to an end when it is run
        expect(of({ scripts: [script(card, '(a+)+$')], answers: ['a'.repeat(5000) + '!'] }).level).toBe('sure')
        // the box only wraps what the model writes; its name or its pattern says what it is for
        expect(of({ scripts: [script('<div class="hud">$1</div>', '<status>([\\s\\S]*?)</status>')] })).toEqual({ level: 'maybe', how: 'script', labels: '', seen: false })
        expect(of({ scripts: [script('<div>$1 $2</div>', '\\[장소: (.+?)\\| 시간: (.+?)\\]')] })).toEqual({ level: 'maybe', how: 'script', labels: '장소,시간', seen: false })
        // one label alone, with a longer text beside it: only when it comes again in each answer
        expect(of({ scripts: [script('<div>호감도: $1 — 미카는 아직 마음을 열지 않았다</div>', '\\[love (\\d+)\\]')] }).level).toBe('maybe')
    })
    it('in the last answers, in the first message, in the background', () => {
        const answer = (n: number) => `이야기.\n\n\`\`\`\n[상태창]\n장소: 숲\n체력: ${n}/100\n소지품: 활\n\`\`\``
        expect(of({ answers: [answer(3), answer(2)] })).toMatchObject({ level: 'sure', how: 'answer', seen: true })
        // the model's own words in a tag of their own, which a script of the work only puts in a box
        expect(of({ answers: ['글.\n\n<status>\n시간: 밤\n장소: 집\n호감도: 30\n</status>'], scripts: [script('<div class="st">$1</div>', '<status>([\\s\\S]*?)</status>')] })).toEqual({ level: 'sure', how: 'answer,script', labels: '시간,장소,호감도', seen: true })
        expect(of({ first: [`안녕.\n\n장소: 숲 | 시간: 밤 | 날씨: 비 | 호감도: 3`] })).toMatchObject({ level: 'sure', how: 'first', seen: false })
        expect(of({ back: card })).toMatchObject({ level: 'sure', how: 'back', seen: true })
        expect(of({ back: '<style>.x{color:red}</style><img src="/a.png">' }).level).toBe('none')
    })
    it('only told to, or drawn by a code: it may be', () => {
        expect(of({ told: true })).toEqual({ level: 'maybe', how: 'told', labels: '', seen: false })
        expect(of({ code: ['listenEdit("editDisplay", function(id, text) return text .. "<div>장소: " .. place .. "</div><div>호감도: " .. love .. "</div>" end)'] })).toEqual({ level: 'maybe', how: 'code', labels: '장소,호감도', seen: false })
        expect(codeLabels('const status = 1; const time = "time"; fetch("status")')).toEqual([])
        expect(codeLabels('box.innerHTML = `<b>HP</b> ${hp}<br><b>Mood</b> ${mood}`')).toEqual(['HP', 'Mood'])
    })
    it('nothing: talk, a messenger, choices, pictures, scripts for something else', () => {
        expect(of({})).toEqual({ level: 'none', how: '', labels: '', seen: false })
        expect(of({ answers: ['“장소는 여기야.” 그는 웃었다. 시간이 흘렀다.'], first: ['안녕, 시간 있어?'] }).level).toBe('none')
        expect(of({ scripts: [script('<div class="phone"><div>새 글 $1개</div><div>좋아요 $1</div></div>', '\\[폰\\|(\\d+)\\]'), script('<img src="{{raw::$1}}">', '<img="(.+?)">'), script('@@emo happy', 'smile'), script('', 'x')] }).level).toBe('none')
        expect(of({ scripts: [script('<button risu-btn="$1">$1</button>', '\\[고르기: (.+?)\\]')] }).level).toBe('none')
    })
    it('a work gets what its module has; a module and a plugin', () => {
        const module = judge(moduleMaterial({ regex: [{ comment: '', in: 'x', out: card, type: 'editdisplay' }, { comment: '', in: 'x', out: card, type: 'editinput' }], lorebook: [{ content: '답 끝에 상태창을 적는다.' }], trigger: [{ effect: [{ type: 'triggerlua', code: 'x' }] }] }))
        expect(module.how).toEqual(['script', 'told'])
        const work = withModules({ ...NOTHING }, ['m', 'gone'], new Map([['m', module]]))
        expect(work).toMatchObject({ level: 'sure', how: ['module'] })
        expect(NOTHING.how).toEqual([]); expect(howLine(work)).toBe('묶인 모듈에 있음')
        const box = 'await risuai.setChatPanel(`<div>장소: ${a}</div><div>시간: ${b}</div><div>호감도: ${c}</div>`)'
        expect(judgePlugin(box, '3.0')).toMatchObject({ level: 'maybe', how: ['panel'], labels: ['장소', '시간', '호감도'] })
        // a plugin of API 3 draws in a window of its own unless it asks for the app's
        expect(judgePlugin(box.replace('risuai.setChatPanel(', 'document.body.append('), '3.0').level).toBe('none')
        expect(judgePlugin(box.replace('risuai.setChatPanel(', 'document.body.append('), '2.1').how).toEqual(['draw'])
        expect(judgePlugin('risuai.setChatPanel("<div>번역</div>")', '3.0').level).toBe('none')
    })
    it('of a chat only the words that are labels are told, never a line somebody says there (g55)', () => {
        const box = '글.\n\n<div class="st"><div>장소: 옥상</div><div>미카의 호감도: 30</div><div>관계를 끝내고 싶다</div><div>시간이 없어서 그는 말했다: 가자</div><div>기분</div></div>'
        const labels = judge({ ...none, answers: [box, box] }).labels
        expect(labels).toEqual(['장소', '호감도', '시간이'])
        expect(judge({ ...none, first: [box] }).labels).toEqual(labels)
        // what a script of the work draws is no chat: there a label may stand over its value
        expect(judge({ ...none, scripts: [script('<div class="st"><div>장소</div><div>$1</div><div>시간</div><div>$2</div><div>기분</div><div>$3</div></div>')] }).labels).toEqual(['장소', '시간', '기분'])
    })
    it('a module that is on for all works counts for the work it draws in (g55)', () => {
        const pieces = piecesOf({ ...none, scripts: [script(card), script('<b>$1</b>', '<b>(.+)</b>'), script(card, '(.+)')] })
        expect(pieces).toEqual([{ piece: '[상태|', level: 'sure', labels: ['장소', '시간', '호감도'] }])
        expect(withEverywhere({ ...NOTHING }, ['비가 왔다.', '글. [상태|항구|밤]'], pieces)).toEqual({ level: 'sure', how: ['everywhere'], labels: ['장소', '시간', '호감도'], seen: true })
        expect(withEverywhere({ ...NOTHING }, ['비가 왔다.'], pieces)).toEqual(NOTHING)
        expect(howLine(withEverywhere({ ...NOTHING }, ['[상태|a|b]'], pieces))).toBe('전체에 켠 모듈이 꾸밈')
    })
    it('odd texts do not hold it up (g55)', () => {
        const quick = (work: () => unknown) => { const start = performance.now(); work(); return performance.now() - start }
        // tags and spaces alone, tags and marks that never close: these took many seconds
        for (const odd of ['<b> </b>\n'.repeat(6000), '\n'.repeat(58000), '<'.repeat(58000), '<style '.repeat(8000), '<think>'.repeat(8000), '$<'.repeat(29000)]) {
            expect(quick(() => codeLabels(`box.innerHTML = \`${odd}\``))).toBeLessThan(700)
        }
        expect(quick(() => codeLabels(`<div>${'[['.repeat(200000)}`))).toBeLessThan(700)
        // the server cuts a long code: its last text never closes, and has many marks written with a backslash (g55-7. It was 15 seconds)
        const cutOff = `x = "<div>장소: a</div><div>기분: b</div>"\n${JSON.stringify('<div class="a">장소: "b"</div>'.repeat(12000)).slice(0, 300000)}`
        for (const mark of ['"', "'", '`']) {
            let labels: string[] = []
            expect(quick(() => { labels = codeLabels(cutOff.replaceAll('"', mark)) })).toBeLessThan(700)
            expect(labels).toEqual(['장소', '기분'])
        }
        expect(literalsOf('"a\\"b\\"c\n"d" \'e\\\'f\n\'g\' "h\\\n"i"')).toEqual(['"d"', "'g'", '"i"'])
        // and what is found is as before
        expect(codeLabels('x = `<style>.시간{}</style>\n\n <div> 장소 </div>\n\n<p>기분: ${a}</p>`')).toEqual(['장소', '기분'])
        expect(literalsOf('a = "x\\"y" .. [[ 장소 ]] .. [==[ ]] ]==] .. \'b\' "open\n`c\nd` [=[ never')).toEqual(['"x\\"y"', '[[ 장소 ]]', '[==[ ]] ]==]', "'b'", '`c\nd`'])
        expect(cut('a<style>x</STYLE>b<style>c', /<style\b/, () => '</style>')).toBe('ab<style>c')
        expect(plainText('a<think>x</think>b<thinking>c')).toBe('ab<thinking>c')
    })
    it('the text without what is filled in, and the piece of a pattern that stands as it is', () => {
        expect(plainText('{{#if {{? {{getvar::a}} > 1}}}}HP {{getvar::hp}}{{/if}} $1 {{user}}')).toBe('HP 1 1 이름')
        expect(plainPiece('\\[상태\\|(.+?)\\|(\\d+)\\]')).toBe('[상태|')
        expect(plainPiece('<status>([\\s\\S]*?)</status>')).toBe('</status>')
        expect(plainPiece('(.+)')).toBe(''); expect(plainPiece('ab?c{2}')).toBe('')
    })
    it('the server gathers from a bot what is looked at here, by the same words', () => {
        const server = createRequire(import.meta.url)(join(ROOT, 'server/node/bangju/status-read.cjs')) as { materialOf: (card: unknown) => HuntMaterial & { modules: string[] }; TOLD: RegExp }
        expect(server.TOLD.source).toBe(TOLD.source)
        const material = server.materialOf({ customscript: [{ comment: '상태', in: 'x', out: `<style>.a{}</style>${card}`, type: 'editdisplay' }, { in: 'x', out: 'y', type: 'editinput' }], firstMessage: '안녕', globalLore: [{ content: 'Always end with a status window.' }], triggerscript: [{ effect: [{ type: 'v2SetDisplayState', value: '<div>장소: a</div><div>시간: b</div>' }] }], modules: ['m'] })
        expect(material.scripts).toEqual([{ name: '상태', in: 'x', out: card, type: 'editdisplay' }])
        expect(judge({ ...none, ...material })).toMatchObject({ level: 'sure', how: ['script', 'code', 'told'] })
        expect(server.materialOf(null)).toMatchObject({ scripts: [], told: false })
    })
})

describe('a status window beside the chat (g51)', () => {
    const back = (html: string) => { const root = document.createElement('div'); root.innerHTML = html; return backBlocks(root) }
    it('in the background, and in a box of a plugin; the one chosen before the one most like it', () => {
        const blocks = back('<style>.x{}</style><div class="x-risu-menu"><button>설정</button></div><div class="x-risu-hud"><div>장소: 숲</div><div>시간: 밤</div></div>')
        const section = document.createElement('section'); section.innerHTML = '<div>새 글 3개</div>'
        const panel = panelBlock(section, 'news')!
        expect(findBeside([...blocks, panel])?.sign).toMatchObject({ place: 'back', keys: ['장소', '시간'] })
        expect(findBeside([...blocks, panel], panel.sign)?.nodes[0]).toBe(section)
        expect(findBeside(back('<div><button>설정</button></div>'))).toBeNull()
        // the same box in an answer is another one; and it is remembered with its place
        const hud = blocks.at(-1)!.sign
        expect(sameSign(hud, { ...hud, place: undefined })).toBe(false)
        expect(cleanSign(JSON.parse(JSON.stringify(panel.sign)))).toEqual(panel.sign)
        expect(panelBlock(document.createElement('section'), 'x')).toBeNull()
    })
    it('RisuBard still draws them where they are looked for', () => {
        expect(readFileSync(join(ROOT, 'src/lib/ChatScreens/BackgroundDom.svelte'), 'utf8')).toContain('<div class="absolute top-0 left-0 w-full h-full">')
        const screen = readFileSync(join(ROOT, 'src/lib/ChatScreens/ChatScreen.svelte'), 'utf8')
        expect(screen.match(/<BackgroundDom \/>/g)).toHaveLength(3)
        expect(screen).toContain('data-chat-dock-workspace>')
        expect(readFileSync(join(ROOT, 'src/lib/ChatScreens/DefaultChatScreen.svelte'), 'utf8')).toContain('data-plugin-chat-panel={panel.id}')
    })
    it('an earlier turn is not read out of RisuBard\'s ChatBody (g55)', () => {
        // it asks for translations, and from 1.2.5 on it first shows that it is loading: what is read then is not the message
        expect(readFileSync(join(__dirname, 'statusWatch.svelte.ts'), 'utf8')).not.toMatch(/^import .*ChatBody/m)
    })
})
