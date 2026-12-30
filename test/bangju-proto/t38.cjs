'use strict';
// 상태창 찾기의 서버 쪽(GET·POST /api/bangju/status-find): 쓰는 봇과 보관된 봇에서 상태창을 그릴 만한 것을 모아 준다.
//  - 로그인 없이는 답하지 않는다. 한 번에 정해진 수까지만 받고, 목록에 없는 아이디나 이상한 아이디로는 아무것도 읽지 않는다.
//  - 꾸미는 정규식·배경·첫 메시지·그리는 코드·마지막 대화의 마지막 답 셋(새것부터)만 준다. 설명과 로어북의 글은 내보내지 않는다.
//  - (g55) 답을 읽은 대화가 어느 것인지와 그 대화에만 묶은 모듈도 준다. 닫히지 않은 꾸밈이 되풀이되는 이상한 카드에서도 오래 걸리지 않는다.
//  - 보관된 봇도 꺼내지 않고 읽는다. 휴지통의 봇은 목록에 없다. 읽기만 한다: 저장 파일이 바뀌지 않는다.
//   node t38.cjs <base> <root>
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { client, serverHash } = require('./h.cjs');
const { readBots, materialOf, answersIn, LIMIT } = require('../../server/node/bangju/status-read.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SECRET = '비밀-설명';

(async () => {
    // --- the reading itself, on a folder made here
    const own = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-status-'));
    const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(own, file)), { recursive: true }); fs.writeFileSync(path.join(own, file), text); };
    const line = (role, data, more = {}) => JSON.stringify({ role, data, ...more });
    put('A/metadata.json', JSON.stringify({ chaId: 'A', name: 'A', desc: `${SECRET} 답 끝에 상태창을 적는다.`, globalLore: [{ content: SECRET }], firstMessage: '안녕', customscript: [{ comment: 'x', in: 'a', out: `<style>${'x'.repeat(50000)}</style><div style="color:red">장소: $1<img src="data:image/png;base64,${'A'.repeat(50000)}"></div>`, type: 'editdisplay' }, { in: 'b', out: 'other', type: 'editprocess' }] }));
    put('A/chats/old/messages.jsonl', line('char', '옛날 대화'));
    fs.utimesSync(path.join(own, 'A/chats/old/messages.jsonl'), new Date(1000), new Date(1000));
    put('A/chats/new/metadata.json', JSON.stringify({ id: 'chat-new', name: '새 대화', modules: ['m1', 3] }));
    put('A/chats/new/messages.jsonl', [line('char', '1'), line('user', 'ㅎ'), line('char', '2'), 'broken {', line('char', '3'), line('char', '숨김', { disabled: true }), line('char', '메모', { isComment: true }), line('char', '4'), line('user', 'ㅎ'), ''].join('\n'));
    put('B/metadata.json', '{ broken');
    put('C/metadata.json', JSON.stringify({ chaId: 'C', type: 'group' }));
    put('D/metadata.json', JSON.stringify({ chaId: 'D' }));
    put('D/chats/cold/messages.jsonl', line('char', '\uEF01COLDSTORAGE\uEF01abc'));
    // the newest chat has only what the user said
    put('E/metadata.json', JSON.stringify({ chaId: 'E' }));
    put('E/chats/told/metadata.json', JSON.stringify({ id: 'chat-told' }));
    put('E/chats/told/messages.jsonl', [line('user', 'ㅎ'), line('char', '답')].join('\n'));
    fs.utimesSync(path.join(own, 'E/chats/told/messages.jsonl'), new Date(1000), new Date(1000));
    put('E/chats/mine/metadata.json', JSON.stringify({ id: 'chat-mine', modules: ['m2'] }));
    put('E/chats/mine/messages.jsonl', line('user', '안녕'));
    const made = await readBots(['A', 'B', 'C', 'D', 'E', 'gone'], id => (id === 'gone' ? '' : path.join(own, id)));
    const A = made.bots.find(bot => bot.id === 'A');
    ok('the last three answers of the last chat, newest first; comments, hidden and broken lines are passed over', JSON.stringify(A.answers) === JSON.stringify(['4', '3', '2']), JSON.stringify(A.answers));
    ok('with the chat they are from, and the modules tied to that chat alone', A.chat === 'chat-new' && JSON.stringify(A.chatModules) === '["m1"]' && made.bots.find(bot => bot.id === 'D').chat === '' && made.bots.find(bot => bot.id === 'C').chat === '', `${A.chat} ${JSON.stringify(A.chatModules)}`);
    const E = made.bots.find(bot => bot.id === 'E');
    ok('a newer chat in which nobody has answered yet is passed over, and it is not the one that is named (g55-9)', E.chat === 'chat-told' && JSON.stringify(E.answers) === '["답"]' && E.chatModules.length === 0, JSON.stringify(E));
    ok('a script without its styles and pictures; only the scripts that dress an answer', A.scripts.length === 1 && A.scripts[0].out === '<div>장소: $1<img src=""></div>', JSON.stringify(A.scripts));
    ok('the description and the lore are not told, only that they ask for one', A.told === true && !JSON.stringify(made).includes(SECRET));
    ok('one that cannot be read is named, a group is only named as one, and nothing stops', JSON.stringify(made.unread.sort()) === JSON.stringify(['B', 'gone']) && made.bots.find(bot => bot.id === 'C').group === true && made.bots.find(bot => bot.id === 'D').answers.length === 0, JSON.stringify(made.unread));
    ok('the end of a long file: its first, cut line is left out', JSON.stringify(answersIn(`ut line"}\n${line('char', '끝')}`, false)) === '["끝"]' && answersIn('', true).length === 0);
    const slow = ['<style ', '<script>', '<style></styl'].map(mark => { const start = performance.now(); materialOf({ backgroundHTML: mark.repeat(Math.ceil(1000000 / mark.length)) }); return Math.round(performance.now() - start); });
    ok('a card of 1MB with styles or scripts that never close takes no time to speak of (it was 9 seconds)', slow.every(ms => ms < 700), `${slow.join()}ms`);
    ok('and what closes is taken out as before', materialOf({ backgroundHTML: 'a<STYLE x>1</style >b<script>2</script\n>c<style>d' }).back === 'abc<style>d');
    ok('odd cards are no trouble', [null, {}, { customscript: 'x', triggerscript: [null, { effect: [null, 3] }], globalLore: [null], alternateGreetings: 'x' }].every(card => materialOf(card).scripts.length === 0));
    fs.rmSync(own, { recursive: true, force: true });

    // --- the routes, on the running server
    const ask = (headers, body) => fetch(`${base}/api/bangju/status-find`, body === undefined ? { headers } : { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const strangers = [await ask({}), await ask({}, { place: 'active', ids: ['x'] })];
    ok('without signing in nothing is told', strangers.every(answer => answer.status >= 400) && !(await strangers[0].text()).includes('active'), strangers.map(answer => answer.status).join());
    const api = await client(base).login();
    const read = await api.readDb();
    const [one, two, three] = read.db.characters;
    const patched = await api.patchDb([{ op: 'add', path: '/characters/0/customscript', value: [{ comment: '상태', in: '\\[상태\\|(.+?)\\]', out: '<div>장소: $1</div>', type: 'editdisplay' }] }, { op: 'add', path: '/characters/1/backgroundHTML', value: '<div>시간: 밤</div>' }], serverHash(read.db));
    await sleep(1500);
    const moved = await api.post('/api/bangju/archive/move', { ids: [two.chaId, three.chaId], direction: 'archive' });
    await sleep(3000);
    const api2 = await client(base).login();
    const thrown = await api2.post('/api/bangju/archive/trash', { ids: [three.chaId] });
    const list = await (await ask(api2.headers())).json();
    ok('the bots in use and in the archive are listed; one in the trash is in neither', patched.status === 200 && list.active.some(bot => bot.id === one.chaId) && list.archived.length === 1 && list.archived[0].id === two.chaId && ![...list.active, ...list.archived].some(bot => bot.id === three.chaId), `${JSON.stringify(list.archived)} ${thrown.status} ${moved.status}`);
    // every stored file, but for the server's own logs
    const print = () => { const sums = []; const walk = folder => { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const at = path.join(folder, entry.name); if (entry.isDirectory()) { if (!['logs', '.risubard-server.lock'].includes(entry.name)) walk(at); } else sums.push(`${path.relative(root, at)}:${crypto.createHash('sha1').update(fs.readFileSync(at)).digest('hex')}`); } }; walk(root); return sums.sort().join('\n'); };
    const before = print();
    const active = await (await ask(api2.headers(), { place: 'active', ids: list.active.map(bot => bot.id) })).json();
    const archived = await (await ask(api2.headers(), { place: 'archived', ids: [two.chaId] })).json();
    ok('a bot in use, with its last answers', active.unread.length === 0 && active.bots.length === list.active.length && active.bots.find(bot => bot.id === one.chaId)?.scripts[0]?.out === '<div>장소: $1</div>' && active.bots.some(bot => bot.answers.length === 3) && active.bots.filter(bot => bot.answers.length).every(bot => read.db.characters.find(item => item.chaId === bot.id)?.chats.some(chat => chat.id === bot.chat)), `${active.bots.length} ${active.unread.join()}`);
    ok('a bot in the archive is read where it lies', archived.bots[0]?.back === '<div>시간: 밤</div>' && archived.bots[0].chaId === two.chaId, JSON.stringify(archived).slice(0, 200));
    const after = await (await ask(api2.headers())).json();
    ok('nothing is moved and no stored file changes', JSON.stringify(after) === JSON.stringify(list) && print() === before);
    const astray = await (await ask(api2.headers(), { place: 'active', ids: ['../../etc', two.chaId, 'nobody'] })).json();
    const astray2 = await (await ask(api2.headers(), { place: 'archived', ids: ['..', one.chaId] })).json();
    ok('an id that is not in that list is not read', astray.bots.length === 0 && astray.unread.length === 3 && astray2.bots.length === 0 && astray2.unread.length === 2, JSON.stringify([astray, astray2]));
    const bad = await Promise.all([{ place: 'active', ids: Array.from({ length: LIMIT + 1 }, (_, at) => String(at)) }, { place: 'other', ids: ['x'] }, { place: 'active', ids: [] }, { place: 'active', ids: [3] }, {}].map(async body => (await ask(api2.headers(), body)).status));
    ok('too many at once, or something else than ids, is refused', bad.every(status => status === 400), bad.join());
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
