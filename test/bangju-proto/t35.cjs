'use strict';
// 작품 하나의 대화마다 마지막 메시지를 한 번에 알려 주는 길 (/api/bangju/chat-lines/:chaId).
//
// 2026-12-18 사용자의 복사본: 간편 모드의 작품 화면이 대화 기록과 "이어하기"를 3~5초 늦게 보여 줬다. 작품 화면은 대화마다
// RisuBard의 /api/chat-preview를 물었는데, 서버가 색인에서 바로 읽지 못하는 대화(메시지가 없는 대화였다)를 만나면
// 저장 자료 전체를 다시 풀어 읽는 예비 길로 넘어가 3초 넘게 걸렸다(그동안 서버는 다른 요청에 답하지 못한다).
//
// 방주의 길은 RisuBard가 빠른 길에서 쓰는 함수로 색인에 있는 대화의 끝만 읽고, 못 읽으면 못 읽었다고만 답한다.
//  - 로그인 없이는 답하지 않는다.
//  - 대화마다 마지막 메시지가 RisuBard의 미리보기와 같다. 메시지가 없는 대화는 "비어 있음".
//  - 대화를 저장하면 바로 그 내용이 보인다.
//  - **서버가 보관 사본을 치워 둔 상태에서 물어도 그 사본을 다시 만들게 하지 않는다**(= 저장 자료 전체를 읽지 않는다).
//  - 서버가 모르는 작품, 60개가 넘는 대화, 읽다가 난 오류, 파일이 없는 대화, 서버가 준비되지 않은 때의 답.
//  - **이 길은 모든 봇의 모든 파일을 훑는 확인(hasExternalChanges)을 부르지 않는다.** g32에서는 불렀고, 사용자의 NAS에서
//    대화를 한 뒤의 첫 요청이 6.6초·10초 걸리며 그동안 서버가 멈췄다(2026-12-18에 잼).
//   node t35.cjs <base> <root>
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { client, serverHash } = require('./h.cjs');
const { readChatLines, registerBangjuChatLinesRoutes, LIMIT } = require('../../server/node/bangju/chat-lines-routes.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const copyKept = () => { try { return Boolean(JSON.parse(fs.readFileSync(path.join(root, 'kv/manifest.json'), 'utf8')).entries['database/database.bin']); } catch { return null; } };

(async () => {
    // ---------- the rules, without a server
    const index = { characters: [{ id: 'bot', chats: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }, { id: '' }, null] }, { id: 'many', chats: Array.from({ length: LIMIT + 10 }, (_, at) => ({ id: `m${at}` })) }] };
    const calls = [];
    const repository = {
        loadSidebarIndex: () => index,
        loadIndexedChatPreview: (chaId, at) => {
            calls.push(`${chaId}/${at}`);
            if (chaId === 'many') return { id: `m${at}`, bindedPersona: '', lastMessage: { role: 'char', data: `줄 ${at}`, time: at } };
            if (at === 0) return { id: 'a', bindedPersona: 'p', lastMessage: { role: 'user', data: '안녕', time: 5 } };
            if (at === 1) return { id: 'b', bindedPersona: '', lastMessage: null };
            if (at === 2) throw Object.assign(new Error('no such file'), { code: 'ENOENT' });
            if (at === 3) throw Object.assign(new Error('checksum'), { code: 'CHECKSUM_MISMATCH' });
            if (at === 4) return { id: 'someone-else', bindedPersona: '', lastMessage: { role: 'char', data: '다른 대화', time: 1 } };
            return null;
        },
    };
    // (the server holds chat "f" in memory, newer than its files; chat "g" is held too, but its messages were put away elsewhere)
    index.characters[0].chats.push({ id: 'f' }, { id: 'g' });
    const liveChat = (chaId, chatId) => (chaId === 'bot' && chatId === 'f' ? { id: 'f', bindedPersona: '', message: [{ role: 'user', data: '옛말' }, { role: 'char', data: '방금 한 말', time: 9 }] }
        : chaId === 'bot' && chatId === 'g' ? { id: 'g', cold: true, message: [{ role: 'char', data: '치워 둔 표시' }] } : null);
    const isCold = chat => chat.cold === true;
    const told = await readChatLines({ repository, liveChat, isCold }, 'bot');
    ok('each chat of the list is told as it is: a last message, no messages, no files at all, not readable, not the chat that stands there any more', told.ready === true && told.known === true && told.listed === 9 && told.more === false
        && JSON.stringify(told.chats) === JSON.stringify([{ id: 'a', state: 'last', lastMessage: { role: 'user', data: '안녕', time: 5 } }, { id: 'b', state: 'empty' }, { id: 'c', state: 'empty', why: 'no-files' },
            { id: 'd', state: 'unread', why: 'CHECKSUM_MISMATCH' }, { id: 'e', state: 'unread', why: 'moved' },
            { id: 'f', state: 'last', lastMessage: { role: 'char', data: '방금 한 말', time: 9 } }, { id: 'g', state: 'empty' }]), JSON.stringify(told));
    ok('a chat the server holds in memory is told from there (the newest), and its files are not read; one whose messages were put away shows none', !calls.includes('bot/7') && !calls.includes('bot/8') && calls.includes('bot/0'), calls.join(','));
    const unknown = await readChatLines({ repository }, 'nobody');
    ok('a work the server does not know is told as unknown, with no chats', unknown.ready === true && unknown.known === false && unknown.listed === 0 && unknown.chats.length === 0, JSON.stringify(unknown));
    calls.length = 0;
    const many = await readChatLines({ repository }, 'many');
    ok(`of a long list only the first ${LIMIT} are read, and the answer says that there are more`, many.chats.length === LIMIT && many.more === true && many.listed === LIMIT + 10 && calls.length === LIMIT && many.chats[LIMIT - 1].id === `m${LIMIT - 1}`, `${many.chats.length} ${many.more} calls ${calls.length}`);

    // the way itself: who may ask, and what it says when the files cannot be used right now
    const handlers = {};
    const state = { ready: true, auth: true, breakList: false };
    registerBangjuChatLinesRoutes({ get: (route, handler) => { handlers[route] = handler; } }, {
        auth: async () => state.auth,
        repository: { ...repository, loadSidebarIndex: () => { if (state.breakList) throw new Error('broken list'); return index; } },
        filesReady: () => { if (state.ready === 'throws') throw new Error('x'); return state.ready; },
        logger: { warn: () => {} },
    });
    const ask = async chaId => { const sent = { body: undefined, headers: {} }; const res = { set(name, value) { sent.headers[name] = value; return res; }, json(body) { sent.body = body; return res; } }; await handlers['/api/bangju/chat-lines/:chaId']({ params: { chaId } }, res); return sent; };
    state.auth = false;
    const refused = await ask('bot');
    state.auth = true;
    const answered = await ask('bot');
    state.ready = false;
    const notReady = await ask('bot');
    state.ready = 'throws';
    const readyThrows = await ask('bot');
    state.ready = true; state.breakList = true;
    const listBroken = await ask('bot');
    ok('without a login nothing is sent; with one the answer comes and is not kept by the browser', refused.body === undefined && answered.body?.ready === true && answered.body.chats.length === 5 + 2 && answered.headers['Cache-Control'] === 'no-store', JSON.stringify(refused.body));
    ok('when the files cannot be used right now (the server not ready, or the list unreadable) the answer is "not ready" — never a guess', JSON.stringify(notReady.body) === '{"ready":false}' && JSON.stringify(readyThrows.body) === '{"ready":false}' && JSON.stringify(listBroken.body) === '{"ready":false}',
        `${JSON.stringify(notReady.body)} ${JSON.stringify(readyThrows.body)} ${JSON.stringify(listBroken.body)}`);

    // the line that hangs this way on the server hands over only light checks: not the one that walks every file of every bot
    const hook = fs.readFileSync(path.join(__dirname, '../../server/node/server.cjs'), 'utf8').split('\n').filter(line => line.includes('registerBangjuChatLinesRoutes'));
    ok('the server asks only light questions before answering — not "did anyone change a file", which walks every file of every bot', hook.length === 1 && hook[0].includes('filesReady: () => canonicalProjectionReady && isRemoteMigrationDone()')
        && !hook[0].includes('hasExternalChanges') && !fs.readFileSync(path.join(__dirname, '../../server/node/bangju/chat-lines-routes.cjs'), 'utf8').replace(/^\s*\/\/.*$/gm, '').includes('hasExternalChanges'), hook.join(' | ').slice(0, 300));

    // ---------- the real server
    const api = await client(base).login();
    let read = await api.readDb();
    const [first, second] = read.db.characters;
    const total = read.db.characters.length;
    const post = async (url, body, extra = {}) => (await fetch(base + url, { method: 'POST', headers: api.signed({ 'content-type': 'application/json', ...extra }), body: JSON.stringify(body) })).status;
    const saveChat = (bot, at, message) => post(`/api/chat-content/${bot.chaId}/${at}`, { id: bot.chats[at].id, name: bot.chats[at].name, message, note: '', localLore: [] }, { 'x-chat-id': bot.chats[at].id });
    const lines = async chaId => { const response = await fetch(`${base}/api/bangju/chat-lines/${chaId}`, { headers: api.signed({}) }); let json = null; try { json = await response.json(); } catch { /* told below */ } return { status: response.status, json }; };
    const appPreview = async (bot, at, id = bot.chats[at].id) => { const response = await fetch(`${base}/api/chat-preview/${bot.chaId}/${at}`, { headers: api.signed({ 'x-chat-id': id }) }); let json = null; try { json = await response.json(); } catch { /* */ } return { status: response.status, json }; };

    const noLogin = await fetch(`${base}/api/bangju/chat-lines/${first.chaId}`);
    ok('the real server refuses the question without a login', noLogin.status !== 200, String(noLogin.status));

    // a bot whose only chat has no messages (what the app makes when a card is imported)
    const emptyBot = { ...first, chaId: crypto.randomUUID(), name: '빈 대화 봇', chatPage: 0, chats: [{ message: [], note: '', name: 'Chat 1', localLore: [], id: crypto.randomUUID() }] };
    const added = await api.patchDb([{ op: 'add', path: '/characters/-', value: emptyBot }], serverHash(read.db));
    ok('a bot with one chat without messages is added', added.status === 200, String(added.status));
    // a chat that is only a name in the list — its content was never stored on the server. (This is what was slow in the user's
    // library: RisuBard's preview finds such a chat neither in memory nor in the files, and reads the whole data each time.)
    read = await api.readDb();
    const firstAt = read.db.characters.findIndex(c => c.chaId === first.chaId);
    const shell = { id: crypto.randomUUID(), name: '껍데기 대화', _stub: true };
    const shelled = await api.patchDb([{ op: 'add', path: `/characters/${firstAt}/chats/-`, value: shell }], serverHash(read.db));
    ok('a chat that is only a name in the list (nothing stored for it) is added to a bot with two chats', shelled.status === 200 && (await api.readDb()).db.characters[firstAt].chats.map(chat => chat.id).join() === [...first.chats.map(chat => chat.id), shell.id].join(), String(shelled.status));

    // the server is brought to the state it is in while the app is used: its stored copy put aside
    let saves = 0;
    for (let turn = 1; turn <= 8 && copyKept() !== false; turn++) {
        if (await saveChat(second, 0, [{ role: 'user', data: `말 ${turn}`, time: 1700000000000 + turn }, { role: 'char', data: `대답 ${turn}`, time: 1700000000500 + turn }]) === 200) saves += 1;
        for (let wait = 0; wait < (turn === 1 ? 16 : 10) && copyKept() !== false; wait++) await sleep(1000);
    }
    const putAside = copyKept() === false;
    ok('after chats were saved the server has put its stored copy aside (the state the app is in while it is used)', putAside, `saves ${saves}, copy kept: ${copyKept()}`);

    const one = await lines(first.chaId);
    const previews = [await appPreview(first, 0), await appPreview(first, 1)];
    const real = (one.json?.chats || []).filter(chat => chat.id !== shell.id);
    ok('for the bot\'s two chats with messages the answer has both, each with the same last message RisuBard\'s own preview gives', one.status === 200 && one.json?.ready === true && one.json.known === true && one.json.more === false
        && real.length === 2 && real.every((chat, at) => chat.id === first.chats[at].id && chat.state === 'last' && JSON.stringify(chat.lastMessage) === JSON.stringify(previews[at].json?.lastMessage)),
        `${JSON.stringify(one.json).slice(0, 300)} / ${JSON.stringify(previews.map(p => p.json?.lastMessage)).slice(0, 200)}`);
    const shellTold = (one.json?.chats || []).find(chat => chat.id === shell.id);
    ok('the chat that is only a name is told as empty, or not at all (then the app takes it for empty) — never as something that must be asked the slow way', !shellTold || shellTold.state === 'empty',
        `${JSON.stringify(shellTold || 'not in the answer')} (listed ${one.json?.listed})`);
    const two = await lines(second.chaId);
    ok('a chat that was just saved shows what was saved', two.json?.chats?.[0]?.state === 'last' && two.json.chats[0].lastMessage.role === 'char' && two.json.chats[0].lastMessage.data === `대답 ${saves}`, JSON.stringify(two.json?.chats?.[0]));
    const empty = await lines(emptyBot.chaId);
    ok('a chat without messages is told as empty', empty.json?.ready === true && empty.json.known === true && empty.json.chats.length === 1 && empty.json.chats[0].id === emptyBot.chats[0].id && empty.json.chats[0].state === 'empty', JSON.stringify(empty.json));
    const nobody = await lines(crypto.randomUUID());
    ok('a work the server does not have is told as unknown', nobody.status === 200 && nobody.json?.ready === true && nobody.json.known === false && nobody.json.chats.length === 0, JSON.stringify(nobody.json));
    if (putAside) {
        ok('all of these questions left the stored copy aside: the server did not read the whole of its data to answer them', copyKept() === false, `copy kept: ${copyKept()}`);
        // For the record (not a check of 방주): what RisuBard's own preview does for the chat that is only a name.
        const started = Date.now();
        const slow = await appPreview(first, 2, shell.id);
        const took = Date.now() - started;
        await sleep(500);
        console.log(`NOTE  RisuBard's own preview for the chat that is only a name answered ${slow.status} ${JSON.stringify(slow.json).slice(0, 90)} in ${took}ms; the stored copy is ${copyKept() ? 'made again (the whole data was read — the slow road that 방주\'s way does not take)' : 'still aside'}`);
    }
    // A file touched from outside makes RisuBard's own check say "changed" (that check walks every file). This way does not
    // run that check, so it goes on answering — from the same files, the same lines.
    const touched = (() => { const folder = path.join(root, 'characters'); for (const name of fs.readdirSync(folder)) { const file = path.join(folder, name, 'metadata.json'); if (fs.existsSync(file)) { const later = new Date(Date.now() + 5000); fs.utimesSync(file, later, later); return true; } } return false; })();
    const afterTouch = await lines(first.chaId);
    ok('with a file touched from outside this way still answers, and the same as before (it does not walk the files to look for changes)', touched && afterTouch.json?.ready === true
        && JSON.stringify((afterTouch.json.chats || []).filter(chat => chat.id !== shell.id)) === JSON.stringify(real), JSON.stringify(afterTouch.json).slice(0, 200));
    ok('nothing was changed by asking: the bots and their chats are as they were', await (async () => { const now = (await api.readDb()).db.characters; return now.length === total + 1 && now.find(c => c.chaId === first.chaId).chats.length === 3; })());
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
