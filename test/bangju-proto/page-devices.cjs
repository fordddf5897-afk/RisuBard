'use strict';
// 두 기기·두 탭을 같이 쓸 때(g52, open-pages.cjs), 실제 앱과 실제 브라우저로. 보관함으로 봇을 옮기는 것과는 상관없는 경우만 본다(그것은 page-stale.cjs).
//   1. 멀쩡한 화면은 막히지 않아야 한다: 한 기기만 쓸 때(새로고침, 탭을 닫았다 다시 열기, 서버를 다시 켜기), 같은 PC에서 탭 두 개를
//      쓸 때, 보관함 화면과 앱 화면을 같이 열었을 때, 답이 오는 중에 다른 기기를 열었을 때, 쓰던 기기를 바꿀 때.
//   2. 낡은 화면은 막혀야 한다: 다른 기기에서 고친 뒤 서버를 다시 켜도, 옛 화면은 대화를 열어 보기만 해도 저장을 거절당하고 창이 뜬다.
//   3. 막힌 화면에서 쓰던 글: 막히기 전에 적어 둔 말은 다시 불러오면 입력칸에 그대로 있다.
// 사용: NODE_PATH=<puppeteer-core가 있는 node_modules> node page-devices.cjs <base> <root> <port> <log>
//   (빈 자료 폴더의 서버, seed2 자료 12개, 앱 화면이 지어져 있어야 함: dist)
const fs = require('node:fs'); const path = require('node:path'); const { execFileSync } = require('node:child_process');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const PAUSED = '다른 탭이나 기기에서 사용되어 저장이 중단되었습니다';
const INPUT = '[data-easy-chat] textarea.text-input-area';
const down = () => { try { execFileSync(path.join(__dirname, 'stop.sh'), [port], { stdio: 'pipe' }); } catch { /* already gone */ } };
async function up() {
    for (let attempt = 0; ; attempt++) {
        try { execFileSync(path.join(__dirname, 'srv.sh'), [port, root, log], { stdio: 'pipe' }); break; } catch (error) { if (attempt >= 8) throw error; await sleep(2000); }
    }
    await sleep(1500);
}
async function restart() { down(); await sleep(1500); await up(); }
const folderNames = () => JSON.parse(fs.readFileSync(path.join(root, 'settings/app.json'), 'utf8')).characterOrder.filter(item => item && typeof item === 'object').map(item => item.name);
const walk = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)])); } catch { return []; } };
// is this text in a chat (or a card) on the disk? (an earlier version kept beside it, .bak, does not count)
const onDisk = words => walk(path.join(root, 'characters')).some(file => !file.endsWith('.bak') && (() => { try { return fs.readFileSync(file, 'utf8').includes(words); } catch { return false; } })());

