'use strict';
// 앱이 시작할 때의 자동 정리(g52, nodeOnlyAutoCleanAssets, 기본은 꺼짐), 실제 앱과 실제 브라우저. 이 정리는 브라우저가 앱의 자료만 보고
// "안 쓰는 그림"을 골라 하나씩 지워 달라고 하므로, 보관된 봇의 그림도 지워 달라고 한다. 서버가 그것을 남기는지, 그러면서도 정리가
// 도중에 멈추지 않고 정말 안 쓰는 그림은 다 지워지는지, 그 뒤 불러온 봇이 온전한지 본다.
// 사용: node page-autoclean.cjs <base> <root>   (seed2.cjs로 봇 12개, dist를 먼저 지어 둔다)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const { db } = await api.readDb();
    const png = Buffer.from('89504e470d0a1a0a' + '00'.repeat(64), 'hex');
    // nobody uses these; by name they come before, between and after the pictures of the archived bots
    const unused = ['aaa-unused.png', 'bot3-unused.png', 'zzz-unused.png'];
    for (const name of unused) await api.writeKey(`assets/${name}`, Buffer.concat([png, Buffer.from(name)]));
    const on = await api.patchDb([{ op: 'add', path: '/nodeOnlyAutoCleanAssets', value: true }], serverHash(db));
    await api.post('/api/db/flush');
    const active = (await api.get('/api/bangju/archive')).json.active;
    const ids = ['Bot 0003', 'Bot 0012', 'Bot 0009'].map(name => active.find(bot => bot.name === name).id);
    const moved = await api.post('/api/bangju/archive/move', { ids, direction: 'archive', settle: 'now' });
    const trashed = await api.post('/api/bangju/archive/trash', { ids: [ids[2]] });
    const kept = ['bot3.png', 'extra-bot3.png', 'bot12.png', 'extra-bot12.png', 'chatonly-12.png'];
    const inTrash = ['bot9.png', 'extra-bot9.png'];
    const inUse = ['bot6.png', 'extra-bot6.png'];
    const codes = async names => { const list = []; for (const name of names) list.push((await api.asset(`assets/${name}`)).status); return list.join(); };
    const all = (list, code) => list.split(',').every(item => item === String(code));
    ok('setup: the cleanup at start is on; two bots in the archive, one in its trash', on.status === 200 && moved.json?.moved?.length === 3 && trashed.json?.count === 1 && all(await codes([...kept, ...inTrash, ...inUse, ...unused]), 200));

    const asked = [];
    const app = await appPage(base, { onRequest: (request, url) => { if (/\/api\/remove$/.test(url)) asked.push(Buffer.from(request.headers()['file-path'] || '', 'hex').toString('utf8').replace('assets/', '')); return false; } });
    ok('the app opens', await app.open());
    await until(async () => all(await codes(unused), 404), 40000);
    await sleep(2500);
    ok('the app asks to delete the pictures of the archived bots as well (it does not know them)', [...kept, ...inTrash].every(name => asked.includes(name)), `${asked.length} asked`);
    ok('the server keeps them: archived, in the trash, in use', all(await codes([...kept, ...inTrash, ...inUse]), 200), await codes([...kept, ...inTrash, ...inUse]));
    ok('the cleanup is not stopped by that: every picture nobody uses is gone', all(await codes(unused), 404), await codes(unused));
    ok('nothing broke in the app', app.errors.length === 0 && Boolean(await app.page.$('[data-easy-home]')), app.errors.join(' | '));
    await app.browser.close();

    await api.post('/api/bangju/archive/trash/restore', { ids: [ids[2]] });
    const back = await api.post('/api/bangju/archive/move', { ids, direction: 'restore', settle: 'now' });
    const names = (await (await client(base).login()).readDb()).db.characters.map(bot => bot.name);
    ok('the bots come back with their pictures, none of which had to be given back', back.json?.moved?.length === 3 && back.json.assets.returned === 0 && names.length === 12 && all(await codes([...kept, ...inTrash]), 200), JSON.stringify(back.json?.assets));
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
