'use strict';
// 모듈·플러그인을 보관하고 불러오는 도중에 무언가 잘못돼도 잃지 않는지 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
// 되는 경우는 page-easy-kept.cjs와 page-easy-stored.cjs가 본다. 여기서는 일부러 실패시킨다:
//   · 보관함에 적힌 것이 보낸 것과 다르게 읽히면: 앱에서 빼지 않고, 보관함에도 남기지 않고, 이유를 알리는지(모듈, 플러그인)
//   · 옮기는 사이에 모듈을 고치면: 고친 것이 남고 옮기지 않는지
//   · 불러올 때 앱의 저장이 실패하면: 보관함의 것을 지우지 않는지(모듈, 플러그인)
//   · 플러그인을 보관할 때 저장 자료를 뺀 저장이 실패하면: 앱에 도로 들어가고 보관함에도 남는지. 저장은 됐는데 답만 끊기고 바로 화면을 닫아도 남는지
//   · 자료를 계속 적는 플러그인을 켜 둔 채 보관하면: 마지막에 적은 값이 남는지
//   · 플러그인을 업데이트했는데 이전 버전을 보관하지 못하면: 그렇다고 말하고, 되돌릴지 묻고, 되돌리면 설정값까지 그대로인지
//   · 속을 맡긴 모듈은 RisuBard의 편집 화면에서 내보내거나 캐릭터로 바꿀 수 없는지(빈 파일이 나오던 것)
// 사용: node page-easy-safe.cjs <base>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const http = require('node:http');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const UPDATE_PORT = 7998;

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const db = async () => (await api.readDb()).db;
    const ordered = value => (Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value);
    const same = (a, b) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
    const lore = (key, content) => ({ key, comment: key, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 });
    const module = (id, name) => ({ name, id, description: '', lorebook: [lore('숲', `${name}의 깊은 숲`), lore('탑', '높은 탑')], regex: [], trigger: [], hideIcon: false });
    const plugin = (name, shown, extra = {}) => ({ name, displayName: shown, script: `//@name ${name}\n//@api 3.0\n//@version 1.0.0\nconsole.log("${name}")\n`, arguments: {}, realArg: {}, version: '3.0', customLink: [], argMeta: {}, enabled: false, versionOfPlugin: '1.0.0', updateURL: '', ...extra });
    // a plugin that goes on writing what it counts (every 0.2 seconds), as one that keeps track of something does
    const counter = plugin('counter', '계속 적는 플러그인', { enabled: true, script: '//@name counter\n//@api 3.0\n(async () => { let n = 0; const go = async () => { n++; try { await risuai.pluginStorage.setItem("count", "v" + n); console.log("COUNT " + n); } catch (error) { console.log("COUNT ERROR " + error); } setTimeout(go, 200); }; go(); })();\n' });
    const keyedArgs = '//@arg api_key string\n//@arg turns int\n';
    const keyed = plugin('keyed', '열쇠 있는 플러그인', { script: `//@name keyed\n//@display-name 열쇠 있는 플러그인\n//@api 3.0\n//@version 1.0.0\n${keyedArgs}console.log("old")\n`, arguments: { api_key: 'string', turns: 'int' }, realArg: { api_key: 'MY-KEY', turns: 7 }, updateURL: `http://127.0.0.1:${UPDATE_PORT}/keyed.js` });
    const updates = http.createServer((request, response) => {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
        if (request.method === 'OPTIONS') { response.writeHead(204, headers); response.end(); return; }
        response.writeHead(200, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
        response.end(`//@name keyed\n//@display-name 열쇠 있는 플러그인\n//@api 3.0\n//@version 2.0.0\n${keyedArgs}//@arg fresh string\nconsole.log("KEYED RUNS")\n`);
    });
    await new Promise(resolve => updates.listen(UPDATE_PORT, resolve));
    const patched = await api.patchDb([
        { op: 'add', path: '/language', value: 'ko' },
        { op: 'add', path: '/modules', value: [module('m-one', '첫째 모듈'), module('m-two', '둘째 모듈'), module('m-three', '셋째 모듈')] },
        { op: 'add', path: '/plugins', value: [plugin('stored-a', '저장하는 플러그인'), plugin('stored-b', '저장하는 플러그인 둘'), plugin('stored-c', '저장하는 플러그인 셋'), keyed, counter] },
        { op: 'add', path: '/pluginCustomStorage', value: { 'a:save': '소중한 자료', 'b:save': '둘째의 자료', 'c:save': '셋째의 자료', free: '주인 없음' } },
        { op: 'add', path: '/pluginStorageMeta', value: { 'a:save': { plugin: 'stored-a', updatedAt: 11 }, 'b:save': { plugin: 'stored-b', updatedAt: 12 }, 'c:save': { plugin: 'stored-c', updatedAt: 13 } } },
    ], serverHash(read.db));
    ok('three modules, five plugins and what three of them stored are put in for the test', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    const seeded = await db();

    // what goes wrong, when it is turned on
    const net = { otherRecord: '', failSaves: false, failStored: false, loseSave: false, lost: 0, failPrevious: false, slow: 0 };
    const isSave = path => /\/api\/(patch|write)$/.test(path);
    const app = await appPage(base, {
        onRequest: (request, url) => {
            const path = new URL(url).pathname;
            const body = request.method() === 'POST' ? request.postData() || '' : '';
            // the archive answers with a record that is not quite the one that was sent
            if (net.otherRecord && path.endsWith('/api/bangju/addons/record') && url.includes(`kind=${net.otherRecord}&`)) {
                fetch(url, { headers: request.headers() }).then(answer => answer.json()).then(answer => request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...answer, record: { ...answer.record, name: `${answer.record.name}?` } }) })).catch(() => request.abort().catch(() => {}));
                return true;
            }
            if (net.failPrevious && path.endsWith('/addons/keep') && body.includes('"kind":"plugin-previous"')) { request.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'DOWN', message: '디스크가 가득 찼습니다' }) }).catch(() => {}); return true; }
            // the app's own saves do not reach the server
            if (net.failStored && isSave(path) && /pluginCustomStorage/.test(body)) net.failSaves = true;   // (from here on: the app tries the same thing another way)
            if (net.failSaves && isSave(path)) { request.respond({ status: 500, contentType: 'application/json', body: '{"error":"DOWN"}' }).catch(() => {}); return true; }
            // one save reaches the server, and its answer never comes back
            if (net.loseSave && isSave(path) && !net.lost && /pluginCustomStorage/.test(body)) {
                net.lost = 1;
                net.failSaves = true;   // (the page is shut before another save of its gets through)
                fetch(url, { method: 'POST', headers: request.headers(), body }).then(answer => { net.lost = answer.status; }).catch(() => {});
                request.abort('connectionreset').catch(() => {});
                return true;
            }
            if (net.slow && /\/addons\/(keep|record)$/.test(path)) { setTimeout(() => request.continue().catch(() => {}), net.slow); return true; }
            return false;
        },
    });
    const { page, press, asked, answerYes, answerNo, noQuestion, openPanel } = app;
    let count = 0;
    const said = [];
    page.on('console', message => { const text = message.text(); const hit = /^COUNT (\d+)$/.exec(text); if (hit) count = Number(hit[1]); else if (/^KEYED RUNS|^COUNT ERROR/.test(text)) said.push(text); });
    // (a line that tells something is gone after a few seconds: each is written down as it appears)
    await page.evaluateOnNewDocument(() => {
        window.__told = [];
        const look = () => document.querySelectorAll('[data-sonner-toast]').forEach(item => { const text = item.innerText.replace(/\s+/g, ' ').trim(); if (text && !window.__told.includes(text)) window.__told.push(text); });
        new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true });
    });
    const told = pattern => until(() => page.evaluate(source => [...(window.__told || []), ...[...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].map(item => item.innerText.replace(/\s+/g, ' '))].find(text => new RegExp(source).test(text)) || '', pattern.source), 40000);
    const forget = () => page.evaluate(() => { window.__told = []; });
    const clear = async () => { for (let n = 0; n < 4 && await page.$('[role="alertdialog"], [role="dialog"]'); n++) { await page.keyboard.press('Escape'); await sleep(400); } };
    const archive = async kind => (await api.get(`/api/bangju/addons?kind=${kind}`)).json.items;
    const record = async (kind, key) => (await api.get(`/api/bangju/addons/record?kind=${kind}&key=${key}`)).json.record;
    const showKept = async on => { await until(() => page.$('[data-easy-addons-kept-toggle]'), 8000); const now = await page.$eval('[data-easy-addons-kept-toggle]', item => item.getAttribute('aria-pressed') === 'true'); if (now !== on) { await press('[data-easy-addons-kept-toggle]'); await sleep(300); } };
    const show = async tab => { await openPanel(); if (await page.$eval('[data-easy-addons]', item => item.dataset.easyAddons) !== tab) await press(`[data-easy-addons-tab="${tab}"]`); await sleep(400); };
    async function toArchive(tab, key, during) {
        await show(tab);
        await showKept(false);
        await until(() => page.$(`[data-easy-addon-key="${key}"]`), 8000);
        await forget();
        await page.$eval(`[data-easy-addon-key="${key}"] [data-easy-addon-box]`, item => item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0 })));
        await sleep(200);
        await press('[data-easy-bulk="archive"]');
        await asked();
        await answerYes();
        if (during) await during();
    }
    const restore = async (tab, selector) => { await show(tab); await showKept(true); await until(() => page.$(`${selector} [data-easy-kept-restore]`), 10000); await forget(); await press(`${selector} [data-easy-kept-restore]`); };
    ok('the app opens', await app.open());

    // ---- 계속 적는 플러그인
    // (first of all: while a plugin writes this often, the app puts its own saves off)
    await until(() => count > 5, 20000);
    net.slow = 700;
    await toArchive('plugins', 'counter');
    await told(/보관함으로 옮겼습니다/);
    net.slow = 0;
    await sleep(8000);
    const keptCount = (await archive('plugin-stored')).find(item => item.name === 'counter');
    const inArchive = keptCount ? (await record('plugin-stored', keptCount.key)).stored.count : '';
    const inApp = (await db()).pluginCustomStorage.count || '';
    ok('a plugin that goes on writing while it is moved: the last thing it wrote is kept (in the archive, or still in the app)', count > 5 && [inArchive, inApp].includes(`v${count}`) && !said.some(text => text.startsWith('COUNT ERROR')), `last v${count}, archive ${inArchive}, app ${inApp || '-'} ${said.join()}`);

    // ---- 보관함에 적힌 것이 다르게 읽힐 때
    await clear();
    net.otherRecord = 'modules';
    await toArchive('modules', 'm-one');
    const otherModule = await told(/첫째 모듈 \(.*보낸 것과 달라서/);
    await clear();
    net.otherRecord = 'plugins';
    await toArchive('plugins', 'stored-a');
    const otherPlugin = await told(/stored-a \(.*보낸 것과 달라서|플러그인 1개를 보관함으로 옮겼/);
    net.otherRecord = '';
    await sleep(6000);
    const untouched = await db();
    ok('when the archive reads back something else than was sent, a module and a plugin stay in the app as they were, nothing is left in the archive, and it is said why', Boolean(otherModule) && otherPlugin.includes('달라서')
        && same(untouched.modules, seeded.modules) && same(untouched.plugins.find(item => item.name === 'stored-a'), seeded.plugins.find(item => item.name === 'stored-a')) && untouched.pluginCustomStorage['a:save'] === '소중한 자료'
        && (await archive('modules')).length === 0 && !(await archive('plugins')).some(item => item.name === 'stored-a'), `${otherModule.slice(0, 120)} / ${otherPlugin.slice(0, 120)}`);

    // ---- 옮기는 사이에 모듈을 고쳤을 때
    await clear();
    net.slow = 3000;
    await toArchive('modules', 'm-one', async () => {
        await sleep(300);
        await press('[data-easy-module="m-one"] [data-easy-module-open]');
        await until(() => page.$('[data-easy-module-edit-open]'), 5000);
        await press('[data-easy-module-edit-open]');
        await until(() => page.$('[data-easy-module-edit] input[type="text"]'), 8000);
        await page.type('[data-easy-module-edit] input[type="text"]', '고침 ');
    });
    const changedWords = await told(/사이에 모듈이 바뀌어서/);
    net.slow = 0;
    const edited = await until(async () => { const now = await db(); const found = now.modules.find(item => item.id === 'm-one'); return found.name.includes('고침') ? found : null; }, 20000);
    ok('a module that is changed while it is on its way stays in the app, with the change; nothing is left in the archive', Boolean(changedWords) && Boolean(edited) && !edited.bangjuKept && edited.lorebook.length === 2 && (await archive('modules')).length === 0, `${changedWords.slice(0, 160)} / ${edited ? edited.name : JSON.stringify((await db()).modules.map(item => [item.name, Boolean(item.bangjuKept)]))}`);
    await press('[data-easy-panel-back]');
    await sleep(400);

    // ---- 불러올 때 앱의 저장이 실패하면
    await toArchive('modules', 'm-two');
    await until(async () => (await archive('modules')).length === 1 && (await db()).modules.find(item => item.id === 'm-two').bangjuKept, 30000);
    net.failSaves = true;
    await restore('modules', '[data-easy-kept-module="m-two"]');
    const moduleSave = await told(/저장된 것을 확인하지 못했습니다/);
    const keptModule = await archive('modules');
    ok('a module brought back while the app cannot save: it says so, and the archive keeps its record', moduleSave.includes('보관함의 것은 남겨 두었습니다') && keptModule.length === 1 && same(await record('modules', keptModule[0].key), seeded.modules[1]), moduleSave.slice(0, 200));
    net.failSaves = false;
    await clear();
    const savedLater = await until(async () => { const found = (await db()).modules.find(item => item.id === 'm-two'); return !found.bangjuKept ? found : null; }, 40000);
    ok('once the server takes saves again, the module is there whole', same(savedLater, seeded.modules[1]));

    await clear();
    await toArchive('plugins', 'stored-b');
    await until(async () => (await archive('plugin-stored')).some(item => item.name === 'stored-b') && !('b:save' in (await db()).pluginCustomStorage), 30000);
    net.failSaves = true;
    await restore('plugins', '[data-easy-kept="stored-b"]');
    const pluginSave = await told(/저장된 것을 확인하지 못했습니다/);
    const keptNow = Object.fromEntries(await Promise.all(['plugins', 'plugin-stored'].map(async kind => [kind, (await archive(kind)).map(item => item.name)])));
    ok('the same for a plugin: the archive keeps the plugin and what it had stored', pluginSave.includes('보관함의 것은 남겨 두었습니다') && ['plugins', 'plugin-stored'].every(kind => keptNow[kind].includes('stored-b')), pluginSave.slice(0, 200));
    net.failSaves = false;
    await clear();
    ok('and once the server takes saves again, both are in the app', Boolean(await until(async () => { const now = await db(); return now.plugins.some(item => item.name === 'stored-b') && now.pluginCustomStorage['b:save'] === '둘째의 자료'; }, 40000)));

    // ---- 이전 버전을 보관하지 못한 업데이트
    await clear();
    await show('plugins');
    await showKept(false);
    await press('[data-easy-plugin="keyed"] [data-easy-plugin-open]');
    await sleep(250);
    await press('[data-easy-plugin-check]');
    await until(() => page.$('[data-easy-plugin-update]'), 10000);
    net.failPrevious = true;
    await forget();
    await press('[data-easy-plugin-update]');
    const noPrevious = await until(async () => { const words = await asked(); return words.includes('이전 버전을 보관하지 못했습니다') ? words : ''; }, 30000);
    const updated = (await until(async () => { const found = (await db()).plugins.find(item => item.name === 'keyed'); return found.versionOfPlugin === '2.0.0' ? found : null; }, 20000)) || {};
    ok('an update keeps what was written in the settings the new version still has, and a plugin that was off stays off and does not run', same(updated.realArg, { api_key: 'MY-KEY', turns: 7, fresh: '' }) && updated.enabled === false && !said.includes('KEYED RUNS'), `${JSON.stringify(updated.realArg)} on ${updated.enabled} ${said.join()}`);
    ok('when the version from before cannot be kept, it is not said that it was: it says why and asks whether to go back', noPrevious.includes('디스크가 가득 찼습니다') && noPrevious.includes('되돌릴까요') && noPrevious.includes('설정값은 그대로입니다') && (await archive('plugin-previous')).length === 0, noPrevious.replace(/\s+/g, ' ').slice(0, 260));
    await answerYes();
    const wentBack = await until(async () => { const found = (await db()).plugins.find(item => item.name === 'keyed'); return found.versionOfPlugin === '1.0.0' ? found : null; }, 20000);
    ok('going back puts the plugin in as it was, settings and all', same(wentBack, seeded.plugins.find(item => item.name === 'keyed')));
    net.failPrevious = false;

    // ---- 속을 맡긴 모듈을 RisuBard의 편집 화면에서
    await noQuestion();
    await toArchive('modules', 'm-three');
    await until(async () => (await db()).modules.find(item => item.id === 'm-three').bangjuKept, 30000);
    await sleep(500);
    const editInRisu = async name => {
        await openPanel();
        await press('[data-easy-addons-manage]');
        await until(() => page.evaluate(wanted => [...document.querySelectorAll('*')].some(node => node.children.length === 0 && node.textContent.trim() === wanted), name), 10000);
        // the pencil of that row: the nearest one to its name
        await page.evaluate(wanted => {
            const label = [...document.querySelectorAll('*')].filter(node => node.children.length === 0 && node.textContent.trim() === wanted && node.getClientRects().length).at(-1);
            for (let box = label; box; box = box.parentElement) { const button = [...box.querySelectorAll('button')].find(item => /^(편집|수정|Edit)/.test(item.getAttribute('aria-label') || item.title || '')); if (button) { button.click(); return; } }
        }, name);
        await sleep(1200);
        return page.evaluate(() => ({ name: [...document.querySelectorAll('input')].map(item => item.value).filter(Boolean)[0] || '', words: [...document.querySelectorAll('textarea')].map(item => item.value.slice(0, 40)).filter(Boolean)[0] || '', buttons: [...document.querySelectorAll('.module-editor-action')].map(item => item.textContent.trim()) }));
    };
    const shell = await editInRisu('셋째 모듈');
    ok('a module whose inside is in the archive offers no export and no turning into a character (they gave an empty file)', shell.name === '셋째 모듈' && shell.buttons.length === 0, JSON.stringify(shell));
    ok('the app opens again', await app.open());
    const whole = await editInRisu('둘째 모듈');
    ok('any other module offers both, as before', whole.name === '둘째 모듈' && whole.buttons.length === 2, JSON.stringify(whole));

    // ---- 저장 자료를 뺀 저장이 실패할 때
    await app.shut();
    await fetch(`${base}/api/session`, { method: 'POST', headers: api.headers() });
    ok('and once more', await app.open());
    // (the plugin itself is taken out and saved first: only the save after that one, the one without its data, fails)
    await toArchive('plugins', 'stored-c', async () => { net.failStored = true; });
    const unsure = await told(/확인하지 못해 앱에 도로 넣었습니다|저장 자료 1개도 같이 옮겼습니다/);
    if (!unsure) console.log('told:', JSON.stringify(await page.evaluate(() => window.__told)));
    net.failStored = false;
    net.failSaves = false;
    await clear();
    // (what the server has now is still from before; the app saves again in a few seconds, and then it is what the app itself holds)
    await sleep(12000);
    const bothPlaces = { archive: (await archive('plugin-stored')).some(item => item.name === 'stored-c'), app: (await db()).pluginCustomStorage['c:save'] === '셋째의 자료' };
    ok('what a plugin stored is put back into the app when taking it out could not be saved, and the archive keeps its copy', unsure.includes('도로 넣었습니다') && bothPlaces.archive && bothPlaces.app, `${unsure.slice(0, 200)} / ${JSON.stringify(bothPlaces)}`);

    // ---- 저장은 됐는데 답만 끊기고, 바로 화면을 닫을 때
    await sleep(6000);
    await toArchive('plugins', 'stored-a', async () => { net.loseSave = true; });
    const lostWords = await told(/저장하는 플러그인.*도로 넣었습니다|같이 옮겼습니다/);
    await page.goto('about:blank');
    net.loseSave = false;
    net.failSaves = false;
    await app.browser.close();
    await sleep(1500);
    const after = await db();
    const copy = (await archive('plugin-stored')).find(item => item.name === 'stored-a');
    const copied = copy ? (await record('plugin-stored', copy.key)).stored['a:save'] : undefined;
    ok('a save that reached the server while its answer was lost, and the page shut at once: what the plugin stored is still there', net.lost === 200 && (copied === '소중한 자료' || after.pluginCustomStorage['a:save'] === '소중한 자료') && after.pluginCustomStorage.free === '주인 없음',
        `save ${net.lost} / archive ${copied} / app ${after.pluginCustomStorage['a:save']} / ${lostWords.slice(0, 160)}`);
    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    updates.close();
})().catch(error => { console.error('CRASH', error); console.log('TEST CRASHED'); process.exit(1); });
