'use strict';
// 모듈 보관함과 플러그인의 "이전 버전" 자리(서버 쪽: addon-archive.cjs와 /api/bangju/addons…), 그림 크기 묻기.
//   - 모듈은 고유 번호(id)로 가리는지: 이름이 같은 모듈 둘이 따로 보관되고, 같은 번호를 또 맡기면 거절하는지
//   - 맡긴 모듈 기록이 글자 하나까지 그대로 돌아오는지, 목록이 로어북·정규식·트리거·그림 수를 알려 주는지
//   - 번호가 없는 기록, 이름이 다른 기록을 거절하는지. 이름이 빈 모듈은 받는지
//   - 플러그인의 이전 버전: 한 플러그인에 한 자리이고 다시 맡기면 덮는지. 보관함의 같은 이름 플러그인과 따로인지
//   - 그림 크기: 있는 파일의 크기만 알려 주고, 이름 같지 않은 것과 없는 파일은 빼는지. 로그인 없이는 안 되는지
//   - 껍데기가 하는 일: 서버의 "안 쓰는 파일 정리"를 돌려도 껍데기에 이름표가 남은 그림은 남고,
//     통째로 뺀 모듈의 그림은 지워지는지(그래서 껍데기를 남긴다). 껍데기의 표시에 적어 둔 그림(글 속에만 있던 것)도 남는지
//   - 앱의 자료(database)는 보관함의 일로는 한 글자도 바뀌지 않는지
// 사용: node t30.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const { client, serverHash } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const before = await api.readDb();
    const dbHash = db => crypto.createHash('sha256').update(JSON.stringify(db)).digest('hex');
    const folderOf = kind => path.join(root, 'risubard/bangju-archive/addons', kind);
    const files = kind => { try { return fs.readdirSync(folderOf(kind)).sort(); } catch { return []; } };
    const lore = (key, content) => ({ key, comment: key, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false });
    const module = (id, name, more = {}) => ({ name, description: `${name}의 설명 "따옴표" ✓`, lorebook: [lore('숲', '깊은 숲'), lore('탑', '높은 탑')], regex: [{ comment: 'r', in: 'a', out: 'b', type: 'editdisplay' }], trigger: [], id, namespace: `ns-${id}`, assets: [['숲 그림', 'assets/forest.png', 'png']], lowLevelAccess: true, ...more });

    // --- 모듈: 맡기고 그대로 돌려받기
    const bare = await fetch(`${base}/api/bangju/addons?kind=modules`);
    ok('without signing in the kept modules are not listed', bare.status >= 400, String(bare.status));
    const empty = await api.get('/api/bangju/addons?kind=modules');
    ok('the module archive starts empty', empty.status === 200 && empty.json.items.length === 0, empty.text);
    const one = module('m-1', '세계관');
    const kept = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: one.name, record: one });
    ok('a module is taken: the answer names it by id and counts its lore, scripts and pictures', kept.status === 200 && /^[0-9a-f]{32}$/.test(kept.json.key) && kept.json.id === 'm-1' && kept.json.name === '세계관'
        && kept.json.lore === 2 && kept.json.regex === 1 && kept.json.trigger === 0 && kept.json.assets === 1 && kept.json.bytes > 100 && kept.json.archivedAt > 0, kept.text);
    const back = await api.get(`/api/bangju/addons/record?kind=modules&key=${kept.json.key}`);
    ok('what comes back is the module record letter for letter', back.status === 200 && JSON.stringify(back.json.record) === JSON.stringify(one), back.text);
    ok('it is one file of its own in risubard/bangju-archive/addons/modules (a folder that the backup of the app carries), named after the id (not the name)', files('modules').join() === `${kept.json.key}.json`
        && kept.json.key === crypto.createHash('sha256').update('m-1', 'utf8').digest('hex').slice(0, 32), files('modules').join());

    // --- 이름이 같은 다른 모듈, 같은 번호를 또
    const twin = module('m-2', '세계관', { lorebook: [] });
    const keptTwin = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: twin.name, record: twin });
    ok('another module of the same name is kept apart (modules are told apart by id)', keptTwin.status === 200 && keptTwin.json.key !== kept.json.key && files('modules').length === 2, keptTwin.text);
    const again = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: one.name, record: { ...one, description: '바뀐 설명' } });
    const stillFirst = await api.get(`/api/bangju/addons/record?kind=modules&key=${kept.json.key}`);
    ok('the same id is not written over: it is refused and the first record stays', again.status === 409 && again.json.error === 'BANGJU_ADDON_EXISTS' && JSON.stringify(stillFirst.json.record) === JSON.stringify(one), again.text);
    const nameless = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: '', record: module('m-3', '') });
    ok('a module without a name is taken (its id names it)', nameless.status === 200 && nameless.json.id === 'm-3' && nameless.json.name === '', nameless.text);

    // --- 틀린 것
    const noId = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: 'x', record: { name: 'x', description: '', lorebook: [] } });
    const emptyId = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: 'x', record: { name: 'x', id: '' } });
    const otherName = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: 'x', record: module('m-9', 'y') });
    const notObject = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: 'x', record: [1, 2] });
    const unknownKind = await api.post('/api/bangju/addons/keep', { kind: 'personas', name: 'x', record: { name: 'x', id: 'p' } });
    ok('a record without an id, with an empty id, under another name, that is no object, or of an unknown kind is refused, and nothing is written',
        [noId, emptyId, otherName, notObject, unknownKind].every(answer => answer.status === 400) && files('modules').length === 3 && !fs.existsSync(folderOf('personas')),
        [noId, emptyId, otherName, notObject, unknownKind].map(answer => answer.status).join());
    const list = await api.get('/api/bangju/addons?kind=modules');
    ok('the list names the three kept modules with their counts', list.status === 200 && list.json.items.length === 3
        && list.json.items.map(item => item.id).sort().join() === 'm-1,m-2,m-3' && list.json.items.find(item => item.id === 'm-2').lore === 0, list.text);

    // --- 빼기
    const dropped = await api.post('/api/bangju/addons/drop', { kind: 'modules', key: keptTwin.json.key });
    const gone = await api.get(`/api/bangju/addons/record?kind=modules&key=${keptTwin.json.key}`);
    ok('a kept module that is dropped is gone, and the others stay', dropped.status === 200 && gone.status === 404 && files('modules').length === 2, `${dropped.status} ${gone.status}`);

    // --- 플러그인의 이전 버전: 한 자리, 덮어쓰기, 보관함과 따로
    const plugin = (name, version, body) => ({ name, displayName: '보이는 ' + name, script: `//@name ${name}\n//@api 3.0\n//@version ${version}\n${body}\n`, arguments: {}, realArg: { level: 3 }, version: '3.0', customLink: [], argMeta: {}, enabled: true, versionOfPlugin: version });
    const first = plugin('도구', '1.0.0', 'const a = 1;');
    const second = plugin('도구', '1.1.0', 'const a = 2;');
    const keptFirst = await api.post('/api/bangju/addons/keep', { kind: 'plugin-previous', name: '도구', record: first, replace: true });
    const refused = await api.post('/api/bangju/addons/keep', { kind: 'plugin-previous', name: '도구', record: second });
    const keptSecond = await api.post('/api/bangju/addons/keep', { kind: 'plugin-previous', name: '도구', record: second, replace: true });
    const previous = await api.get('/api/bangju/addons?kind=plugin-previous');
    const previousRecord = await api.get(`/api/bangju/addons/record?kind=plugin-previous&key=${keptSecond.json.key}`);
    ok('the version before an update has one place per plugin: kept again it is written over (only when asked to), and it comes back letter for letter',
        keptFirst.status === 200 && refused.status === 409 && keptSecond.status === 200 && keptSecond.json.key === keptFirst.json.key && previous.json.items.length === 1
        && previous.json.items[0].versionOfPlugin === '1.1.0' && JSON.stringify(previousRecord.json.record) === JSON.stringify(second) && files('plugin-previous').length === 1,
        `${keptFirst.status} ${refused.status} ${keptSecond.status} ${previous.text}`);
    const archived = await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: '도구', record: first });
    const pluginsNow = await api.get('/api/bangju/addons?kind=plugins');
    ok('a plugin of the same name in the archive is another thing: both are kept, each in its own folder', archived.status === 200 && pluginsNow.json.items.length === 1
        && pluginsNow.json.items[0].versionOfPlugin === '1.0.0' && files('plugins').length === 1 && files('plugin-previous').length === 1, pluginsNow.text);
    const noScript = await api.post('/api/bangju/addons/keep', { kind: 'plugin-previous', name: 'x', record: { name: 'x' }, replace: true });
    ok('a previous version without its code is refused', noScript.status === 400, String(noScript.status));
    await api.post('/api/bangju/addons/drop', { kind: 'plugins', key: archived.json.key });

    // --- 플러그인이 저장해 둔 자료(plugin-stored): 플러그인 이름으로 가리고, 같은 이름의 플러그인과 같은 열쇠를 쓴다
    const storedRecord = { name: '도구', stored: { 'tool:save': '가'.repeat(5000), 'tool:opt': { b: 2, a: [1, 2, 3] }, 'tool:zero': 0, 'tool:none': null }, owners: { 'tool:save': { plugin: '도구', updatedAt: 11 }, 'tool:opt': { plugin: '도구', updatedAt: 12 } } };
    const storedKept = await api.post('/api/bangju/addons/keep', { kind: 'plugin-stored', name: '도구', record: storedRecord });
    const storedList = await api.get('/api/bangju/addons?kind=plugin-stored');
    const storedBack = await api.get(`/api/bangju/addons/record?kind=plugin-stored&key=${storedKept.json.key}`);
    ok('what a plugin stored is kept under the plugin\'s name with the same key as the plugin, and comes back value for value', storedKept.status === 200 && storedKept.json.key === archived.json.key && storedKept.json.count === 4
        && storedList.json.items.length === 1 && storedList.json.items[0].name === '도구' && storedList.json.items[0].count === 4 && storedList.json.items[0].bytes > 15000
        && JSON.stringify(storedBack.json.record) === JSON.stringify(storedRecord) && files('plugin-stored').length === 1, storedList.text);
    const storedTwice = await api.post('/api/bangju/addons/keep', { kind: 'plugin-stored', name: '도구', record: { name: '도구', stored: { other: 1 } } });
    const storedOver = await api.post('/api/bangju/addons/keep', { kind: 'plugin-stored', name: '도구', record: { name: '도구', stored: { other: 1 }, owners: {} }, replace: true });
    ok('stored data is not written over unless that is asked for', storedTwice.status === 409 && storedOver.status === 200 && storedOver.json.count === 1 && files('plugin-stored').length === 1, `${storedTwice.status} ${storedOver.status}`);
    const storedBad = [
        await api.post('/api/bangju/addons/keep', { kind: 'plugin-stored', name: 'x', record: { name: 'x' }, replace: true }),
        await api.post('/api/bangju/addons/keep', { kind: 'plugin-stored', name: 'x', record: { name: 'x', stored: ['a'] }, replace: true }),
        await api.post('/api/bangju/addons/keep', { kind: 'plugin-stored', name: 'x', record: { name: 'y', stored: {} }, replace: true }),
        await api.post('/api/bangju/addons/keep', { kind: 'plugin-stored', name: '', record: { name: '', stored: {} }, replace: true }),
    ];
    ok('stored data without its keys and values, under another name or under no name is refused', storedBad.every(answer => answer.status === 400) && files('plugin-stored').length === 1, storedBad.map(answer => answer.status).join());
    const storedGone = await api.post('/api/bangju/addons/drop', { kind: 'plugin-stored', key: storedKept.json.key });
    const storedMissing = await api.get(`/api/bangju/addons/record?kind=plugin-stored&key=${storedKept.json.key}`);
    ok('dropping stored data takes only that away', storedGone.status === 200 && storedMissing.status === 404 && files('plugin-stored').length === 0 && files('plugin-previous').length === 1, `${storedGone.status} ${storedMissing.status}`);

    // --- 그림 크기
    const png = size => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), crypto.randomBytes(size - 4)]);
    const wrote = [await api.writeKey('assets/forest.png', png(1500)), await api.writeKey('assets/tower.webp', png(700)), await api.writeKey('assets/only-in-text.png', png(300)), await api.writeKey('assets/lonely.png', png(900))];
    const sizes = await api.post('/api/bangju/addons/asset-sizes', { names: ['assets/forest.png', 'tower.webp', 'forest.png', 'assets/none.png', '../database/database.bin', 'a b.png', 7, '__proto__', ''] });
    ok('the sizes of picture files are told by file name; a file that is not there, and anything that is no file name, is left out',
        wrote.every(status => status === 200) && sizes.status === 200 && JSON.stringify(sizes.json.sizes) === JSON.stringify({ 'forest.png': 1500, 'tower.webp': 700 }), `${wrote.join()} ${sizes.text}`);
    const sizesBare = await fetch(`${base}/api/bangju/addons/asset-sizes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ names: ['forest.png'] }) });
    const sizesBad = await api.post('/api/bangju/addons/asset-sizes', { names: 'forest.png' });
    ok('the sizes are not told without signing in, and a question that is no list is refused', sizesBare.status >= 400 && sizesBad.status === 400, `${sizesBare.status} ${sizesBad.status}`);

    // --- 보관함의 일로 앱의 자료는 바뀌지 않았다
    const middle = await api.readDb();
    ok('none of this changed the app\'s own data', dbHash(middle.db) === dbHash(before.db));

    // --- 껍데기가 하는 일: 서버의 "안 쓰는 파일 정리"
    // 모듈 A는 껍데기로(그림 이름표 forest.png가 남고, 글 속에만 있던 only-in-text.png는 표시에 적힘),
    // 모듈 B는 통째로 뺀 것처럼(앱에 아무것도 없음: 그 그림 lonely.png는 아무도 쓰지 않는다), tower.webp는 온전한 모듈 C의 그림.
    const shell = { name: '세계관', description: '[방주 보관 중] …', id: 'm-1', namespace: 'ns-m-1', assets: [['숲 그림', 'assets/forest.png', 'png']], bangjuKept: { at: 1, refs: ['assets/only-in-text.png'] } };
    const whole = module('m-c', '온전한 모듈', { assets: [['탑 그림', 'assets/tower.webp', 'webp']] });
    const patched = await api.patchDb([{ op: 'add', path: '/modules', value: [shell, whole] }], serverHash(middle.db));
    const has = async key => (await api.asset(key)).status === 200;
    const beforeCleanup = [await has('assets/forest.png'), await has('assets/only-in-text.png'), await has('assets/tower.webp'), await has('assets/lonely.png')];
    const cleanup = await api.post('/api/db/orphans/cleanup', {});
    const afterCleanup = [await has('assets/forest.png'), await has('assets/only-in-text.png'), await has('assets/tower.webp'), await has('assets/lonely.png')];
    ok('the shell and the whole module are saved, and all four pictures are there before the cleanup', patched.status === 200 && beforeCleanup.every(Boolean), `${patched.status} ${beforeCleanup.join()}`);
    ok('the server\'s cleanup of unused files keeps the pictures a shell names (in its list and in its mark) and a whole module\'s, and deletes only the picture nothing names',
        cleanup.status === 200 && cleanup.json.ok === true && cleanup.json.assets.count >= 1 && afterCleanup.join() === 'true,true,true,false', `${cleanup.text} / ${afterCleanup.join()}`);
    const afterDb = await api.readDb();
    const savedShell = afterDb.db.modules.find(item => item.id === 'm-1');
    ok('the shell comes back from the server as it was saved, mark and all (the app\'s data keeps a field it does not know)', !!savedShell && JSON.stringify(savedShell) === JSON.stringify(shell), JSON.stringify(savedShell || null).slice(0, 200));
})().catch(error => { console.error('CRASH', error); process.exit(1); });
