'use strict';
// 옆 창의 + 버튼(g45)으로 모듈과 플러그인 넣기를 실제 앱에서 본다: 파일에서 가져오기, 새로 만들기, 폴더에 넣기, 넣은 것이 바로 보이는지,
// 그만두기, 잘못된 파일, 같은 이름의 플러그인을 다시 넣기(앱이 묻는다), 새 모듈은 꺼져 있는지, 저장되는지.
// 사용: node page-easy-add.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-add-'));
    // (plain file names: a browser started without a language set calls the choosing off for a Korean one)
    const file = (name, text) => { const at = path.join(work, name); fs.writeFileSync(at, text); return at; };
    const lore = file('lore.json', JSON.stringify({ type: 'risu', ver: 1, name: '마을 로어북', data: [{ key: '항구', secondkey: '', insertorder: 100, comment: '항구', content: '배가 드나든다.', mode: 'normal', alwaysActive: false, selective: false }] }));
    const module = file('module.json', JSON.stringify({ type: 'risuModule', name: '파일에서 온 모듈', description: '시험', id: 'from-file' }));
    const broken = file('broken.json', '{"type":"something"}');
    // (version 1 has a setting that version 2 has no place for)
    const plugin = version => file(`plugin-${version}.js`, `//@name addtest\n//@display-name 넣어 본 플러그인\n//@api 3.0\n//@version 1.0.${version}\n//@arg api_key string\n${version === 1 ? '//@arg gone string\n' : ''}console.log('ADDTEST ${version}');\n`);
    const api = await client(base).login();
    const got = await api.readDb();
    const now = Date.now();
    const status = (await api.patchDb([{ op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/modules', value: Array.from({ length: 30 }, (_, i) => ({ name: `있던 모듈 ${i}`, description: '', id: `old-${i}` })) },
        { op: 'add', path: '/collectionOrganizers', value: { modules: { folders: [{ id: 'f1', name: '내 폴더', createdAt: now, updatedAt: now }], folderByItemId: { 'old-0': 'f1' }, itemOrderByContainer: {} }, plugins: { folders: [], folderByItemId: {}, itemOrderByContainer: {} } } }], serverHash(got.db))).status;
    const app = await appPage(base);
    const { page, press, errors } = app;
    const said = []; page.on('console', message => { if (/^ADDTEST/.test(message.text())) said.push(message.text()); });
    ok('the app opens', status === 200 && await app.open());
    // (one sign-in for all the looking: the server takes only ten in thirty seconds)
    const reader = await client(base).login();
    const db = async () => (await reader.readDb()).db;
    const rows = () => page.$$eval('[data-easy-addons-list] [data-easy-addon-key]', list => list.map(item => item.innerText.replace(/\s+/g, ' ').trim()));
    const dialog = () => page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].map(item => item.innerText.replace(/\s+/g, ' ').trim()).join(' | '));
    const toast = async pattern => until(() => page.evaluate(source => [...document.querySelectorAll('[data-sonner-toast]')].map(item => item.innerText.replace(/\s+/g, ' ').trim()).find(line => new RegExp(source).test(line)) || '', pattern), 10000);
    // presses the button that asks for a file, and hands it the file (null: the choosing is called off)
    const give = async (pressIt, at) => { const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10000 }), pressIt()]); if (at) await chooser.accept([at]); else await chooser.cancel(); return chooser; };
    const add = () => press('[data-easy-addons-add]');
    const fromFile = async () => { await add(); await until(async () => (await dialog()).includes('모듈 추가'), 5000); await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find(button => button.textContent.includes('파일에서 가져오기')).click()); };

    await app.openPanel();
    ok('the + button is beside the search, with what it does as its name', await page.$eval('[data-easy-addons-add]', button => button.getAttribute('aria-label')) === '모듈 추가');
    await add();
    const question = await until(async () => (await dialog()).includes('모듈 추가') && dialog(), 5000);
    ok('for a module it asks: from a file, or a new one', /파일에서 가져오기/.test(question) && /새로 만들기/.test(question) && /취소/.test(question), question);
    await app.choose('취소'); await sleep(400);
    ok('called off, nothing is there', !(await dialog()) && (await db()).modules.length === 30);

    // ---- 파일에서
    await page.type('[data-easy-addons-search]', '없는 말');
    await give(fromFile, module);
    const told = await toast('파일에서 온 모듈');
    await sleep(500);
    const first = (await rows())[0] || '';
    ok('from a file: it stands at the top, marked, off, and the search that would hide it is emptied', /모듈 "파일에서 온 모듈"을\(를\) 넣었습니다/.test(told) && /^새로 넣음 ?파일에서 온 모듈/.test(first) && first.includes('꺼짐') && await page.$eval('[data-easy-addons-search]', box => box.value) === '' && (await rows()).length > 5, `${told} / ${first}`);
    await page.select('[data-easy-addons-folder]', 'f1'); await sleep(300);
    await give(fromFile, lore);
    const inFolder = await toast('마을 로어북');
    ok('with a folder chosen it goes into that folder (a lorebook file becomes a module, as in the app)', inFolder.includes('"내 폴더" 폴더에 있습니다') && await until(async () => { const kept = await db(); const made = kept.modules.find(item => item.name === '마을 로어북'); return made && made.lorebook.length === 1 && kept.collectionOrganizers.modules.folderByItemId[made.id] === 'f1' && kept.collectionOrganizers.modules.folderByItemId['old-0'] === 'f1'; }, 15000), inFolder);
    await page.select('[data-easy-addons-folder]', ''); await sleep(300);
    const before = (await db()).modules.length;
    await give(fromFile, null); await sleep(600);
    ok('the choosing of a file called off: nothing changes and nothing is said', (await db()).modules.length === before && !(await dialog()));
    await give(fromFile, broken); await sleep(800);
    const trouble = await dialog();
    ok('a file that is no module: the app says so, and nothing is added', trouble.length > 3 && (await db()).modules.length === before, trouble.slice(0, 120));
    await page.keyboard.press('Escape'); await until(async () => !(await dialog()), 4000);
    if (await dialog()) { await app.answer(/^(확인|ok|닫기)/); await sleep(400); }

    // ---- 새로 만들기
    await add(); await until(async () => (await dialog()).includes('모듈 추가'), 5000); await app.choose('새로 만들기');
    await until(async () => (await dialog()).includes('새 모듈의 이름'), 5000);
    // (the app's window takes several lines since RisuBard 1.2.6; a name is one line)
    await page.type('#alert-input', '내가 만든'); await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); await page.type('#alert-input', '모듈'); await page.keyboard.press('Enter');
    const editor = await until(() => page.$('[data-easy-module-edit]'), 8000);
    ok('a new one: it asks for the name and opens its editor at once, in the panel', Boolean(editor) && !(await page.$('[data-easy-module-edit-window]')) && (await app.text('[data-easy-module-edit-title]')).includes('내가 만든 모듈'));
    await press('[data-easy-panel-back]'); await sleep(500);
    ok('it is in the list and in the saved data, off', (await rows())[0].includes('내가 만든 모듈') && await until(async () => { const kept = await db(); const made = kept.modules.find(item => item.name === '내가 만든 모듈'); return made && !(kept.enabledModules || []).includes(made.id); }, 15000), (await rows())[0]);

    // ---- 플러그인
    await press('[data-easy-addons-tab="plugins"]'); await until(async () => await page.$eval('[data-easy-addons]', item => item.getAttribute('data-easy-addons')) === 'plugins', 6000);
    ok('on the plugins tab the button is for plugins', await page.$eval('[data-easy-addons-add]', button => button.getAttribute('aria-label')) === '플러그인 추가');
    await give(add, plugin(1));
    const put = await toast('넣어 본 플러그인');
    ok('a plugin file: it is in the list, on, and running', put.includes('넣고 켰습니다') && (await rows())[0].includes('넣어 본 플러그인') && await until(() => said.includes('ADDTEST 1'), 10000), `${put} / ${(await rows())[0]} / ${said}`);
    await sleep(5000);
    // (its settings are written in, and it is turned off: from outside, while the app is shut)
    await app.shut();
    await fetch(`${base}/api/session`, { method: 'POST', headers: reader.headers() });
    const held = await reader.readDb(); const where = held.db.plugins.findIndex(item => item.name === 'addtest');
    const set = await reader.patchDb([{ op: 'replace', path: `/plugins/${where}/realArg`, value: { api_key: 'MY-KEY', gone: '없어질 값' } }, { op: 'replace', path: `/plugins/${where}/enabled`, value: false }], serverHash(held.db));
    ok('the app opens again after the plugin was given settings and turned off', set.status === 200 && await app.open(), `status ${set.status}`);
    said.length = 0;
    await app.openPanel(); await press('[data-easy-addons-tab="plugins"]'); await sleep(500);
    await give(add, plugin(2));
    const asks = await until(dialog, 8000);
    await app.answerYes();
    const renewed = await toast('새 코드로');
    ok('the same plugin again: the app asks, and then it is the new one', asks.length > 5 && renewed.includes('새 코드로 바꿨습니다') && await until(async () => { const list = (await db()).plugins.filter(item => item.name === 'addtest'); return list.length === 1 && list[0].versionOfPlugin === '1.0.2'; }, 15000), `${asks.slice(0, 100)} / ${renewed}`);
    await sleep(2500);
    const replaced = (await db()).plugins.find(item => item.name === 'addtest');
    ok('the settings the new file still has stay as they were written, one it has no place for is named, and a plugin that was off stays off (it does not run)', JSON.stringify(replaced.realArg) === '{"api_key":"MY-KEY"}' && replaced.enabled === false && said.length === 0
        && renewed.includes('설정값은 그대로입니다') && renewed.includes('새 버전에 없는 설정값 1개(gone)는 빠졌습니다') && renewed.includes('꺼 둔 그대로입니다'), `${JSON.stringify(replaced.realArg)} on ${replaced.enabled} / ${said} / ${renewed}`);
    const previous = (await reader.get('/api/bangju/addons?kind=plugin-previous')).json.items;
    const was = previous.length ? (await reader.get(`/api/bangju/addons/record?kind=plugin-previous&key=${previous[0].key}`)).json.record : {};
    ok('the plugin as it was is kept as the version before (a file put in with + too)', previous.length === 1 && was.versionOfPlugin === '1.0.1' && was.realArg?.gone === '없어질 값' && was.realArg?.api_key === 'MY-KEY' && renewed.includes('이전 버전은 보관해 두었습니다'), JSON.stringify(previous));

    // ---- 폰
    await app.shut();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await app.openPanel(); await sleep(500);
    const fits = await page.evaluate(() => { const panel = document.querySelector('[data-easy-side] nav').getBoundingClientRect(); const at = document.querySelector('[data-easy-addons-add]').getBoundingClientRect(); return at.width >= 36 && at.right <= panel.right - 4; });
    ok('on a phone the button is there too; opened anew, nothing is marked as new', fits && !(await page.$('.easy-addon-new')));
    ok('no page errors', errors.length === 0, errors.join(' | '));
    fs.rmSync(work, { recursive: true, force: true });
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
