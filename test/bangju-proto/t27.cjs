'use strict';
// 번역 이름(서버). 봇의 이름은 그대로 두고 따로 적는 이름:
//   - 적기, 지우기, 한 걸음 되돌리기, 다듬기(한 줄, 120자), 거절(모양이 틀린 것, 로그인 없음)
//   - 봇 파일(쓰는 봇, 보관된 봇)과 설정은 한 글자도 바뀌지 않는지: 번역 이름은 제 파일(risubard/bangju-archive/names.json, 예전 자리에 한 벌 더)에만 적힌다
//   - 구글 번역: 이름만 보내는지, 한국어로 받는지, 일부·전부 실패했을 때
// 사용: BANGJU_ARCHIVE_SETTLE=now BANGJU_GOOGLE_TRANSLATE_URL=http://127.0.0.1:<stub> 로 띄운 서버에  node t27.cjs <base> <root> <stub port>   (seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const { client } = require('./h.cjs');
const { startGoogleStub } = require('./google-stub.cjs');
const [base, root, stubPort] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
function snapshot(folder) {
    const seen = {};
    const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else seen[path.relative(folder, full)] = crypto.createHash('sha1').update(fs.readFileSync(full)).digest('hex'); } };
    if (fs.existsSync(folder)) walk(folder);
    return seen;
}
(async () => {
    const stub = await startGoogleStub(Number(stubPort));
    let tab = await client(base).login();
    let list = (await tab.get('/api/bangju/archive')).json;
    await tab.post('/api/bangju/archive/move', { ids: list.active.slice(0, 3).map(c => c.id), direction: 'archive' });
    tab = await client(base).login();
    list = (await tab.get('/api/bangju/archive')).json;
    const used = list.active[0].id; const kept = list.archived[0].id; const other = list.archived[1].id;
    const file = path.join(root, 'risubard/bangju-archive/names.json');
    const stored = () => ({ archive: Object.fromEntries(Object.entries(snapshot(path.join(root, 'risubard/bangju-archive'))).filter(([name]) => name !== 'names.json')), characters: snapshot(path.join(root, 'characters')), settings: snapshot(path.join(root, 'settings')), assets: snapshot(path.join(root, 'assets')) });
    const before = stored();

    const empty = (await tab.get('/api/bangju/names')).json;
    ok('at first there are no translated names', JSON.stringify(empty.names) === '{}' && empty.undo === null && !fs.existsSync(file), JSON.stringify(empty));
    const wrote = await tab.post('/api/bangju/names', { set: { [used]: '  쓰는   봇 \n 이름 ', [kept]: '보관된 봇 이름' } });
    const after = (await tab.get('/api/bangju/names')).json;
    ok('names are written for a bot in use and a kept bot alike, tidied to one line', wrote.status === 200 && wrote.json.changed === 2 && wrote.json.now[used] === '쓰는 봇 이름'
        && after.names[used] === '쓰는 봇 이름' && after.names[kept] === '보관된 봇 이름' && after.undo?.count === 2, `${wrote.status} ${JSON.stringify(after)}`);
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    ok('they are kept in a file of their own that the app\'s backup carries, with a second copy where earlier versions look', JSON.parse(fs.readFileSync(path.join(root, 'bangju/names.json'), 'utf8')).names[kept] === '보관된 봇 이름' && onDisk.version === 1 && onDisk.names[kept] === '보관된 봇 이름' && Object.keys(onDisk.names).length === 2, JSON.stringify(onDisk).slice(0, 200));
    ok('not a letter of the bots changed: the kept bots, the bots in use, the settings and the pictures are as they were', JSON.stringify(stored()) === JSON.stringify(before));

    const same = await tab.post('/api/bangju/names', { set: { [kept]: '보관된 봇 이름' } });
    ok('writing the same name again changes nothing (and leaves the step back as it was)', same.json.changed === 0 && same.json.unchanged === 1 && same.json.undo?.count === 2, JSON.stringify(same.json));
    const more = await tab.post('/api/bangju/names', { set: { [kept]: '', [other]: '가'.repeat(200) } });
    const afterMore = (await tab.get('/api/bangju/names')).json;
    ok('an empty name takes the name away; a long one is cut to 120 letters', more.json.changed === 2 && !(kept in afterMore.names) && afterMore.names[other] === '가'.repeat(120) && afterMore.names[used] === '쓰는 봇 이름', JSON.stringify(more.json).slice(0, 200));
    const back = await tab.post('/api/bangju/names/undo', {});
    const afterBack = (await tab.get('/api/bangju/names')).json;
    ok('one step back restores what the last change wrote over', back.json.restored === 2 && afterBack.names[kept] === '보관된 봇 이름' && !(other in afterBack.names) && afterBack.undo === null, JSON.stringify(afterBack));
    const again = await tab.post('/api/bangju/names/undo', {});
    ok('there is only one step back', again.status === 200 && again.json.restored === 0);

    const bad = [
        await tab.post('/api/bangju/names', {}), await tab.post('/api/bangju/names', { set: {} }), await tab.post('/api/bangju/names', { set: [['a', 'b']] }),
        await tab.post('/api/bangju/names', { set: { [kept]: 3 } }), await tab.post('/api/bangju/names', { set: { '': 'x' } }),
    ];
    const noLogin = [
        await fetch(`${base}/api/bangju/names`), await fetch(`${base}/api/bangju/names`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ set: { [kept]: 'x' } }) }),
        await fetch(`${base}/api/bangju/names/undo`, { method: 'POST' }), await fetch(`${base}/api/bangju/names/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ names: ['x'] }) }),
    ];
    ok('a request that is no set of names is refused, and so is one without a login', bad.every(answer => answer.status === 400) && noLogin.every(answer => answer.status >= 400 && answer.status < 500)
        && (await tab.get('/api/bangju/names')).json.names[kept] === '보관된 봇 이름', `${bad.map(answer => answer.status).join()} / ${noLogin.map(answer => answer.status).join()}`);

    // --- Google: only the names go out, Korean comes back, nothing is written
    const namesBefore = JSON.stringify((await tab.get('/api/bangju/names')).json.names);
    const google = await tab.post('/api/bangju/names/google', { names: ['Alice Liddell', 'ラム'] });
    ok('Google is asked for each name, into Korean, and only the name is sent', google.status === 200 && JSON.stringify(google.json.names) === '["번역:Alice Liddell","번역:ラム"]' && google.json.failed === 0
        && stub.seen.length === 2 && stub.seen.every(asked => asked.tl === 'ko' && asked.path === '/translate_a/single') && stub.seen.map(asked => asked.q).sort().join('|') === 'Alice Liddell|ラム',
        `${google.status} ${JSON.stringify(google.json)} / ${JSON.stringify(stub.seen)}`);
    ok('translating writes nothing by itself', JSON.stringify((await tab.get('/api/bangju/names')).json.names) === namesBefore);
    const partly = await tab.post('/api/bangju/names/google', { names: ['Bob', '실패할 이름', 'Carol'] });
    ok('a name that cannot be translated comes back empty, the others are translated', partly.status === 200 && JSON.stringify(partly.json.names) === '["번역:Bob","","번역:Carol"]' && partly.json.failed === 1, JSON.stringify(partly.json));
    const none = await tab.post('/api/bangju/names/google', { names: ['실패 하나', '실패 둘'] });
    ok('when nothing can be translated the page is told that Google could not be reached', none.status === 502 && none.json.error === 'BANGJU_GOOGLE_UNREACHABLE', `${none.status} ${JSON.stringify(none.json)}`);
    const badGoogle = [await tab.post('/api/bangju/names/google', {}), await tab.post('/api/bangju/names/google', { names: [] }), await tab.post('/api/bangju/names/google', { names: Array.from({ length: 101 }, (_, n) => `n${n}`) }), await tab.post('/api/bangju/names/google', { names: ['ok', ''] })];
    ok('no names, too many, or an empty one is refused', badGoogle.every(answer => answer.status === 400), badGoogle.map(answer => answer.status).join());
    ok('after all of it the bots are still untouched', JSON.stringify(stored()) === JSON.stringify(before));
    await stub.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
