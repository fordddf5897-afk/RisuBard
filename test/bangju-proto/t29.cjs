'use strict';
// 플러그인 보관함(서버 쪽: addon-archive.cjs와 /api/bangju/addons…).
//   - 로그인 없이는 아무것도 주지도 받지도 않는지
//   - 맡긴 기록이 글자 하나까지 그대로 돌아오는지(코드, 설정값, 켜짐 여부, 폴더 자리)
//   - 같은 이름을 또 맡기면 덮어쓰지 않고 거절하는지(replace를 주면 바꾸는지)
//   - 틀린 것(모르는 종류, 이름이 다른 기록, 코드가 없는 기록, 틀린 열쇠)을 거절하는지
//   - 이름이 무엇이든(/, .., 한글) 파일은 보관함 폴더 안에만 생기는지
//   - 읽을 수 없는 파일이 하나 있어도 나머지가 나오고, 그 파일은 그대로 두는지
//   - 빼면 사라지고, 없는 것을 빼거나 읽으면 없다고 답하는지
//   - 앱의 자료(database)는 이 일로 한 글자도 바뀌지 않는지
// 사용: node t29.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const { client } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const before = await api.readDb();
    const dbHash = db => crypto.createHash('sha256').update(JSON.stringify(db)).digest('hex');
    const folder = path.join(root, 'risubard/bangju-archive/addons/plugins');
    const files = () => { try { return fs.readdirSync(folder).sort(); } catch { return []; } };
    const plugin = (name, more = {}) => ({ name, displayName: '보이는 이름 ' + name, script: `//@name ${name}\n//@api 3.0\nconst 값 = "한글 ✓";\n`, arguments: { key: 'string', level: 'int' }, realArg: { key: '비밀 아닌 값', level: 3 }, version: '3.0', customLink: [], argMeta: {}, enabled: true, versionOfPlugin: '1.2.3', ...more });

    // --- 로그인 없이
    const bare = await fetch(`${base}/api/bangju/addons?kind=plugins`);
    const barePost = await fetch(`${base}/api/bangju/addons/keep`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'plugins', name: 'x', record: plugin('x') }) });
    ok('without signing in nothing is listed and nothing is taken', bare.status >= 400 && barePost.status >= 400 && files().length === 0, `${bare.status} ${barePost.status}`);

    // --- 맡기고 그대로 돌려받기
    const empty = await api.get('/api/bangju/addons?kind=plugins');
    ok('the archive starts empty', empty.status === 200 && empty.json.items.length === 0 && empty.json.broken.length === 0, empty.text);
    const record = plugin('모듈 매니저');
    const kept = await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: record.name, record, folder: { id: 'f-1', name: '도구들' } });
    ok('a plugin is taken: the answer names it, its version, API, state, folder and size', kept.status === 200 && /^[0-9a-f]{32}$/.test(kept.json.key) && kept.json.name === '모듈 매니저' && kept.json.versionOfPlugin === '1.2.3' && kept.json.api === '3.0' && kept.json.enabled === true && kept.json.folder === '도구들' && kept.json.bytes > 100 && kept.json.archivedAt > 0, kept.text);
    const back = await api.get(`/api/bangju/addons/record?kind=plugins&key=${kept.json.key}`);
    ok('what comes back is the record letter for letter (code, settings, state), with the folder it was in', back.status === 200 && JSON.stringify(back.json.record) === JSON.stringify(record) && back.json.folderId === 'f-1', back.text.slice(0, 200));
    ok('it is one file of its own in risubard/bangju-archive/addons/plugins (a folder the app\'s backup carries)', files().join() === `${kept.json.key}.json`, files().join());

    // --- 같은 이름
    const again = await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: record.name, record: plugin('모듈 매니저', { versionOfPlugin: '9.9.9' }) });
    const still = await api.get(`/api/bangju/addons/record?kind=plugins&key=${kept.json.key}`);
    ok('a second plugin of the same name is refused, and the kept one is untouched', again.status === 409 && again.json.error === 'BANGJU_ADDON_EXISTS' && still.json.record.versionOfPlugin === '1.2.3', again.text);
    const replaced = await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: record.name, record: plugin('모듈 매니저', { versionOfPlugin: '2.0.0' }), replace: true });
    const now = await api.get(`/api/bangju/addons/record?kind=plugins&key=${kept.json.key}`);
    ok('with "replace" it takes the place of the kept one', replaced.status === 200 && now.json.record.versionOfPlugin === '2.0.0' && files().length === 1);

    // --- 틀린 것
    const wrong = [
        await api.post('/api/bangju/addons/keep', { kind: 'modules', name: 'a', record: plugin('a') }),
        await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: 'a', record: plugin('b') }),
        await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: 'a', record: { name: 'a' } }),
        await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: '', record: plugin('') }),
        await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: 'a', record: [1] }),
        await api.get('/api/bangju/addons?kind=../..'),
        await api.get('/api/bangju/addons/record?kind=plugins&key=../../../etc/passwd'),
        await api.post('/api/bangju/addons/drop', { kind: 'plugins', key: 'zz' }),
    ];
    ok('what is not a plugin record, an unknown kind or a key that is no key is refused (and nothing is written)', wrong.every(answer => answer.status === 400) && files().length === 1, wrong.map(answer => answer.status).join());

    // --- 이름이 무엇이든 파일은 폴더 안에만
    const odd = [];
    for (const name of ['../../escape', 'a/b\\c', '이름 with space.json', 'x'.repeat(300)]) odd.push(await api.post('/api/bangju/addons/keep', { kind: 'plugins', name, record: plugin(name, { enabled: false }) }));
    const inside = files();
    ok('whatever a plugin is called, its file is one more inside the folder (named after a hash of the name)', odd.every(answer => answer.status === 200) && inside.length === 5 && inside.every(name => /^[0-9a-f]{32}\.json$/.test(name)) && !fs.existsSync(path.join(root, 'escape')) && !fs.existsSync(path.join(root, 'bangju', 'escape')), inside.length + ' files');
    const tooLong = await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: 'x'.repeat(301), record: plugin('x'.repeat(301)) });
    ok('a name beyond the limit is refused', tooLong.status === 400 && files().length === 5);

    // --- 목록, 읽을 수 없는 파일
    fs.writeFileSync(path.join(folder, 'f'.repeat(32) + '.json'), '{ not json');
    fs.writeFileSync(path.join(folder, 'note.txt'), 'not ours');
    const list = await api.get('/api/bangju/addons?kind=plugins');
    ok('the list names every kept plugin (newest first); a file that cannot be read is told apart and left alone, other files are not ours', list.status === 200 && list.json.items.length === 5 && list.json.broken.join() === 'f'.repeat(32) && list.json.items.every(item => !('record' in item)) && list.json.items.some(item => item.name === '모듈 매니저' && item.displayName === '보이는 이름 모듈 매니저')
        && fs.existsSync(path.join(folder, 'f'.repeat(32) + '.json')) && fs.existsSync(path.join(folder, 'note.txt')), JSON.stringify(list.json).slice(0, 200));
    const brokenRead = await api.get(`/api/bangju/addons/record?kind=plugins&key=${'f'.repeat(32)}`);
    ok('reading the broken one says so (it is not served as a plugin)', brokenRead.status === 500 && brokenRead.json.error === 'BANGJU_ADDON_BROKEN', brokenRead.text);

    // --- 빼기
    const dropped = await api.post('/api/bangju/addons/drop', { kind: 'plugins', key: kept.json.key });
    const gone = await api.get(`/api/bangju/addons/record?kind=plugins&key=${kept.json.key}`);
    const twice = await api.post('/api/bangju/addons/drop', { kind: 'plugins', key: kept.json.key });
    ok('a kept plugin is taken out; after that it is not there to read or to take out again', dropped.status === 200 && dropped.json.dropped === true && gone.status === 404 && twice.status === 404 && !files().includes(`${kept.json.key}.json`), `${dropped.status} ${gone.status} ${twice.status}`);

    // --- 앱의 자료는 그대로
    const after = await api.readDb();
    ok('none of this changed the app\'s own data', dbHash(after.db) === dbHash(before.db));
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
