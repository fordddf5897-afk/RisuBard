'use strict';
// 채팅에 값이 든 변수의 이름을 봇마다 알려 주는 길 (GET /api/bangju/chat-vars) — 변수를 쓰는 작품 세기가 쓴다.
//  - 로그인 없이는 답하지 않는다.
//  - 봇마다 채팅 수, 값이 든 채팅 수, 값이 든 변수의 이름을 준다. 값 자체는 어디에도 내보내지 않는다.
//  - 값이 없는 칸(null), "$"로 시작하지 않는 칸, 방주가 스스로 적는 값(bangju_…)은 세지 않는다.
//  - 읽기만 한다: 여러 번 불러도 저장 파일이 바뀌지 않는다.
//  - 깨진 채팅 파일, 목록에 없는 채팅의 폴더, 채팅 폴더가 없는 봇을 만나도 멈추지 않고, 읽지 못한 채팅 수를 알려 준다.
//   node t33.cjs <base>
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { client } = require('./h.cjs');
const { readChatVars, stateNames } = require('../../server/node/bangju/vars-routes.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SECRET = '비밀값-들키면-안됨';

(async () => {
    // --- the reading itself, on a folder made here
    ok('names of one chat: "$name" keys with a value; null, other keys, "$" alone and 방주\'s own values are left out',
        JSON.stringify(stateNames({ $hp: '1', $mp: 0, $flag: false, $empty: '', $gone: null, $none: undefined, other: 'x', $: 'y', $bangju_note_a: '1' })) === JSON.stringify(['hp', 'mp', 'flag', 'empty'])
        && stateNames(null).length === 0 && stateNames('x').length === 0 && stateNames([1]).length === 0);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-vars-'));
    const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
    put('characters/A/chats/one/metadata.json', JSON.stringify({ id: 'c1', name: 'Chat 1', scriptstate: { $hp: SECRET, $mp: '2' } }));
    put('characters/A/chats/two/metadata.json', '{ this is broken');
    put('characters/A/chats/three/metadata.json', JSON.stringify({ id: 'c3', name: 'Chat 3', scriptstate: { $hp: '5', $gold: 1 } }));
    put('characters/A/chats/left-behind/metadata.json', JSON.stringify({ id: 'gone', name: 'old', scriptstate: { $ghost: '1' } }));
    put('characters/A/chats/not-a-folder.txt', 'x');
    put('characters/B/chats/one/metadata.json', JSON.stringify({ id: 'b1', name: 'Chat 1' }));
    put('characters/D/chats/one/metadata.json', JSON.stringify({ id: 'd1', name: 'Chat 1', scriptstate: { $bangju_note_x: '1' } }));
    const repository = {
        loadSidebarIndex: () => ({ characters: [
            { id: 'A', chats: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }] },
            { id: 'B', chats: [{ id: 'b1' }] },
            { id: 'C', chats: [{ id: 'x1' }, { id: 'x2' }] },
            { id: 'D', chats: [{ id: 'd1' }] },
            { id: 'E', chats: [] },
            null, { name: 'no id' },
        ] }),
        characterDirectoryPath: id => { if (id === 'C') return path.join('characters', 'missing'); return path.join('characters', id); },
    };
    const made = await readChatVars({ repository, dataRoot: root });
    const A = made.characters.A;
    ok('a bot with values in two chats: both are counted, the names are joined, the chat left behind and the file that is not a folder are ignored',
        A.chats === 3 && A.liveChats === 2 && JSON.stringify(A.names.slice().sort()) === JSON.stringify(['gold', 'hp', 'mp']), JSON.stringify(A));
    ok('a chat without values, a chat with only 방주\'s own values and a bot without chats have nothing', JSON.stringify(made.characters.B) === JSON.stringify({ chats: 1, liveChats: 0, names: [] })
        && JSON.stringify(made.characters.D) === JSON.stringify({ chats: 1, liveChats: 0, names: [] }) && JSON.stringify(made.characters.E) === JSON.stringify({ chats: 0, liveChats: 0, names: [] }));
    ok('the broken chat file and the two chats of the bot whose folder is missing are reported as unread (3), and nothing stops', made.unread === 3 && JSON.stringify(made.characters.C) === JSON.stringify({ chats: 2, liveChats: 0, names: [] }), `unread ${made.unread}`);
    ok('no value is in the answer', !JSON.stringify(made).includes('비밀값') && Object.keys(made.characters).length === 5);
    fs.rmSync(root, { recursive: true, force: true });

    // --- the route, on the running server
    const stranger = await fetch(`${base}/api/bangju/chat-vars`);
    const strangerText = await stranger.text();
    ok('without signing in the route does not answer', stranger.status >= 400 && !strangerText.includes('characters'), `status ${stranger.status}`);

    const api = await client(base).login();
    const read = await api.readDb();
    const bots = read.db.characters;
    const first = await api.get('/api/bangju/chat-vars');
    const firstList = Object.values(first.json?.characters || {});
    ok('signed in: every bot is listed with its number of chats, and none has a value yet', first.status === 200 && firstList.length === bots.length
        && bots.every(bot => first.json.characters[bot.chaId]?.chats === bot.chats.length && first.json.characters[bot.chaId].liveChats === 0 && first.json.characters[bot.chaId].names.length === 0) && first.json.unread === 0,
        `status ${first.status} listed ${firstList.length} unread ${first.json?.unread}`);

    // values are put into chats the way the app saves a chat
    const saveChat = async (bot, index, scriptstate) => {
        const chat = bot.chats[index];
        const response = await fetch(`${base}/api/chat-content/${bot.chaId}/${index}`, { method: 'POST', headers: api.signed({ 'content-type': 'application/json', 'x-chat-id': chat.id }),
            body: JSON.stringify({ id: chat.id, name: chat.name, message: [{ role: 'char', data: `대화 내용 ${SECRET}` }], note: '', localLore: [], scriptstate }) });
        return response.status;
    };
    const [castle, town, plain] = bots;
    const saved = [
        await saveChat(castle, 0, { $hp: SECRET, $mp: 0, $gone: null, other: 'x', $bangju_note_a: '1' }),
        await saveChat(castle, 1, { $hp: '1', $gold: false }),
        await saveChat(town, 0, { $bangju_note_a: '1' }),
        await saveChat(plain, 0, {}),
    ];
    ok('chats with values are saved the way the app saves them', saved.every(status => status === 200), saved.join());
    const etagBefore = (await api.readDb()).etag;
    let answer = null;
    for (let turn = 0; turn < 60; turn++) {
        answer = await api.get('/api/bangju/chat-vars');
        if (answer.json?.characters?.[castle.chaId]?.liveChats === 2) break;
        await sleep(500);
    }
    const c = answer.json.characters[castle.chaId];
    ok('once the server has stored them: the bot with values in two chats has 2 chats with values and the names hp, mp, gold',
        c.chats === castle.chats.length && c.liveChats === 2 && JSON.stringify(c.names.slice().sort()) === JSON.stringify(['gold', 'hp', 'mp']), JSON.stringify(c));
    ok('a chat with only 방주\'s own values and a chat with no values are not counted', answer.json.characters[town.chaId].liveChats === 0 && answer.json.characters[town.chaId].names.length === 0
        && answer.json.characters[plain.chaId].liveChats === 0, JSON.stringify([answer.json.characters[town.chaId], answer.json.characters[plain.chaId]]));
    const raw = await (await fetch(`${base}/api/bangju/chat-vars`, { headers: api.signed() })).text();
    ok('the answer holds names and counts only: no value, no chat text, and it is not kept by the browser', !raw.includes('비밀값') && !raw.includes('대화 내용') && !raw.includes('bangju_note'));
    const cache = (await fetch(`${base}/api/bangju/chat-vars`, { headers: api.signed() })).headers.get('cache-control');
    ok('the answer is marked not to be stored', cache === 'no-store', String(cache));

    const many = await Promise.all(Array.from({ length: 6 }, () => api.get('/api/bangju/chat-vars')));
    ok('asked six times at once, every request is answered the same', many.every(one => one.status === 200 && JSON.stringify(one.json.characters) === JSON.stringify(many[0].json.characters)));
    const etagAfter = (await api.readDb()).etag;
    ok('asking changed nothing in the stored data', !!etagBefore && etagBefore === etagAfter, `${etagBefore} → ${etagAfter}`);
})().catch(error => { console.log('FAIL  the test itself broke  — ' + (error && error.stack || error)); process.exitCode = 1; });
