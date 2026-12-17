'use strict';
// 대화를 저장한 직후에 봇을 보관해도 실패로 나오지 않는지 (2026-12-18에 사용자의 복사본에서 난 오류).
//
// RisuBard는 대화를 저장하면 서버 보관 사본(database.bin)을 지워 두었다가, 누가 그 사본을 찾을 때 봇 폴더들에서
// 다시 만든다(크기를 묻는 것도 "찾는 것"이다). 방주가 봇 폴더를 옮긴 직후에는 서버의 목록에 아직 그 봇이 있는데
// 폴더는 없어서, 그때 사본을 다시 만들면 "ENOENT … metadata.json"으로 실패한다. 방주의 옮기기와 목록 요청이
// 화면에 보여 줄 크기를 묻느라 그 실패를 만나, 폴더는 이미 옮겨졌는데 화면에는 "실패"가 나왔다.
//  - 사본이 없는 상태(대화를 저장한 뒤)를 실제로 만든 다음 보관한다.
//  - 옮기기가 "완료"로 답하고, 바로 이어 목록을 받아도 실패하지 않는다. 크기는 정리 전에는 비워 둔다.
//  - 서버가 정리한 뒤에는 크기가 다시 나오고, 불러오기도 된다. 봇 수가 맞다.
// (정리를 뒤에서 하는 보통의 설정으로 돌린다: BANGJU_ARCHIVE_SETTLE=now 없이.)
//   node t34.cjs <base> <root>
const fs = require('node:fs');
const path = require('node:path');
const { client } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// Is the stored copy there? (the server's own list of what it keeps)
const copyKept = () => { try { return Boolean(JSON.parse(fs.readFileSync(path.join(root, 'kv/manifest.json'), 'utf8')).entries['database/database.bin']); } catch { return null; } };

(async () => {
    let api = await client(base).login();
    const read = await api.readDb();
    const total = read.db.characters.length;
    const [moving, talking] = read.db.characters;
    const post = async (url, body, extra = {}) => {
        const response = await fetch(base + url, { method: 'POST', headers: api.signed({ 'content-type': 'application/json', ...extra }), body: JSON.stringify(body) });
        const text = await response.text();
        let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
        return { status: response.status, json, text };
    };
    const saveChat = async (bot, said) => {
        const chat = bot.chats[0];
        return (await post(`/api/chat-content/${bot.chaId}/0`, { id: chat.id, name: chat.name, message: [{ role: 'user', data: said }], note: '', localLore: [] }, { 'x-chat-id': chat.id })).status;
    };

    // --- bring the server to the state the app is in after a chat: the stored copy put aside
    ok('the stored copy is there at first', copyKept() === true);
    let saves = 0;
    for (let turn = 1; turn <= 8 && copyKept() !== false; turn++) {
        if (await saveChat(talking, `talk ${turn}`) === 200) saves += 1;
        // the server writes a moment after the save, and first has to have checked its own files once
        for (let wait = 0; wait < (turn === 1 ? 16 : 10) && copyKept() !== false; wait++) await sleep(1000);
    }
    const putAside = copyKept() === false;
    ok('after chats were saved the server has put its stored copy aside (the state this test is about)', putAside, `saves ${saves}, copy kept: ${copyKept()}`);
    if (!putAside) return;

    // --- the move
    const moved = await post('/api/bangju/archive/move', { ids: [moving.chaId], direction: 'archive', runId: 't34-archive' });
    ok('archiving right after a chat was saved answers "done", not an error', moved.status === 200 && moved.json?.status === 'done' && moved.json.moved.length === 1 && moved.json.failed.length === 0,
        `status ${moved.status} ${moved.json?.status} ${moved.json?.error || ''}`);
    ok('the size of the stored copy is left empty until the server has tidied up (asking for it then is what failed)', moved.json?.databaseBytes === null && moved.json?.settle === 'pending', `${moved.json?.databaseBytes} / ${moved.json?.settle}`);
    const list = await api.get('/api/bangju/archive');
    ok('the list can be read right away, and shows the bot in the archive', list.status === 200 && list.json.archived.some(item => item.id === moving.chaId) && list.json.totals.storedCopyBytes === null,
        `status ${list.status} stored ${list.json?.totals?.storedCopyBytes}`);
    ok('the bot\'s folder is in the archive and no longer among the bots in use', fs.existsSync(path.join(root, 'risubard/bangju-archive/characters')) && fs.readdirSync(path.join(root, 'risubard/bangju-archive/characters')).length === 1
        && fs.readdirSync(path.join(root, 'characters')).length === total - 1);

    // --- once the server has tidied up
    let tidy = null;
    for (let wait = 0; wait < 30; wait++) {
        tidy = await api.get('/api/bangju/archive');
        if (typeof tidy.json?.totals?.storedCopyBytes === 'number') break;
        await sleep(1000);
    }
    ok('after the server has tidied up, the size is shown again and the list has one bot fewer', tidy.status === 200 && tidy.json.totals.storedCopyBytes > 0 && tidy.json.totals.active === total - 1 && tidy.json.totals.archived === 1,
        `stored ${tidy.json?.totals?.storedCopyBytes} active ${tidy.json?.totals?.active}`);
    api = await client(base).login();
    const afterArchive = await api.readDb();
    ok('the app then reads a list without the archived bot', afterArchive.db.characters.length === total - 1 && !afterArchive.db.characters.some(bot => bot.chaId === moving.chaId), `${afterArchive.db.characters.length}`);

    // --- and back
    const back = await post('/api/bangju/archive/move', { ids: [moving.chaId], direction: 'restore', runId: 't34-restore' });
    ok('bringing it back answers "done"', back.status === 200 && back.json?.status === 'done' && back.json.moved.length === 1, `status ${back.status} ${back.json?.status} ${back.json?.error || ''}`);
    const listBack = await api.get('/api/bangju/archive');
    ok('and the list can be read right away again', listBack.status === 200 && listBack.json.archived.length === 0, `status ${listBack.status}`);
    for (let wait = 0; wait < 30; wait++) {
        const settled = await api.get('/api/bangju/archive');
        if (typeof settled.json?.totals?.storedCopyBytes === 'number') break;
        await sleep(1000);
    }
    api = await client(base).login();
    const afterRestore = await api.readDb();
    ok('in the end every bot is back, with its chats', afterRestore.db.characters.length === total && afterRestore.db.characters.find(bot => bot.chaId === moving.chaId)?.chats.length === moving.chats.length, `${afterRestore.db.characters.length}`);
})().catch(error => { console.log('FAIL  the test itself broke  — ' + (error && error.stack || error)); process.exitCode = 1; });
