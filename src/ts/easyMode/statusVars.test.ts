import { describe, expect, test } from 'vitest'
import {
    defaultNames, emptyScan, isBotVariable, isCounted, liveNames, mergeLive, namesLine, orderFound, readChatVarsAnswer, scanLua, scanModule, scanRegexScripts, scanText, scanTriggers, scanWork, summaryText, totalsOf, workLine,
} from './statusVars'

const textScan = (text: unknown) => { const scan = emptyScan(); scanText(text, scan); return { writes: [...scan.writes], reads: [...scan.reads] } }
const luaScan = (code: unknown) => { const scan = emptyScan(); scanLua(code, scan); return { writes: [...scan.writes], reads: [...scan.reads], luaWrites: scan.luaWrites } }

describe('finding the chat variables a bot uses (for the status panel)', () => {
    test('{{setvar}}, {{addvar}} and {{setdefaultvar}} are writes, {{getvar}} is a read, whatever the case and the "_" in the function name', () => {
        expect(textScan('시작 {{setvar::hp::100}} {{addvar::gold::5}} {{setdefaultvar::호감도::0}} 지금 {{getvar::hp}} / {{getvar::mp}}')).toEqual({ writes: ['hp', 'gold', '호감도'], reads: ['hp', 'mp'] })
        expect(textScan('{{SetVar::a::1}}{{set_var::b::2}}{{ADD-VAR::c::1}}{{Get Var::d}}')).toEqual({ writes: ['a', 'b', 'c'], reads: ['d'] })
    })

    test('a call inside another call is found; a name built from another call is not guessed', () => {
        expect(textScan('{{setvar::total::{{calc::{{getvar::a}}+{{getvar::b}}}}}}')).toEqual({ writes: ['total'], reads: ['a', 'b'] })
        expect(textScan('{{#if {{equal::{{getvar::mood}}::happy}}}}웃는다{{/if}}')).toEqual({ writes: [], reads: ['mood'] })
        expect(textScan('{{setvar::hp_{{user}}::5}} {{getvar::score_{{char}}}}')).toEqual({ writes: [], reads: [] })
    })

    test('other functions, temporary and global variables, and plain text are not chat variables', () => {
        expect(textScan('{{settempvar::x::1}} {{tempvar::x}} {{getglobalvar::toggle_a}} {{random::a::b}} {{user}} {{char}}')).toEqual({ writes: [], reads: [] })
        expect(textScan('setvar::hp::100 그냥 글')).toEqual({ writes: [], reads: [] })
        expect(textScan(undefined)).toEqual({ writes: [], reads: [] })
        expect(textScan(12345)).toEqual({ writes: [], reads: [] })
        // a write needs a value after the name
        expect(textScan('{{setvar::alone}}')).toEqual({ writes: [], reads: [] })
    })

    test('Lua: names written as a literal are found (setState keeps "__name"); a name built at run time only counts as "Lua writes"', () => {
        expect(luaScan(`setChatVar(triggerId, "hp", 10)\nlocal g = getChatVar(id, 'gold')\nsetState(id, "inventory", items)\nlocal q = getState(id, 'quest')`))
            .toEqual({ writes: ['hp', '__inventory'], reads: ['gold', '__quest'], luaWrites: true })
        expect(luaScan(`setChatVar(id, "stat_" .. name, v)`)).toEqual({ writes: [], reads: [], luaWrites: true })
        expect(luaScan(`local function put(k, v) setChatVarChanged(id, k, v) end\nput("hp", 1)`)).toEqual({ writes: [], reads: [], luaWrites: true })
        expect(luaScan(`local hp = getChatVar(id, "hp")`)).toEqual({ writes: [], reads: ['hp'], luaWrites: false })
        expect(luaScan('')).toEqual({ writes: [], reads: [], luaWrites: false })
    })

    test('triggers: "set variable" effects, block effects that put a result in a variable, variable conditions, script in an effect text, and Lua', () => {
        const scan = emptyScan()
        scanTriggers([
            { conditions: [{ type: 'var', var: 'turn', value: '3', operator: '>' }, { type: 'exists', value: 'x' }], effect: [{ type: 'setvar', var: 'hp', value: '1', operator: '+=' }] },
            { effect: [{ type: 'v2SetVar', var: 'mp', value: '2', valueType: 'value', operator: '=', indent: 0 }, { type: 'v2Random', min: '1', max: '6', outputVar: 'dice', indent: 0 }] },
            { effect: [{ type: 'systemprompt', location: 'start', value: '{{setvar::scene::forest}} {{getvar::weather}}' }] },
            { effect: [{ type: 'triggerlua', code: 'setChatVar(id, "luaHp", 3)' }] },
            { effect: [{ type: 'setvar', var: '', value: '1' }] },
            null, 'broken', { effect: 'broken' },
        ], scan)
        expect([...scan.writes]).toEqual(['hp', 'mp', 'dice', 'scene', 'luaHp'])
        expect([...scan.reads]).toEqual(['turn', 'weather'])
        expect(scan.luaWrites).toBe(true)
    })

    test('regex scripts: script in "in" and "out" is read, and a display script whose output draws HTML is counted', () => {
        const scan = emptyScan()
        scanRegexScripts([
            { comment: 'status', in: '\\[HP:(\\d+)\\]', out: '{{setvar::hp::$1}}<div class="bar">$1</div>', type: 'editdisplay' },
            { comment: 'plain', in: 'a', out: 'b', type: 'editdisplay' },
            { comment: 'html but not display', in: 'a', out: '<b>a</b>', type: 'editoutput' },
            { comment: 'image', in: '<img=(.+?)>', out: '<img src="{{raw::$1}}">', type: 'editdisplay' },
        ], scan)
        expect([...scan.writes]).toEqual(['hp'])
        expect(scan.htmlRegex).toBe(2)
    })

    test('default variables: every "name=value" line is a declared name, once', () => {
        expect(defaultNames('hp=100\nmp=\n=bad\nno equal sign\nhp=5\n호감도=0')).toEqual(['hp', 'mp', '호감도'])
        expect(defaultNames(undefined)).toEqual([])
    })

    test('values in chats: only "$name" keys with a value count, per chat and over all chats', () => {
        expect(liveNames([
            { scriptstate: { $hp: '10', $mp: 0, $gone: null, other: 'x', $: 'y' } },
            { scriptstate: { $hp: '3', $gold: false } },
            { scriptstate: {} }, {}, null,
        ])).toEqual({ names: ['hp', 'mp', 'gold'], liveChats: 2, chats: 4 })
        expect(liveNames(undefined)).toEqual({ names: [], liveChats: 0, chats: 0 })
    })

    test('values 방주 itself keeps in a chat (the preset-note switches) are not a bot\'s variables', () => {
        expect(isBotVariable('hp')).toBe(true)
        expect(isBotVariable('bangju_note_ab12')).toBe(false)
        expect(liveNames([{ scriptstate: { $bangju_note_a: '1', $bangju_note_b: '0' } }, { scriptstate: { $bangju_note_a: '1', $hp: '3' } }])).toEqual({ names: ['hp'], liveChats: 1, chats: 2 })
    })

    test('the server\'s answer about the stored chats: names and counts are taken, anything else is dropped; a wrong answer is no answer', () => {
        const answer = readChatVarsAnswer({
            readAt: 'x', unread: 2,
            characters: {
                a: { chats: 5, liveChats: 2, names: ['hp', 'mp', 'hp', '', 7, 'bangju_note_x'] },
                b: { chats: 3, liveChats: 1, names: ['bangju_note_x'] },
                c: { chats: 1, liveChats: 9, names: ['gold'] },
                d: 'broken',
                e: { chats: -1, liveChats: 'x', names: 'nope' },
            },
        })
        expect(answer?.unread).toBe(2)
        expect([...(answer?.byId ?? [])]).toEqual([
            ['a', { names: ['hp', 'mp'], liveChats: 2, chats: 5 }],
            ['b', { names: [], liveChats: 0, chats: 3 }],
            ['c', { names: ['gold'], liveChats: 1, chats: 1 }],
            ['e', { names: [], liveChats: 0, chats: 0 }],
        ])
        expect(readChatVarsAnswer(null)).toBeNull()
        expect(readChatVarsAnswer({ error: '오류' })).toBeNull()
        expect(readChatVarsAnswer({ characters: {} })).toEqual({ byId: new Map(), unread: 0 })
    })

    test('what the server read is joined with the chats the app holds open (a value just written may not be stored yet)', () => {
        expect(mergeLive({ names: ['hp'], liveChats: 2, chats: 4 }, { names: ['hp', 'new'], liveChats: 1, chats: 4 })).toEqual({ names: ['hp', 'new'], liveChats: 2, chats: 4 })
        expect(mergeLive(undefined, { names: ['a'], liveChats: 1, chats: 1 })).toEqual({ names: ['a'], liveChats: 1, chats: 1 })
        // a bot whose chats the app has not opened: the app holds empty shells, the server knows the values
        const work = scanWork({ chaId: 'a', name: '성', chats: [{}, {}, {}] }, { names: ['hp', 'mp'], liveChats: 2, chats: 3 })
        expect(work).toMatchObject({ kind: 'live', live: ['hp', 'mp'], liveChats: 2, chats: 3 })
    })

    test('a bot: "live" when a chat holds a value, "writes" when the bot only has the means, "none" otherwise', () => {
        const live = scanWork({ chaId: 'a', name: ' 성 ', desc: '{{getvar::hp}}', chats: [{ scriptstate: { $hp: '9' } }, {}], defaultVariables: 'hp=10' })
        expect(live).toMatchObject({ chaId: 'a', name: '성', kind: 'live', live: ['hp'], liveChats: 1, chats: 2, writes: ['hp'], luaWrites: false, readsOnly: [], htmlRegex: 0 })
        const writes = scanWork({
            chaId: 'b', name: '숲', firstMessage: '{{setvar::day::1}}', alternateGreetings: ['{{setvar::route::b}}'], globalLore: [{ content: '{{addvar::day::1}} {{getvar::weather}}' }],
            triggerscript: [{ effect: [{ type: 'setvar', var: 'gold', value: '1' }] }], chats: [{ scriptstate: {} }],
        })
        expect(writes).toMatchObject({ kind: 'writes', live: [], liveChats: 0, chats: 1, writes: ['day', 'route', 'gold'], readsOnly: ['weather'] })
        const lua = scanWork({ chaId: 'c', name: '탑', triggerscript: [{ effect: [{ type: 'triggerlua', code: 'setChatVar(id, k, v)' }] }], chats: [] })
        expect(lua).toMatchObject({ kind: 'writes', writes: [], luaWrites: true })
        const none = scanWork({ chaId: 'd', name: '', desc: '{{getvar::set_by_a_module}}', customscript: [{ in: 'x', out: '<div>x</div>', type: 'editdisplay' }], chats: [{}] })
        expect(none).toMatchObject({ name: '(이름 없음)', kind: 'none', writes: [], readsOnly: ['set_by_a_module'], htmlRegex: 1 })
    })

    test('which bots are counted: bots in use (no groups, nothing in the trash)', () => {
        expect([{ chaId: 'a' }, { chaId: 'g', type: 'group' }, { chaId: 't', trashTime: 3 }, null, undefined].filter(isCounted)).toEqual([{ chaId: 'a' }])
    })

    test('a module that writes variables is listed with whether it is on for every chat; one that writes none is not', () => {
        expect(scanModule({ id: 'm1', name: '상태 모듈', lorebook: [{ content: '{{setvar::hp::1}}' }], regex: [{ in: 'a', out: '{{addvar::turn::1}}', type: 'editoutput' }] }, ['m1']))
            .toEqual({ id: 'm1', name: '상태 모듈', writes: ['hp', 'turn'], luaWrites: false, on: true })
        expect(scanModule({ id: 'm2', name: '', trigger: [{ effect: [{ type: 'triggerlua', code: 'setState(id, k, v)' }] }] }, ['m1']))
            .toEqual({ id: 'm2', name: '(이름 없음)', writes: [], luaWrites: true, on: false })
        expect(scanModule({ id: 'm3', name: '그림 묶음', lorebook: [{ content: '{{getvar::hp}}' }] })).toBeNull()
    })

    test('the totals, the order (most values first) and the lines shown', () => {
        const found = [
            scanWork({ chaId: 'n', name: '없음', chats: [{}] }),
            scanWork({ chaId: 'h', name: '꾸밈', customscript: [{ in: 'x', out: '<b>x</b>', type: 'editdisplay' }], chats: [{}] }),
            scanWork({ chaId: 'w', name: '적기만', defaultVariables: 'a=1', triggerscript: [{ effect: [{ type: 'triggerlua', code: 'setChatVar(id, k, v)' }] }], chats: [{}] }),
            scanWork({ chaId: 'l1', name: '하나', chats: [{ scriptstate: { $a: '1' } }] }),
            scanWork({ chaId: 'l2', name: '둘', chats: [{ scriptstate: { $a: '1', $b: '2' } }, {}] }),
        ]
        expect(totalsOf(found)).toEqual({ works: 5, live: 2, writes: 1, none: 2, noneWithHtml: 1 })
        expect(orderFound(found).map((work) => work.chaId)).toEqual(['l2', 'l1', 'w', 'h', 'n'])
        expect(found.map(workLine)).toEqual([
            '변수 없음',
            '변수 없음 · HTML로 꾸미는 정규식 1개',
            '적는 변수 1개 · Lua가 변수를 적음 · 값이 든 채팅은 아직 없음',
            '값이 든 변수 1개 · 값이 든 채팅 1/1개',
            '값이 든 변수 2개 · 값이 든 채팅 1/2개',
        ])
        expect(namesLine(['a', 'b', 'c'], 2)).toBe('a, b 외 1개')
        expect(namesLine(['a', 'b'], 2)).toBe('a, b')
        expect(namesLine([])).toBe('')
    })

    test('"결과 복사" holds counts and names — of bots, modules and variables — and never a value', () => {
        const found = [
            scanWork({ chaId: 'l', name: '성', chats: [{ scriptstate: { $hp: '비밀 값 123', $mp: '7' } }] }),
            scanWork({ chaId: 'w', name: '숲', firstMessage: '{{setvar::day::비밀 시작값}}', chats: [{}] }),
            scanWork({ chaId: 'n', name: '없음', chats: [{}] }),
        ]
        const text = summaryText(found, [{ id: 'm', name: '상태 모듈', writes: ['hp'], luaWrites: false, on: true }, { id: 'k', name: '주사위', writes: [], luaWrites: true, on: false }], ['turn'])
        expect(text).toBe([
            '방주 · 변수를 쓰는 작품 세기',
            '쓰는 작품 3개',
            '- 값이 들어 있는 작품: 1개',
            '- 값은 아직 없지만 변수를 적는 작품: 1개',
            '- 변수를 쓰지 않는 작품: 1개 (그 가운데 메시지를 HTML로 꾸미는 정규식이 있는 작품 0개)',
            '변수를 적는 모듈: 2개 — 상태 모듈(켜짐), 주사위',
            '앱 전체 기본 변수: 1개',
            '',
            '[값이 들어 있는 작품]',
            '1. 성 — 값이 든 변수 2개 · 값이 든 채팅 1/1개: hp, mp',
            '',
            '[값은 아직 없지만 변수를 적는 작품]',
            '1. 숲 — 적는 변수 1개 · 값이 든 채팅은 아직 없음: day',
        ].join('\n'))
        expect(text).not.toContain('비밀')
        expect(summaryText([], [], [])).toContain('변수를 적는 모듈: 0개\n')
        expect(summaryText([], [], [], 3).split('\n')).toContain('저장된 파일을 읽지 못한 채팅: 3개 (세지 않았습니다)')
        expect(summaryText([], [], [], 0)).not.toContain('읽지 못한')
    })
})
