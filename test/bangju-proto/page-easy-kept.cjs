'use strict';
// 모듈 보관함(껍데기 방식), 플러그인의 이전 버전 되돌리기, 없어진 모듈 흔적 지우기, 용량 정렬의 그림 크기
// — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 용량 정렬: 모듈 줄에 글 크기와 그림 크기(개수)가 따로 적히는지, 그림이 없으면 없다고 적히는지
//   · "보관함으로": 물어본 뒤 모듈의 속이 서버 보관함에 글자 하나까지 그대로 가고, 앱에는 껍데기(이름, 고유 번호, 네임스페이스,
//     그림 이름표, 안내 문구, 글 속에만 있던 그림 이름)가 남는지. 자리, 켜 둔 것, 묶어 둔 것은 그대로인지. 목록에서 빠져 보관함에 나오는지
//   · 작품 화면: 묶인 모듈이 보관 중이면 알려 주고(네임스페이스로 묶은 것도), 누르면 보관함이 열리는지
//   · "없어진 모듈 흔적 지우기": 물어본 뒤 없는 모듈을 가리키는 묶음만 지우고, 보관 중인 모듈의 묶음은 남기는지
//   · "불러오기": 껍데기 자리에 원래 기록이 글자 하나까지 그대로 돌아오고, 그 뒤에야 보관함에서 지워지는지
//   · 껍데기가 바뀌었을 때(내용이 들어감): 먼저 묻고, 아니오면 아무것도 안 바뀌고, 예면 보관함의 내용으로 덮는지
//   · 껍데기가 지워졌을 때: 먼저 묻고, 예면 목록 맨 뒤에 그대로 들어오는지
//   · "영구 삭제": 물어본 뒤 보관함의 기록과 앱의 껍데기가 같이 없어지는지
//   · 플러그인 업데이트: 업데이트가 끝나면 그 전 버전 하나가 보관되고, "이전 버전으로 되돌리기"가 물어본 뒤 코드·설정값을 그때 그대로
//     돌려놓고 보관해 둔 것을 치우는지
//   · 모듈 수정 팝업: 줄을 펼쳐 "수정"을 누르면 앱의 모듈 편집 화면이 팝업으로 뜨고, 고친 이름·설명이 바로 서버에 저장되는지,
//     Esc가 팝업만 닫고 옆 창은 그대로 두는지
//   · AI 소개글: 보조 모델에 가는 글이 승인받은 지시문과 "모듈 내용의 일부"뿐인지(설명·정규식·그림은 가지 않는지), 답을 먼저 보여 주기만 하는지,
//     "설명 칸에 넣기"가 물어본 뒤에 설명만 바꾸는지, 모델이 실패하면 까닭을 보이고 아무것도 바꾸지 않는지 (모델 요청은 시험 브라우저 안에서 가로챈다)
//   · 그림 크기를 못 읽으면 까닭이 화면에 나오고(글 크기는 그대로), 읽는 동안에는 읽는 중이라고 나오는지
//   · 옮기는 동안 진행 정도가 나오고, "멈추기"가 지금 옮기는 것까지만 하고 멈추는지(이미 옮긴 것은 그대로)
//   · 끝으로 실제 서버의 "안 쓰는 파일 정리"를 돌려도, 앱이 만든 껍데기가 가리키는 그림은 남고 아무도 안 쓰는 그림만 지워지는지
// 사용: node page-easy-kept.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const http = require('node:http');
const crypto = require('node:crypto');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(200); } }
const NOTICE = '[방주 보관 중] 이 모듈의 내용(로어북·정규식·트리거)은 방주 보관함에 맡겨져 있어 지금은 작동하지 않습니다. 간편 모드 → 옆 창 → 모듈 → 보관함에서 불러오면 그대로 돌아옵니다. 불러오기 전에는 이 모듈을 고치거나 지우지 마세요.';

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const db = async () => (await api.readDb()).db;
    // the same data whatever the order of an object's fields (the server puts a record together in its own order)
    const ordered = value => (Array.isArray(value) ? value.map(ordered) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])])) : value);
    const same = (a, b) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
    // Someone else changing the data while the app is shut: the server lets a session write that started after the last write.
    const outside = async () => { await fetch(`${base}/api/session`, { method: 'POST', headers: api.headers() }); };

    // --- 시험 자료
    // (bookVersion: the app writes it into every lore entry when it loads; with it already there, the app holds the modules exactly as they are put in)
    const lore = (key, content) => ({ key, comment: key, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 });
    const modules = [
        { name: '세계관 모듈', id: 'm-world', description: '숲과 탑의 세계.', namespace: 'world-ns', lorebook: [lore('숲', '깊은 숲 <img src="assets/in-text.png">'), lore('탑', '높은 탑')], regex: [{ comment: 'r', in: 'a', out: 'b', type: 'editdisplay' }], trigger: [], assets: [['숲 그림', 'assets/forest.png', 'png']], lowLevelAccess: false },
        { name: '문체 모듈', id: 'm-style', description: '문체를 다듬는다', lorebook: [], regex: [{ comment: 'r', in: 'x', out: 'y', type: 'editdisplay' }], trigger: [] },
        { name: '그림 많은 모듈', id: 'm-big', description: '', lorebook: [lore('성', '오래된 성')], regex: [], trigger: [], assets: [['탑 그림', 'assets/tower.webp', 'webp'], ['성 그림', 'assets/castle.png', 'png']], customModuleToggle: '토글=1' },
    ];
    const oldScript = '//@name test-plugin-a\n//@api 3.0\n//@version 1.2.0\nconsole.log("old one")\n';
    const newScript = '//@name test-plugin-a\n//@api 3.0\n//@version 9.9.9\nconsole.log("new one")\n';
    const plugin = { name: 'test-plugin-a', displayName: '시험 플러그인 A', script: oldScript, arguments: {}, realArg: { level: 3 }, version: '3.0', customLink: [], argMeta: {}, enabled: false, versionOfPlugin: '1.2.0', updateURL: 'http://127.0.0.1:7997/a.js' };
    const updates = http.createServer((request, response) => {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
        if (request.method === 'OPTIONS') { response.writeHead(204, headers); response.end(); return; }
        response.writeHead(200, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
        response.end(newScript);
    });
    await new Promise(resolve => updates.listen(7997, resolve));
    const picture = size => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), crypto.randomBytes(size - 4)]);
    const wrote = [await api.writeKey('assets/forest.png', picture(1500)), await api.writeKey('assets/in-text.png', picture(300)), await api.writeKey('assets/tower.webp', picture(700)),
        await api.writeKey('assets/castle.png', picture(2048)), await api.writeKey('assets/lonely.png', picture(900))];
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const patched = await api.patchDb([
        { op: 'add', path: '/modules', value: modules },
        { op: 'add', path: '/plugins', value: [plugin] },
        { op: 'add', path: '/enabledModules', value: ['m-world'] },
        // tied by a namespace, by an id, and to a module that is no more
        { op: 'add', path: `/characters/${at}/modules`, value: ['world-ns', 'm-big', 'dead-module'] },
        // a sub model at an address that exists nowhere: the request the app builds for it is caught inside the test browser and never leaves it
        { op: 'add', path: '/aiModel', value: 'reverse_proxy' }, { op: 'add', path: '/subModel', value: 'reverse_proxy' },
        { op: 'add', path: '/forceReplaceUrl', value: 'https://model.invalid/v1/chat/completions' }, { op: 'add', path: '/proxyKey', value: 'test' },
        { op: 'add', path: '/proxyRequestModel', value: 'custom' }, { op: 'add', path: '/customProxyRequestModel', value: 'test-model' }, { op: 'add', path: '/useStreaming', value: false },
    ], serverHash(read.db));
    ok('three modules (two with picture files), a plugin with an update address and a bot tied to modules are put in for the test', patched.status === 200 && wrote.every(status => status === 200), `status ${patched.status} ${wrote.join()}`);
    const seeded = await db();
    const originals = Object.fromEntries(seeded.modules.map(module => [module.id, module]));
    const original = id => originals[id];

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    // some requests can be held back or failed on purpose (a slow or broken connection)
    const net = { failSizes: false, slowKeep: 0, modelFails: false, modelAnswer: '', sent: [] };
    await page.setRequestInterception(true);
    page.on('request', request => {
        const url = request.url();
        if (net.failSizes && url.includes('/api/bangju/addons/asset-sizes')) { request.respond({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'DOWN', message: '서버가 바쁩니다' }) }).catch(() => {}); return; }
        if (net.slowKeep && url.includes('/api/bangju/addons/keep')) { setTimeout(() => request.continue().catch(() => {}), net.slowKeep); return; }
        // the app hands a model request to the server here: what it would send is kept, and it is refused so that the app goes on to the direct path below
        if (request.method() === 'POST' && /\/api\/model-jobs$/.test(url)) {
            try { net.sent.push(JSON.parse(JSON.parse(request.postData()).body)); } catch (error) { net.sent.push({ unreadable: String(error) }); }
            request.respond({ status: 404, contentType: 'application/json', body: '{}' }).catch(() => {});
            return;
        }
        if (/\/proxy2$/.test(url)) {
            if (request.method() === 'POST' && net.sent.length === 0) { try { net.sent.push(JSON.parse(request.postData())); } catch (error) { net.sent.push({ unreadable: String(error) }); } }
            if (net.modelFails) request.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: '모델 서버가 고장났습니다' } }) }).catch(() => {});
            else request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: net.modelAnswer }, finish_reason: 'stop' }] }) }).catch(() => {});
            return;
        }
        request.continue().catch(() => {});
    });
    async function open() {
        await page.goto(`${base}/?easy`, { waitUntil: 'domcontentloaded' });
        const end = Date.now() + 90000;
        while (Date.now() < end) {
            if (await page.$('[data-easy-home]')) return true;
            if (await page.$('#alert-input')) { await page.type('#alert-input', 'test1234'); await page.keyboard.press('Enter'); await sleep(600); }
            await sleep(300);
        }
        return false;
    }
    // the app is shut (so that the data can be changed from outside, like another program would)
    async function shut() { await page.goto('about:blank'); await sleep(1500); }
    const press = selector => page.$eval(selector, item => item.click());
    const row = id => `[data-easy-module="${id}"]`;
    const asked = () => until(() => page.evaluate(() => { const box = document.querySelector('[role="alertdialog"], [role="dialog"]'); return box ? box.innerText.trim() : ''; }), 8000);
    const answer = pattern => page.evaluate(source => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find(button => new RegExp(source, 'i').test(button.textContent.trim()))?.click(), pattern.source);
    const answerYes = () => answer(/^(yes|예|네)$/);
    const answerNo = () => answer(/^(no|아니오|아니요)$/);
    const noQuestion = () => until(async () => !(await page.$('[role="alertdialog"], [role="dialog"]')), 6000);
    const listed = () => page.$$eval('[data-easy-module]', list => list.map(item => item.dataset.easyModule).join());
    const tabs = () => page.$$eval('[data-easy-addons-tab]', list => list.map(item => item.textContent.trim()).join(' | '));
    const keptButton = () => page.$eval('[data-easy-addons-kept-toggle]', item => item.textContent.replace(/\s+/g, ' ').trim());
    const keptRows = () => page.$$eval('[data-easy-kept-module]', list => list.map(item => `${item.dataset.easyKeptModule}:${item.dataset.easyKeptState}`).join());
    const keptText = id => page.$eval(`[data-easy-kept-module="${id}"]`, item => item.innerText.replace(/\s+/g, ' ').trim());
    const archive = async kind => (await api.get(`/api/bangju/addons?kind=${kind}`)).json.items;
    const record = async (kind, key) => (await api.get(`/api/bangju/addons/record?kind=${kind}&key=${key}`)).json.record;
    const openPanel = async () => { if (!(await page.$('[data-easy-addons]'))) { await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons]'), 6000); await sleep(400); } };
    const showKept = async on => { const now = await page.$eval('[data-easy-addons-kept-toggle]', item => item.getAttribute('aria-pressed') === 'true'); if (now !== on) { await press('[data-easy-addons-kept-toggle]'); await sleep(300); } };
    const pick = async ids => { for (const id of ids) { await page.$eval(`${row(id)} [data-easy-addon-box]`, item => item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0 }))); await sleep(120); } };
    async function archiveModules(ids) {
        await showKept(false);
        await pick(ids);
        await press('[data-easy-bulk="archive"]');
        const question = await asked();
        await answerYes();
        return question;
    }

    ok('the app opens in easy mode', await open());
    await sleep(800);
    await openPanel();
    ok('the panel lists the three modules, and its archive is empty', (await tabs()).startsWith('모듈 3') && (await listed()) === 'm-world,m-style,m-big' && (await keptButton()) === '보관함 0', `${await tabs()} / ${await listed()} / ${await keptButton()}`);

    // --- 그림 크기를 못 읽을 때: 까닭이 나오고, 글 크기와 순서는 그대로
    net.failSizes = true;
    await page.select('[data-easy-addons-order]', 'size');
    const trouble = await until(async () => { const item = await page.$('[data-easy-addons-picture-trouble]'); return item ? page.$eval('[data-easy-addons-picture-trouble]', node => node.textContent.trim()) : ''; }, 8000);
    const textOnly = await page.$eval(`${row('m-world')} [data-easy-addon-size]`, item => item.parentElement.textContent.replace(/\s+/g, ' ').trim());
    ok('when the sizes of the pictures cannot be read, the panel says so and why; the size of the text and the order stay', trouble.includes('그림 크기를 읽지 못했습니다') && trouble.includes('서버가 바쁩니다') && /^글 \d+(B|KB)$/.test(textOnly)
        && (await listed()).startsWith('m-world'), `${trouble} / ${textOnly}`);
    net.failSizes = false;
    await page.select('[data-easy-addons-order]', '');
    await press('[data-easy-addons-close]');
    await sleep(300);
    await openPanel();

    // --- 용량 정렬: 글 크기 옆에 그림 크기
    await page.select('[data-easy-addons-order]', 'size');
    const pictures = await until(async () => { const texts = await page.$$eval('[data-easy-module]', list => list.map(item => `${item.dataset.easyModule}=${item.querySelector('[data-easy-addon-pictures]')?.textContent.trim() ?? '?'}`)); return texts.every(text => !text.endsWith('=?')) ? texts.sort().join(' / ') : ''; }, 8000);
    const sizeLine = await page.$eval(`${row('m-world')} [data-easy-addon-size]`, item => item.parentElement.textContent.replace(/\s+/g, ' ').trim());
    await page.select('[data-easy-addons-order]', '');
    await sleep(250);
    ok('in order of size a module\'s row names the size of its text and, apart, of its picture files (asked of the server); a module without pictures says so',
        pictures === 'm-big=그림 3KB (2개) / m-style=그림 없음 / m-world=그림 1KB (1개)' && /^글 \d+(B|KB) · 그림 1KB \(1개\)$/.test(sizeLine), `${pictures} / ${sizeLine}`);

    // --- 보관함으로: 속은 서버에, 앱에는 껍데기
    const question = await archiveModules(['m-world', 'm-big']);
    const shelled = await until(async () => { const now = await db(); return now.modules.filter(module => module.bangjuKept).length === 2 ? now : null; }, 20000);
    ok('"보관함으로" asks first: it says what stays (a shell, the pictures, what is on and tied) and what leans on the modules',
        question.includes('모듈 2개를 보관함으로 옮깁니다') && question.includes('빈 모듈') && question.includes('그림 파일은 그 자리에 그대로') && question.includes('1개는 지금 "전체"로 켜져 있습니다') && question.includes('작품이 1개'), question);
    const shell = shelled && shelled.modules[0];
    ok('the module becomes a shell in its own place: who it is, its pictures, the agreed words, and the picture its text named; nothing of its inside',
        !!shell && shelled.modules.map(module => module.id).join() === 'm-world,m-style,m-big' && Object.keys(shell).sort().join() === 'assets,bangjuKept,description,id,name,namespace'
        && shell.id === 'm-world' && shell.name === '세계관 모듈' && shell.namespace === 'world-ns' && same(shell.assets, original('m-world').assets) && shell.description === NOTICE
        && same(shell.bangjuKept.refs, ['assets/in-text.png']) && shell.bangjuKept.at > 0 && Object.keys(shelled.modules[2]).sort().join() === 'assets,bangjuKept,description,id,name',
        shell ? JSON.stringify(shell).slice(0, 400) : 'no shell');
    ok('the module that was not picked, what is on, and what the bot is tied to are as they were', !!shelled && same(shelled.modules[1], original('m-style')) && shelled.enabledModules.join() === 'm-world'
        && shelled.characters[at].modules.join() === 'world-ns,m-big,dead-module');
    const keptNow = await archive('modules');
    const keptWorld = keptNow.find(item => item.id === 'm-world');
    const keptBig = keptNow.find(item => item.id === 'm-big');
    ok('the archive holds both records letter for letter', keptNow.length === 2 && !!keptWorld && !!keptBig && same(await record('modules', keptWorld.key), original('m-world')) && same(await record('modules', keptBig.key), original('m-big')),
        JSON.stringify(keptNow));
    await until(async () => (await listed()) === 'm-style', 6000);
    ok('the kept modules leave the list (and its count) and are counted on the archive button; nothing stays picked', (await tabs()).startsWith('모듈 1') && (await listed()) === 'm-style' && (await keptButton()) === '보관함 2'
        && !(await page.$('[data-easy-addons-bulk]')), `${await tabs()} / ${await listed()} / ${await keptButton()}`);

    // --- 보관함 목록
    await showKept(true);
    const worldRow = await keptText('m-world');
    const bigRow = await keptText('m-big');
    ok('the archive lists them (the one kept last first) with what is in them, and with what leans on them while they are kept', (await keptRows()) === 'm-big:shell,m-world:shell'
        && worldRow.includes('로어북 2 · 정규식 1 · 그림 1개 · 보관') && worldRow.includes('전체로 켜 둠') && bigRow.includes('로어북 1 · 그림 2개') && bigRow.includes('작품 1개에 묶임') && bigRow.includes('작동하지 않습니다'),
        `${await keptRows()} / ${worldRow} / ${bigRow}`);
    await press('[data-easy-addons-close]');
    await sleep(300);

    // --- 작품 화면: 보관 중인 모듈 알림, 없어진 모듈 흔적 지우기
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-work-card]')].find(card => card.textContent.includes('Bot 0001')).click());
    await until(() => page.$('[data-easy-detail]'), 8000);
    await sleep(400);
    const chip = () => page.$eval('[data-easy-work-modules]', item => item.textContent.replace(/\s+/g, ' ').trim());
    const chipBefore = await chip();
    const keptChip = await page.$eval('[data-easy-work-kept]', item => item.textContent.replace(/\s+/g, ' ').trim());
    ok('a work\'s page says which of its tied modules are kept (tied by id or by namespace) and that they do nothing; a kept module is not "gone"',
        chipBefore === '묶인 모듈 2개 (없어진 모듈 1개)' && keptChip === '보관 중인 모듈 2개 (작동 안 함)', `${chipBefore} / ${keptChip}`);
    await press('[data-easy-work-kept]');
    // (until the archive's list has come, a shell is shown as "being read", never as lost)
    const firstSight = await until(() => keptRows(), 6000);
    await until(async () => (await keptRows()) === 'm-big:shell,m-world:shell', 8000);
    ok('while the archive\'s list is on its way a shell is shown as being read (or already as kept), never as lost', /^(m-(world|big):(loading|shell),?)+$/.test(firstSight), firstSight);
    ok('pressing it opens the panel on the archive of modules', (await keptRows()) === 'm-big:shell,m-world:shell' && (await page.$eval('[data-easy-addons-kept-toggle]', item => item.getAttribute('aria-pressed'))) === 'true');
    await press('[data-easy-work-clear-gone]');
    const clearAsk = await asked();
    await answerYes();
    const cleared = await until(async () => { const now = await db(); return now.characters[at].modules.length === 2 ? now : null; }, 15000);
    ok('"없어진 모듈 흔적 지우기" asks first, then takes out only the tie to the module that is no more (saved on the server); ties to kept modules stay',
        clearAsk.includes('모듈 1개의 흔적') && clearAsk.includes('보관함에 있는 모듈은 해당하지 않습니다') && !!cleared && cleared.characters[at].modules.join() === 'world-ns,m-big', clearAsk);
    await sleep(300);
    ok('the work\'s page then counts no gone module and the button is not there any more', (await chip()) === '묶인 모듈 2개' && !(await page.$('[data-easy-work-clear-gone]')), await chip());

    // --- 불러오기: 껍데기 자리에 그대로
    await press('[data-easy-kept-module="m-world"] [data-easy-kept-restore]');
    const restored = await until(async () => { const now = await db(); return !now.modules[0].bangjuKept ? now : null; }, 20000);
    const leftKept = await until(async () => { const list = await archive('modules'); return list.length === 1 ? list : null; }, 10000);
    ok('"불러오기" puts the record back into the shell\'s place letter for letter (no question for an untouched shell); what is on and tied never changed', !!restored && same(restored.modules[0], original('m-world'))
        && restored.modules.map(module => module.id).join() === 'm-world,m-style,m-big' && restored.enabledModules.join() === 'm-world' && restored.characters[at].modules.join() === 'world-ns,m-big',
        restored ? JSON.stringify(restored.modules[0]).slice(0, 300) : 'not restored');
    ok('only after that the archive lets go of it; the other kept module stays', !!leftKept && leftKept[0].id === 'm-big' && (await until(async () => (await keptRows()) === 'm-big:shell', 6000)), JSON.stringify(leftKept));
    await showKept(false);
    ok('it is back in the list', (await listed()) === 'm-world,m-style' && (await tabs()).startsWith('모듈 2'), `${await listed()} / ${await tabs()}`);

    // --- 껍데기가 바뀌었을 때: 다른 화면에서 껍데기에 내용을 넣었다
    await shut();
    await outside();
    const beforeChange = await db();
    const changedShell = { ...beforeChange.modules[2], lorebook: [lore('새', '껍데기에 넣은 새 내용')] };
    const change = await api.patchDb([{ op: 'replace', path: '/modules/2', value: changedShell }], serverHash(beforeChange));
    ok('the app opens again after the shell was given content from outside', change.status === 200 && await open(), `status ${change.status}`);
    await sleep(600);
    await openPanel();
    await showKept(true);
    ok('the archive says that the shell has content', (await keptRows()) === 'm-big:changed' && (await keptText('m-big')).includes('덮어쓸지 묻습니다'), `${await keptRows()} / ${await keptText('m-big')}`);
    await press('[data-easy-kept-module="m-big"] [data-easy-kept-restore]');
    const changedAsk = await asked();
    await answerNo();
    await noQuestion();
    await sleep(800);
    const afterNo = await db();
    ok('bringing it back asks first; answering no changes nothing (the app keeps what it has, the archive keeps its record)', changedAsk.includes('보관한 뒤에 바뀌었습니다') && changedAsk.includes('덮어씁니다')
        && same(afterNo.modules[2], changedShell) && (await archive('modules')).length === 1, changedAsk);
    await press('[data-easy-kept-module="m-big"] [data-easy-kept-restore]');
    await asked();
    await answerYes();
    const overwritten = await until(async () => { const now = await db(); return !now.modules[2].bangjuKept ? now : null; }, 20000);
    ok('answering yes writes the kept record over it, letter for letter, and the archive lets go of it', !!overwritten && same(overwritten.modules[2], original('m-big'))
        && (await until(async () => (await archive('modules')).length === 0, 10000)), overwritten ? JSON.stringify(overwritten.modules[2]).slice(0, 200) : 'not restored');

    // --- 껍데기가 지워졌을 때
    await showKept(false);
    await archiveModules(['m-style']);
    await until(async () => (await db()).modules[1].bangjuKept, 20000);
    await until(async () => (await archive('modules')).length === 1, 10000);
    await shut();
    await outside();
    const beforeGone = await db();
    const removal = await api.patchDb([{ op: 'remove', path: '/modules/1' }], serverHash(beforeGone));
    ok('the app opens again after the shell was deleted from outside', removal.status === 200 && await open(), `status ${removal.status}`);
    await sleep(600);
    await openPanel();
    await showKept(true);
    ok('the archive says that the shell is gone', (await keptRows()) === 'm-style:gone' && (await keptText('m-style')).includes('빈 모듈이 없습니다'), `${await keptRows()}`);
    await press('[data-easy-kept-module="m-style"] [data-easy-kept-restore]');
    const goneAsk = await asked();
    await answerYes();
    const readded = await until(async () => { const now = await db(); return now.modules.length === 3 ? now : null; }, 20000);
    ok('bringing it back asks first, then puts the record at the end of the list, letter for letter', goneAsk.includes('빈 모듈이 없습니다') && goneAsk.includes('맨 뒤에 새로') && !!readded
        && readded.modules.map(module => module.id).join() === 'm-world,m-big,m-style' && same(readded.modules[2], original('m-style')) && (await until(async () => (await archive('modules')).length === 0, 10000)), goneAsk);

    // --- 영구 삭제: 보관함의 기록과 앱의 껍데기를 같이
    await showKept(false);
    await archiveModules(['m-style']);
    await until(async () => (await archive('modules')).length === 1, 10000);
    await showKept(true);
    await until(() => page.$('[data-easy-kept-module="m-style"]'), 6000);
    await press('[data-easy-kept-module="m-style"] [data-easy-kept-purge]');
    const purgeAsk = await asked();
    await answerYes();
    const purged = await until(async () => { const now = await db(); return now.modules.length === 2 ? now : null; }, 20000);
    ok('"영구 삭제" asks first and then both the kept record and the shell in the app are gone; the other modules stay', purgeAsk.includes('영구히 지웁니다') && purgeAsk.includes('빈 모듈도 같이 지웁니다') && !!purged
        && purged.modules.map(module => module.id).join() === 'm-world,m-big' && (await archive('modules')).length === 0 && (await until(async () => (await keptRows()) === '', 6000)) !== false, purgeAsk);

    // --- 모듈 수정(옆 창 안에서, g47): 앱의 편집 화면 그대로, 고치는 대로 저장
    await showKept(false);
    await press(`${row('m-big')} [data-easy-module-open]`);
    await sleep(250);
    await press('[data-easy-module-edit-open]');
    await until(() => page.$('[data-easy-module-edit]'), 8000);
    await sleep(400);
    const editTitle = await page.$eval('[data-easy-module-edit-title]', item => item.textContent.trim());
    const fields = await page.$$eval('[data-easy-module-edit] input[type="text"], [data-easy-module-edit] textarea', list => list.map(item => item.value));
    // the first two fields of the app's editor are the name and the description
    const inputs = await page.$$('[data-easy-module-edit] input[type="text"], [data-easy-module-edit] textarea');
    const retype = async (field, text) => { await field.focus(); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control'); if (text) await page.keyboard.type(text); else await page.keyboard.press('Backspace'); };
    await retype(inputs[0], '그림 많은 모듈 (고침)');
    await inputs[1].click();
    await page.keyboard.type('직접 적은 소개글');
    const edited = await until(async () => { const now = await db(); const module = now.modules.find(item => item.id === 'm-big'); return module.name === '그림 많은 모듈 (고침)' && module.description === '직접 적은 소개글' ? module : null; }, 20000);
    ok('"수정" opens the app\'s own module editor in the panel with the module\'s name and description; what is typed is saved on the server as it is typed, and nothing else of the module changes',
        editTitle === '모듈 수정: 그림 많은 모듈' && fields[0] === '그림 많은 모듈' && fields[1] === '' && !!edited && ['id', 'lorebook', 'regex', 'trigger', 'assets', 'customModuleToggle'].every(key => same(edited[key], original('m-big')[key])),
        `${editTitle} / ${JSON.stringify(fields.slice(0, 2))} / ${edited ? 'saved; other fields that differ: ' + [...new Set([...Object.keys(edited), ...Object.keys(original('m-big'))])].filter(key => !same(edited[key], original('m-big')[key])).map(key => `${key}=${JSON.stringify(edited[key])}`).join(' ') : 'not saved'}`);
    await page.keyboard.press('Escape');
    const popupShut = await until(async () => !(await page.$('[data-easy-module-edit]')), 6000);
    await sleep(300);
    ok('Esc goes back to the list: the panel stays open, and the row shows the new name', popupShut && !!(await page.$('[data-easy-addons]'))
        && (await page.$eval(`${row('m-big')}`, item => item.textContent)).includes('그림 많은 모듈 (고침)'));
    // (put back as it was, the same way, so that the rest of the checks see the module they know)
    await press('[data-easy-module-edit-open]');
    await until(() => page.$('[data-easy-module-edit]'), 8000);
    await sleep(300);
    const again = await page.$$('[data-easy-module-edit] input[type="text"], [data-easy-module-edit] textarea');
    await retype(again[0], '그림 많은 모듈');
    await retype(again[1], '');
    // (the app's editor itself writes "hideIcon: false" into a module that had no such field — its checkbox; that is the app's doing, here as in its own screen)
    const asEdited = { ...original('m-big'), hideIcon: false };
    await until(async () => same((await db()).modules.find(item => item.id === 'm-big'), asEdited), 20000);
    await page.keyboard.press('Escape');
    await until(async () => !(await page.$('[data-easy-module-edit]')), 6000);
    ok('the module is as it was again after typing the old name and emptying the description (but for the one field the app\'s editor writes by itself)', same((await db()).modules.find(item => item.id === 'm-big'), asEdited));
    originals['m-big'] = asEdited;

    // --- AI 소개글: 모델에 가는 글, 답을 보여 주기만 하기, 설명 칸에 넣기
    const PROMPT = '아래는 캐릭터 챗봇 프로그램에서 쓰는 "모듈"(여러 봇에 덧붙여 쓰는 설정 묶음)의 내용 일부입니다. 이 모듈이 무엇을 하는지 한국어로 2~3문장의 소개글을 써 주세요.\n- 내용에 있는 것만 씁니다. 없는 내용을 지어내지 않습니다.\n- 무엇에 쓰는 모듈인지(세계관, 문체, 상태창, 그림 묶음 등)와 눈에 띄는 특징을 적습니다.\n- 인사말, 머리말, 따옴표, 목록 기호 없이 소개글만 출력합니다.';
    await press(`${row('m-world')} [data-easy-module-open]`);
    await sleep(250);
    // "AI 소개글" only opens the box. Which model: the user chooses it there. Nothing goes out before "시작" — and "시작" cannot be pressed while no model is chosen.
    net.sent = [];
    await press(`[data-easy-module-more] [data-easy-module-intro]`);
    await until(() => page.$('[data-easy-module-intro-box] [data-easy-module-intro-start]'), 10000);
    await sleep(1000);
    const ready = { start: await page.$eval('[data-easy-module-intro-start]', item => item.disabled), note: await page.$eval('[data-easy-module-intro-start-note]', node => node.textContent.trim()),
        sending: await page.$eval('[data-easy-module-intro-sending]', node => node.textContent.replace(/\s+/g, ' ').trim()), picker: Boolean(await page.$('[data-easy-module-intro-box] [data-easy-helper-model="here"] [data-easy-helper-select]')) };
    await press('[data-easy-module-intro-start]');
    await sleep(800);
    ok('"AI 소개글" opens a box and sends nothing; while no model is chosen for the AI helper "시작" cannot be pressed and the box says to choose one — with the choice right there', ready.start === true && ready.picker
        && ready.note === '위에서 모델을 골라야 시작할 수 있습니다.' && ready.sending === '보내는 것: 모듈 이름, 로어북 항목의 이름들과 내용의 앞부분(합쳐서 6,000자까지), 정규식과 트리거의 개수.'
        && net.sent.length === 0 && !(await page.$('[data-easy-module-intro-error]')) && !(await page.$('[data-easy-module-intro-text]')), `${JSON.stringify(ready)} / sent ${net.sent.length}`);
    await page.select('[data-easy-module-intro-box] [data-easy-helper-select]', '@legacy');
    await sleep(800);
    ok('choosing a model sends nothing either; then "시작" can be pressed', net.sent.length === 0 && (await page.$eval('[data-easy-module-intro-start]', item => item.disabled)) === false, `sent ${net.sent.length}`);
    net.modelFails = true;
    net.sent = [];
    await press('[data-easy-module-intro-start]');
    const introError = await until(async () => { const item = await page.$('[data-easy-module-intro-error]'); const words = item ? await page.$eval('[data-easy-module-intro-error]', node => node.textContent.trim()) : ''; return words && !words.includes('고르지 않았습니다') ? words : ''; }, 30000);
    ok('when the model fails, the row says that no introduction came and why, and the module is untouched', introError.startsWith('소개글을 받지 못했습니다:') && same((await db()).modules.find(item => item.id === 'm-world'), original('m-world')), introError.slice(0, 200));
    net.modelFails = false;
    net.modelAnswer = '  숲과 탑이 나오는 세계관 모듈입니다. 로어북 두 항목으로 배경을 알려 줍니다.\n';
    net.sent = [];
    await press('[data-easy-module-intro-again]');
    const introText = await until(async () => { const item = await page.$('[data-easy-module-intro-text]'); return item ? page.$eval('[data-easy-module-intro-text]', node => node.textContent) : ''; }, 30000);
    const messages = (net.sent[0] && net.sent[0].messages) || [];
    const system = messages.filter(message => message.role === 'system').map(message => message.content).join('\n');
    const user = messages.filter(message => message.role === 'user').map(message => message.content).join('\n');
    ok('what goes to the sub model is the approved instruction and the part of the module (name, counts, entry names, the beginning of the content) — not its description, scripts or pictures',
        messages.length === 2 && system === PROMPT && user === '모듈 이름: 세계관 모듈\n정규식 1개, 트리거 0개\n로어북 항목 2개의 이름: 숲, 탑\n내용의 앞부분:\n[숲]\n깊은 숲 <img src="assets/in-text.png">\n[탑]\n높은 탑'
        && !JSON.stringify(net.sent[0]).includes('숲과 탑의 세계.') && !JSON.stringify(net.sent[0]).includes('editdisplay') && !JSON.stringify(net.sent[0]).includes('forest.png'), JSON.stringify(net.sent[0]).slice(0, 700));
    ok('the answer is shown (without the blanks around it) and nothing is changed yet', introText === '숲과 탑이 나오는 세계관 모듈입니다. 로어북 두 항목으로 배경을 알려 줍니다.' && same((await db()).modules.find(item => item.id === 'm-world'), original('m-world')), introText);
    await press('[data-easy-module-intro-use]');
    const introAsk = await asked();
    await answerYes();
    const introduced = await until(async () => { const module = (await db()).modules.find(item => item.id === 'm-world'); return module.description === introText ? module : null; }, 20000);
    ok('"설명 칸에 넣기" asks first (the module has a description already), then only the description changes (saved on the server); the row shows it',
        introAsk.includes('지금 설명을 AI가 쓴 소개글로 바꿉니다') && introAsk.includes('숲과 탑의 세계.') && !!introduced && same(introduced, { ...original('m-world'), description: introText })
        && (await page.$eval('[data-easy-module-description]', item => item.textContent.trim())) === introText && !(await page.$('[data-easy-module-intro-box]')), introAsk);
    originals['m-world'] = { ...original('m-world'), description: introText };
    await press(`${row('m-world')} [data-easy-module-open]`);
    await sleep(200);

    // --- 옮기는 동안의 진행 표시와 멈추기 (보관함으로 보내는 요청을 일부러 늦춘다)
    net.slowKeep = 1500;
    await pick(['m-world', 'm-big']);
    await press('[data-easy-bulk="archive"]');
    await asked();
    await answerYes();
    const movingText = await until(async () => { const item = await page.$('[data-easy-moving-text]'); return item ? page.$eval('[data-easy-moving-text]', node => node.textContent.trim()) : ''; }, 8000);
    await press('[data-easy-bulk="stop"]');
    const stopLabel = await page.$eval('[data-easy-bulk="stop"]', item => item.textContent.trim());
    await until(async () => !(await page.$('[data-easy-addons-moving]')), 20000);
    net.slowKeep = 0;
    const halfway = await until(async () => { const now = await db(); return now.modules.filter(module => module.bangjuKept).length === 1 ? now : null; }, 20000);
    const halfKept = await archive('modules');
    ok('while modules move to the archive the panel shows how far it is, and "멈추기" stops after the one in hand: that one is moved, the next is not started',
        /^0 \/ 2/.test(movingText) && stopLabel === '멈추는 중' && !!halfway && halfKept.length === 1 && halfway.modules.filter(module => !module.bangjuKept).length === 1
        && same(halfway.modules.find(module => !module.bangjuKept), original(halfway.modules.find(module => !module.bangjuKept).id)), `${movingText} / ${stopLabel} / kept ${halfKept.map(item => item.id).join()}`);
    // (the one that was moved is brought back, so that the rest of the checks start from two whole modules)
    await showKept(true);
    await until(() => page.$('[data-easy-kept-restore]'), 6000);
    await press('[data-easy-kept-restore]');
    await until(async () => (await db()).modules.every(module => !module.bangjuKept), 20000);
    await until(async () => (await archive('modules')).length === 0, 10000);

    // --- 플러그인: 업데이트하면 그 전 버전 하나가 보관되고, 되돌릴 수 있다
    await press('[data-easy-addons-tab="plugins"]');
    await sleep(300);
    await press('[data-easy-plugin="test-plugin-a"] [data-easy-plugin-open]');
    await sleep(250);
    await press('[data-easy-plugin-check]');
    await until(() => page.$('[data-easy-plugin-update]'), 10000);
    const nothingKeptYet = !(await page.$('[data-easy-plugin-previous]')) && (await archive('plugin-previous')).length === 0;
    await press('[data-easy-plugin-update]');
    // (the app may ask about the new code before it takes it)
    const updated = await until(async () => { await answerYes(); const now = await db(); return now.plugins[0].versionOfPlugin === '9.9.9' ? now : null; }, 30000);
    const previousKept = await until(async () => { const list = await archive('plugin-previous'); return list.length === 1 ? list : null; }, 15000);
    const previousRecord = previousKept ? await record('plugin-previous', previousKept[0].key) : null;
    ok('updating a plugin keeps the version from before it, once, letter for letter (code, settings, state)', nothingKeptYet && !!updated && updated.plugins[0].script.includes('new one') && !!previousKept
        && previousKept[0].versionOfPlugin === '1.2.0' && same(previousRecord, seeded.plugins[0]), JSON.stringify(previousKept));
    const rollbackButton = await until(async () => { const item = await page.$('[data-easy-plugin-rollback]'); return item ? page.$eval('[data-easy-plugin-rollback]', node => node.textContent.replace(/\s+/g, ' ').trim()) : ''; }, 8000);
    await press('[data-easy-plugin-rollback]');
    const rollbackAsk = await asked();
    await answerYes();
    const rolled = await until(async () => { const now = await db(); return now.plugins[0].versionOfPlugin === '1.2.0' ? now : null; }, 20000);
    ok('the plugin\'s row offers to go back to that version; it asks first and then the plugin is as it was before the update, and the kept copy is let go of',
        rollbackButton === '이전 버전 v1.2.0(으)로 되돌리기' && rollbackAsk.includes('v9.9.9 → v1.2.0') && rollbackAsk.includes('지금 버전은 남지 않습니다') && !!rolled && same(rolled.plugins[0], seeded.plugins[0])
        && (await until(async () => (await archive('plugin-previous')).length === 0, 10000)) && (await until(async () => !(await page.$('[data-easy-plugin-previous]')), 6000)), `${rollbackButton} / ${rollbackAsk}`);

    // --- 끝으로: 앱이 만든 껍데기가 실제 서버의 "안 쓰는 파일 정리"에서 그림을 지키는지
    await press('[data-easy-addons-tab="modules"]');
    await sleep(300);
    await archiveModules(['m-world']);
    await until(async () => (await db()).modules[0].bangjuKept, 20000);
    await until(async () => (await archive('modules')).length === 1, 10000);
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await shut();
    await outside();
    const has = async key => (await api.asset(key)).status === 200;
    const cleanup = await api.post('/api/db/orphans/cleanup', {});
    const left = [await has('assets/forest.png'), await has('assets/in-text.png'), await has('assets/tower.webp'), await has('assets/castle.png'), await has('assets/lonely.png')];
    ok('the server\'s cleanup of unused files leaves every picture of the kept module (the one in its list and the one only its text named) and of the whole module, and deletes only the picture nothing names',
        cleanup.status === 200 && cleanup.json.ok === true && left.join() === 'true,true,true,true,false', `${cleanup.text} / ${left.join()}`);
    const last = await db();
    ok('at the end the app holds the kept module as a shell and the other module whole, and the archive holds the kept record', !!last.modules[0].bangjuKept && same(last.modules[1], original('m-big'))
        && same(await record('modules', (await archive('modules'))[0].key), original('m-world')));

    await browser.close();
    updates.close();
})().catch(error => { console.error('CRASH', error); process.exit(1); });
