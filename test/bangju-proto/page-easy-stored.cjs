'use strict';
// 플러그인이 앱에 저장해 둔 자료를 플러그인과 같이 보관하고 같이 돌려놓기 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · "보관함으로"가 먼저 저장 자료도 같이 옮긴다고 알리는지(주인이 기록되지 않은 자료는 두고 간다는 것도)
//   · 그 플러그인이 주인으로 기록된 자료만 보관함으로 가고 앱에서 빠지는지. 다른 플러그인의 자료와 주인 없는 자료는 그대로인지
//   · 보관함의 줄에 같이 보관된 저장 자료가 적히는지
//   · "불러오기"가 플러그인과 저장 자료를 값 그대로 돌려놓고, 그 뒤에야 보관함에서 지우는지
//   · 보관한 뒤에 앱에 같은 열쇠로 다른 값이 생겼으면 먼저 묻는지: 불러오지 않기 / 앱의 값 두기 / 보관해 둔 값으로 바꾸기
//   · "영구 삭제"가 저장 자료도 같이 지운다고 알리고 같이 지우는지
//   · 저장 자료를 보관함에 맡기지 못하면(서버 오류) 플러그인만 보관되고 저장 자료는 앱에 그대로 남는지
// 사용: node page-easy-stored.cjs <base>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const db = async () => (await api.readDb()).db;
    const ordered = value => (Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value);
    const same = (a, b) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
    const outside = async () => { await fetch(`${base}/api/session`, { method: 'POST', headers: api.headers() }); };
    const plugin = (name, shown) => ({ name, displayName: shown, script: `//@name ${name}\n//@api 3.0\n//@version 1.0.0\nconsole.log("${name}")\n`, arguments: {}, realArg: {}, version: '3.0', customLink: [], argMeta: {}, enabled: false, versionOfPlugin: '1.0.0', updateURL: '' });
    const storage = { 'a:save': '가'.repeat(4000), 'a:opt': { level: 3, list: [1, 2] }, 'b:save': 'B의 자료', 'free-key': '주인 없는 자료' };
    const owners = { 'a:save': { plugin: 'stored-a', updatedAt: 11 }, 'a:opt': { plugin: 'stored-a', updatedAt: 12 }, 'b:save': { plugin: 'other-b', updatedAt: 13 } };
    const patched = await api.patchDb([
        { op: 'add', path: '/plugins', value: [plugin('stored-a', '저장하는 플러그인'), plugin('other-b', '다른 플러그인')] },
        { op: 'add', path: '/pluginCustomStorage', value: storage },
        { op: 'add', path: '/pluginStorageMeta', value: owners },
    ], serverHash(read.db));
    ok('two plugins and what they stored (and a key with no owner) are put in for the test', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    const seeded = await db();

    const fail = { storedKeep: false };
    const app = await appPage(base, {
        onRequest: (request, url) => {
            if (fail.storedKeep && request.method() === 'POST' && url.includes('/api/bangju/addons/keep') && (request.postData() || '').includes('"kind":"plugin-stored"')) {
                request.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'DOWN', message: '디스크가 가득 찼습니다' }) }).catch(() => {});
                return true;
            }
            return false;
        },
    });
    const { page, press, asked, answerYes, choose, noQuestion, openPanel, shut } = app;
    const archive = async kind => (await api.get(`/api/bangju/addons?kind=${kind}`)).json.items;
    const record = async (kind, key) => (await api.get(`/api/bangju/addons/record?kind=${kind}&key=${key}`)).json.record;
    const showKept = async on => { const now = await page.$eval('[data-easy-addons-kept-toggle]', item => item.getAttribute('aria-pressed') === 'true'); if (now !== on) { await press('[data-easy-addons-kept-toggle]'); await sleep(300); } };
    const toPlugins = async () => { await openPanel(); await press('[data-easy-addons-tab="plugins"]'); await sleep(400); };
    async function archivePlugin(name) {
        await toPlugins();
        await showKept(false);
        await page.$eval(`[data-easy-plugin="${name}"] [data-easy-addon-box]`, item => item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0 })));
        await sleep(200);
        await press('[data-easy-bulk="archive"]');
        const question = await asked();
        await answerYes();
        await noQuestion();
        return question;
    }
    const reopen = async () => { ok('the app opens', await app.open()); await toPlugins(); };

    await reopen();

    // 1. to the archive, with what it stored
    const question = await archivePlugin('stored-a');
    const moved = await until(async () => { const now = await db(); return !now.plugins.some(item => item.name === 'stored-a') && !('a:save' in now.pluginCustomStorage) ? now : null; }, 30000);
    const keptPlugins = await archive('plugins');
    const keptStored = await archive('plugin-stored');
    const storedRecord = keptStored.length ? await record('plugin-stored', keptStored[0].key) : null;
    ok('before moving, it says that the stored data goes along and that data with no owner stays', question.includes('저장해 둔 자료 2개') && question.includes('도 같이 보관함으로 옮깁니다') && question.includes('주인이 기록되지 않은 자료는 옮기지 않고 앱에 그대로 둡니다'), question.replace(/\s+/g, ' ').slice(0, 300));
    ok('the plugin and exactly the data recorded as its own go to the archive, value for value, under the same key', !!moved && keptPlugins.length === 1 && keptStored.length === 1 && keptStored[0].key === keptPlugins[0].key && keptStored[0].count === 2
        && same(storedRecord, { name: 'stored-a', stored: { 'a:save': storage['a:save'], 'a:opt': storage['a:opt'] }, owners: { 'a:save': owners['a:save'], 'a:opt': owners['a:opt'] } }), JSON.stringify(keptStored));
    ok('in the app only that data is gone: the other plugin\'s data and the data with no owner are untouched', !!moved && same(moved.pluginCustomStorage, { 'b:save': storage['b:save'], 'free-key': storage['free-key'] })
        && same(moved.pluginStorageMeta, { 'b:save': owners['b:save'] }) && moved.plugins.length === 1, moved ? JSON.stringify(Object.keys(moved.pluginCustomStorage)) : 'not moved');

    await showKept(true);
    const line = await until(() => app.text('[data-easy-kept="stored-a"] [data-easy-kept-stored]'), 8000);
    ok('the kept plugin\'s row says that its stored data is kept with it', /^저장 자료 2개 · \d+KB도 같이 보관됨$/.test(line || ''), line);

    // 2. back again, nothing in the way
    await press('[data-easy-kept="stored-a"] [data-easy-kept-restore]');
    const back = await until(async () => { const now = await db(); return now.plugins.some(item => item.name === 'stored-a') && 'a:save' in now.pluginCustomStorage ? now : null; }, 30000);
    const emptied = await until(async () => (await archive('plugins')).length === 0 && (await archive('plugin-stored')).length === 0, 15000);
    ok('"불러오기" puts the plugin and its stored data back exactly as they were, and only then the archive lets go of both', !!back && same(back.pluginCustomStorage, seeded.pluginCustomStorage) && same(back.pluginStorageMeta, seeded.pluginStorageMeta)
        && same(back.plugins.find(item => item.name === 'stored-a'), seeded.plugins.find(item => item.name === 'stored-a')) && emptied === true);

    // 3. other values in the app meanwhile: asked first
    await archivePlugin('stored-a');
    await until(async () => (await archive('plugin-stored')).length === 1 && !('a:save' in (await db()).pluginCustomStorage), 30000);
    await shut();
    await outside();
    const during = await db();
    const rewritten = await api.patchDb([
        { op: 'add', path: '/pluginCustomStorage/a:save', value: '보관한 뒤에 새로 쓰인 값' },
        { op: 'add', path: '/pluginStorageMeta/a:save', value: { plugin: 'stored-a', updatedAt: 99 } },
    ], serverHash(during));
    await reopen();
    await showKept(true);
    await until(() => page.$('[data-easy-kept="stored-a"] [data-easy-kept-restore]'), 10000);
    await press('[data-easy-kept="stored-a"] [data-easy-kept-restore]');
    const meeting = await asked();
    ok('when a kept key holds another value in the app now, restoring asks first and names how many', rewritten.status === 200 && meeting.includes('저장 자료 2개 가운데 1개는, 앱에 지금 다른 값이 들어 있습니다') && meeting.includes('보관해 둔 값으로 바꾸고 불러오기')
        && meeting.includes('앱에 지금 있는 값을 두고 불러오기') && meeting.includes('불러오지 않기'), meeting.replace(/\s+/g, ' ').slice(0, 300));
    await choose('불러오지 않기');
    await noQuestion();
    await sleep(1500);
    const untouched = await db();
    ok('"불러오지 않기" changes nothing: the plugin stays kept and the app keeps its value', !untouched.plugins.some(item => item.name === 'stored-a') && untouched.pluginCustomStorage['a:save'] === '보관한 뒤에 새로 쓰인 값'
        && !('a:opt' in untouched.pluginCustomStorage) && (await archive('plugins')).length === 1 && (await archive('plugin-stored')).length === 1);

    await press('[data-easy-kept="stored-a"] [data-easy-kept-restore]');
    await asked();
    await choose('앱에 지금 있는 값을 두고 불러오기');
    const keptCurrent = await until(async () => { const now = await db(); return now.plugins.some(item => item.name === 'stored-a') && 'a:opt' in now.pluginCustomStorage ? now : null; }, 30000);
    ok('"앱에 지금 있는 값을 두고" brings the plugin and the missing keys back and leaves the app\'s value where it differs', !!keptCurrent && keptCurrent.pluginCustomStorage['a:save'] === '보관한 뒤에 새로 쓰인 값'
        && same(keptCurrent.pluginCustomStorage['a:opt'], storage['a:opt']) && keptCurrent.pluginStorageMeta['a:save'].updatedAt === 99 && same(keptCurrent.pluginStorageMeta['a:opt'], owners['a:opt'])
        && (await until(async () => (await archive('plugins')).length === 0 && (await archive('plugin-stored')).length === 0, 15000)) === true);

    // now the other way: the kept value wins
    await noQuestion();
    await archivePlugin('stored-a');
    await until(async () => (await archive('plugin-stored')).length === 1 && !('a:opt' in (await db()).pluginCustomStorage), 30000);
    await shut();
    await outside();
    const during2 = await db();
    await api.patchDb([{ op: 'add', path: '/pluginCustomStorage/a:opt', value: { level: 9 } }, { op: 'add', path: '/pluginStorageMeta/a:opt', value: { plugin: 'stored-a', updatedAt: 77 } }], serverHash(during2));
    await reopen();
    await showKept(true);
    await until(() => page.$('[data-easy-kept="stored-a"] [data-easy-kept-restore]'), 10000);
    await press('[data-easy-kept="stored-a"] [data-easy-kept-restore]');
    await asked();
    await choose('보관해 둔 값으로 바꾸고 불러오기');
    const keptWins = await until(async () => { const now = await db(); return now.plugins.some(item => item.name === 'stored-a') && same(now.pluginCustomStorage['a:opt'], storage['a:opt']) ? now : null; }, 30000);
    ok('"보관해 둔 값으로 바꾸고" writes the kept value over the app\'s', !!keptWins && keptWins.pluginCustomStorage['a:save'] === '보관한 뒤에 새로 쓰인 값' && same(keptWins.pluginStorageMeta['a:opt'], owners['a:opt'])
        && (await until(async () => (await archive('plugin-stored')).length === 0, 15000)) === true);
    ok('through all of it the other plugin\'s data and the data with no owner never changed', !!keptWins && keptWins.pluginCustomStorage['b:save'] === storage['b:save'] && keptWins.pluginCustomStorage['free-key'] === storage['free-key'] && same(keptWins.pluginStorageMeta['b:save'], owners['b:save']));

    // 4. thrown away for good: the stored data goes too, and it says so
    await noQuestion();
    await archivePlugin('stored-a');
    await until(async () => (await archive('plugin-stored')).length === 1, 30000);
    await showKept(true);
    await until(() => page.$('[data-easy-kept="stored-a"] [data-easy-kept-purge]'), 10000);
    await press('[data-easy-kept="stored-a"] [data-easy-kept-purge]');
    const purgeAsk = await asked();
    await answerYes();
    const purged = await until(async () => (await archive('plugins')).length === 0 && (await archive('plugin-stored')).length === 0, 15000);
    const afterPurge = await db();
    ok('"영구 삭제" says the stored data goes too, and both are gone from the archive (and stay gone from the app)', purgeAsk.includes('같이 보관한 저장 자료 2개') && purged === true && !afterPurge.plugins.some(item => item.name === 'stored-a')
        && !('a:save' in afterPurge.pluginCustomStorage) && !('a:opt' in afterPurge.pluginCustomStorage) && afterPurge.pluginCustomStorage['free-key'] === storage['free-key'], purgeAsk.replace(/\s+/g, ' ').slice(0, 200));

    // 5. the stored data cannot be kept (the server fails): the plugin is kept alone, and its data stays in the app
    await noQuestion();
    fail.storedKeep = true;
    await archivePlugin('other-b');
    const alone = await until(async () => { const now = await db(); return !now.plugins.some(item => item.name === 'other-b') ? now : null; }, 30000);
    await sleep(1500);
    const aloneNow = await db();
    ok('when the stored data cannot be kept, the plugin goes to the archive alone and its data stays in the app, owner record and all', !!alone && (await archive('plugins')).length === 1 && (await archive('plugin-stored')).length === 0
        && aloneNow.pluginCustomStorage['b:save'] === storage['b:save'] && same(aloneNow.pluginStorageMeta['b:save'], owners['b:save']));
    fail.storedKeep = false;

    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASH', error); console.log('TEST CRASHED'); process.exit(1); });