// One open page of the app. `refused`: the saves the server refused.
async function screen(name, { tabOf = null } = {}) {
    const refused = [];
    const model = { hold: false, held: null };
    const app = await appPage(base, { tabOf, onRequest: (request, url) => {
        if (model.hold && /\/proxy2$/.test(url)) { model.held = request; return true; }
        return false;
    } });
    app.net.modelAnswer = `(${name}가 받은 답)`;
    app.page.on('response', response => { if (response.status() === 423) refused.push(response.url().replace(base, '')); });
    await app.page.evaluateOnNewDocument(() => { try { const key = 'risu-easy-mode:prefs:v1'; localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) || '{}'), homePanel: 'all' })); } catch { /* no storage yet */ } });
    const { page, press } = app;
    const windows = () => page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].map(box => box.innerText.replace(/\s+/g, ' ').trim()));
    const paused = async () => (await windows()).some(text => text.includes(PAUSED));
    const button = (within, words) => page.evaluate((selector, text) => { const hit = [...document.querySelectorAll(`${selector} button`)].find(item => item.textContent.includes(text)); hit?.click(); return Boolean(hit); }, within, words);
    async function makeFolder(words) {
        await page.click('[data-easy-folder-add]');
        await page.waitForSelector('#alert-input', { timeout: 10000 });
        await page.type('#alert-input', words);
        await page.keyboard.press('Enter');
    }
    const saved = words => until(() => { try { return folderNames().includes(words); } catch { return false; } }, 25000);
    async function closeEditor() {
        for (let at = 0; at < 3 && await page.$('[data-easy-folder-editor]'); at++) { await page.keyboard.press('Escape'); await sleep(500); }
        await button('[data-easy-folders]', '모든 폴더');
        await sleep(400);
    }
    // The user does something: did it reach the server, with nothing refused and no window in the way?
    async function works(words) {
        await page.bringToFront();
        const before = refused.length;
        const blocked = async () => { if (await until(paused, 4000)) await loadAgain(); return { fine: false, detail: `saving had stopped already, refused ${refused.slice(before).join(',') || 'none'}` }; };
        if (await paused()) return blocked();
        try { await makeFolder(words); } catch (error) { if (await until(paused, 4000)) return blocked(); throw error; } // (the window came up in between)
        const reached = Boolean(await saved(words));
        const quarrel = await paused();
        await closeEditor();
        return { fine: reached && !quarrel && refused.length === before, detail: `saved ${reached}, window ${quarrel}, refused ${refused.slice(before).join(',') || 'none'}` };
    }
    const home = async () => {
        if (await page.$('[data-easy-chat]')) await press('[data-easy-chat] [data-easy-go-home]');
        else if (await page.$('[data-easy-detail]')) await page.$eval('[data-easy-detail] [data-easy-go-home], [data-easy-detail] button[aria-label="뒤로"]', item => item.click());
        await until(() => page.$('[data-easy-home]'), 10000); await sleep(500);
    };
    const openChat = async (chaId, words = '이어하기') => { await app.openWork(chaId); await until(() => button('[data-easy-detail]', words), 15000); await until(() => page.$(INPUT), 20000); await sleep(800); };
    const typed = () => page.$eval(INPUT, box => box.value).catch(() => null);
    const type = async words => { await page.$eval(INPUT, box => box.focus()); await page.keyboard.type(words); };
    const shows = words => page.evaluate(want => Boolean(document.querySelector('[data-easy-chat]')?.innerText.includes(want)), words);
    const back = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const reload = async () => { await page.reload({ waitUntil: 'domcontentloaded' }); const got = await until(() => page.$('[data-easy-home]'), 60000); await sleep(2500); return Boolean(got); };
    // the button of the window that says saving has stopped
    async function loadAgain() {
        await app.choose('서버의 최신 내용으로 다시 불러오기');
        await until(async () => (await windows()).some(text => text.includes('버리고 다시 불러올까요')), 8000);
        await sleep(300);
        const gone = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).then(() => true, () => false);
        await app.answerYes();
        const left = await gone;
        await until(() => page.$('[data-easy-home], [data-easy-chat]'), 60000);
        await sleep(2500);
        return left;
    }
    return { ...app, name, refused, model, windows, paused, makeFolder, works, home, openChat, typed, type, shows, back, reload, loadAgain, button };
}
const nothingRefused = (...screens) => screens.every(one => one.refused.length === 0 && one.errors.length === 0);
const said = (...screens) => screens.map(one => `${one.name}: refused ${one.refused.join(',') || 'none'}${one.errors.length ? `, broke ${one.errors.join(' / ')}` : ''}`).join(' | ');

(async () => {
    const admin = await client(base).login();
    const { db } = await admin.readDb();
    await admin.patchDb([...SUB_MODEL_OPS, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 }, { op: 'add', path: '/risuBardAutoWikiEnabled', value: false }], serverHash(db));
    await admin.post('/api/db/flush');
    const idOf = name => db.characters.find(bot => bot.name === name).chaId;
    const [first, second, talked] = ['Bot 0005', 'Bot 0007', 'Bot 0009'].map(idOf);
    const archived = await admin.get('/api/bangju/archive').then(answer => answer.json.active.find(bot => bot.name === 'Bot 0003').id);
    ok('setup: a bot goes to the archive', (await admin.post('/api/bangju/archive/move', { ids: [archived], direction: 'archive' })).json?.moved?.length === 1);

    // ---- 1. one device only
    const pc = await screen('PC');
    ok('the app opens', await pc.open());
    await sleep(2500);
    const steps = [];
    const step = async (label, did) => { steps.push([label, did.fine, did.detail]); };
    await step('opened', await pc.works('한 기기 1'));
    await pc.reload(); await step('reloaded', await pc.works('한 기기 2'));
    await restart(); await sleep(2500); await step('server restarted', await pc.works('한 기기 3'));
    await restart(); await pc.reload(); await step('server restarted, then reloaded', await pc.works('한 기기 4'));
    const app = await screen('PC', { tabOf: pc.browser }); await pc.page.close();
    await app.open(); await sleep(2500); await step('tab closed and opened again', await app.works('한 기기 5'));
    await app.shut(); await restart(); await app.open(); await sleep(2500); await step('server restarted while the app was shut', await app.works('한 기기 6'));
    ok('one device: it can always save (reload, tab closed and opened again, server restarted with the app open or shut)', steps.every(one => one[1]) && nothingRefused(pc, app), JSON.stringify(steps));

    // ---- 2. two tabs on the same PC
    const tab = await screen('둘째 탭', { tabOf: app.browser });
    await tab.open(); await sleep(2500);
    let did = await app.works('탭 둘 1');
    ok('two tabs: opening a second one does not block the first', did.fine && !(await tab.errors.length), did.detail);
    await tab.reload();
    await restart(); await tab.reload();
    did = await app.works('탭 둘 2');
    ok('… nor does it after a restart of the server', did.fine, did.detail);
    await tab.reload();
    did = await tab.works('탭 둘 3');
    await app.page.bringToFront(); // (a tab in the background keeps it to itself until it is looked at)
    const other = Boolean(await until(() => app.paused(), 8000));
    ok('the second tab can save too; the first one, looked at again, says that saving has stopped (as before)', did.fine && other, `${did.detail}; window in the first tab ${other}`);
    await app.loadAgain();
    did = await app.works('탭 둘 4');
    ok('its button makes the first tab usable again', did.fine, did.detail);
    await tab.page.close();
    did = await app.works('탭 둘 5');
    ok('closing the other tab changes nothing', did.fine && nothingRefused(app, tab), `${did.detail}; ${said(app, tab)}`);

    // ---- 3. the archive page beside the app
    const shelf = await app.browser.newPage();
    shelf.on('dialog', dialog => dialog.accept().catch(() => {}));
    const errors = []; shelf.on('pageerror', error => errors.push(String(error)));
    await shelf.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    const rows = () => shelf.evaluate(() => document.querySelectorAll('#list .row, #list [data-id]').length);
    if (!(await until(rows, 6000))) await shelf.evaluate(() => { document.querySelector('#password').value = 'test1234'; document.querySelector('#loginButton').click(); }); // (the same browser is signed in already, as a rule)
    const listed = await until(rows, 15000);
    did = await app.works('보관함 1');
    ok('the archive page is opened beside the app: the app can save', listed > 0 && did.fine, `${listed} rows; ${did.detail}`);
    await shelf.bringToFront();
    // everything the archive page can do without touching the list the app holds
    const shelved = await shelf.evaluate(async (id, auth) => {
        const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'risu-auth': auth }, body: JSON.stringify(body) }).then(async answer => (answer.ok ? 200 : `${answer.status} ${(await answer.text()).slice(0, 120)}`));
        document.querySelector('#tabArchived').click();
        return {
            tags: await post('/api/bangju/archive/tags/edit', { ids: [id], mode: 'add', tags: ['같이 열어 둔 동안 넣은 태그'] }),
            folder: await post('/api/bangju/archive/folders/create', { name: '보관함에서 만든 폴더' }),
            names: await post('/api/bangju/names', { set: { [id]: '번역한 이름' } }),
            trash: await post('/api/bangju/archive/trash', { ids: [id] }),
            untrash: await post('/api/bangju/archive/trash/restore', { ids: [id] }),
        };
    }, archived, admin.signed()['risu-auth']);
    await shelf.reload({ waitUntil: 'domcontentloaded' }); await sleep(1500);
    did = await app.works('보관함 2');
    ok('tags, folders, names and the bin of the archive are used on that page: the app can still save', did.fine && errors.length === 0 && Object.values(shelved).every(status => status === 200), `${JSON.stringify(shelved)}; ${did.detail}; ${errors.join('|')}`);
    await restart(); await shelf.reload({ waitUntil: 'domcontentloaded' }); await sleep(1500);
    did = await app.works('보관함 3');
    ok('… also after a restart of the server', did.fine && nothingRefused(app), `${did.detail}; ${said(app)}`);
    await shelf.close();

    // ---- 4. another device is opened while an answer is coming in
    const phone = await screen('휴대폰');
    await phone.open(); await sleep(6000); await phone.shut(); // (signed in once, so that no password is typed below)
    await app.reload();
    await app.openChat(talked);
    app.model.hold = true;
    await app.type('답이 오는 중에 여는 기기'); await app.page.keyboard.press('Enter');
    await until(() => app.model.held, 20000);
    ok('setup: the answer is still on its way when the phone opens the app', Boolean(app.model.held) && !(await app.shows('PC가 받은 답')) && await phone.open());
    await sleep(4000);
    app.model.hold = false;
    await app.model.held.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '(PC가 받은 답)' }, finish_reason: 'stop' }] }) });
    const came = await until(() => app.shows('(PC가 받은 답)'), 20000);
    const kept = await until(() => onDisk('(PC가 받은 답)'), 25000);
    await app.home();
    did = await app.works('답이 온 뒤');
    ok('the answer arrives and is saved, and the PC goes on', came === true && kept === true && did.fine && nothingRefused(app), `came ${came}, saved ${kept}; ${did.detail}; ${said(app)}`);
    await phone.reload();
    did = await phone.works('휴대폰으로 옮겨 감');
    ok('the phone, opened again after that, can save', did.fine, did.detail);

    // ---- 5. an old page: the phone has changed things since, and the server was restarted
    // back and forth, each time opened anew: whoever is used next is never in the way of itself
    await app.reload();
    const turns = [];
    for (const [one, words] of [[app, '번갈아 1'], [phone, '번갈아 2'], [app, '번갈아 3']]) { await one.reload(); turns.push((await one.works(words)).detail); }
    ok('going back and forth between two devices works, when each is loaded again first', turns.every(detail => detail === 'saved true, window false, refused none'), turns.join(' | '));
    await app.browser.close();
    const old = await screen('옛 화면');
    await old.open(); await sleep(2500);
    did = await old.works('옛 화면이 새것일 때');
    ok('setup: the page works before the phone is used', did.fine, did.detail);
    // the words the user was about to send, left in the box
    await old.openChat(second);
    await old.type('보내려던 말'); await sleep(2500);
    await phone.reload();
    await phone.openChat(first);
    await phone.type('휴대폰에서 한 말'); await phone.page.keyboard.press('Enter');
    await until(() => phone.shows('(휴대폰가 받은 답)'), 20000);
    await phone.home();
    did = await phone.works('휴대폰에서 만든 폴더');
    ok('setup: the phone talks and makes a folder', did.fine && Boolean(await until(() => onDisk('휴대폰에서 한 말'), 20000)), did.detail);
    await sleep(2000);
    // the server forgets which page was in use; both pages stay open across it
    await restart(); await sleep(6000);
    ok('setup: the server was restarted, and the old page has noticed nothing', !(await old.paused()));
    await old.home(); await old.openChat(talked); await sleep(1000); // only looks at another chat
    const stopped = Boolean(await until(() => old.paused(), 20000));
    await sleep(8000);
    ok('the old page is refused and says so, though its user has only opened a chat; what the phone did is still there', stopped && old.refused.length > 0 && folderNames().includes('휴대폰에서 만든 폴더') && onDisk('휴대폰에서 한 말'), `window ${stopped}, ${said(old)}, folder ${folderNames().includes('휴대폰에서 만든 폴더')}, chat ${onDisk('휴대폰에서 한 말')}`);
    did = await phone.works('휴대폰은 그대로');
    ok('the phone goes on saving', did.fine && phone.refused.length === 0, `${did.detail}; ${said(phone)}`);

    // ---- 6. the words that were in the box of the old page
    if (!(await old.paused())) await old.back();
    await until(() => old.paused(), 8000);
    const left = await old.loadAgain();
    if (await old.page.$('[data-easy-chat]')) await old.home();
    await old.openChat(second);
    const words = await until(async () => (await old.typed()) || '', 10000);
    ok('after loading again, the words that were about to be sent are still in the box', left && words === '보내려던 말', JSON.stringify(words));
    await old.home();
    did = await old.works('다시 불러온 옛 화면');
    ok('and that page can save again', did.fine, did.detail);
    await old.browser.close(); await phone.browser.close();
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
