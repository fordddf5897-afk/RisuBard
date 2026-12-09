'use strict';
// 크롬 확장 "방주 그림 찾기"(extension/bangju-finder) — 실제 브라우저에 확장을 실어서, 가짜 사이트의 그림을 골라 방주 보관함의 찾기 창에 넣는다.
//   · 확장 버튼 → 그 탭에 고르는 줄이 뜨는지. 그림을 누르면 골라지고(링크가 걸린 그림을 눌러도 페이지가 넘어가지 않는지), 다시 누르면 풀리는지
//   · "이 페이지 전부"가 아이콘과 깨진 그림은 빼고 고르는지, "모두 풀기"
//   · "방주에서 찾기": 그림을 이 브라우저가 직접 받아(사이트의 로그인 쿠키를 실어서 — 쿠키가 없으면 403을 주는 그림으로 확인),
//     열려 있는 보관함 화면에 여러 장을 한 번에 넣고, 찾기 창이 그 수만큼의 그림으로 열리는지. 받지 못한 그림(주소가 끝난 그림, 404)은 그렇다고 적히는지
//   · 작은 그림이 원본 파일로 이어져 있으면 원본을 받는지("링크된 원본 우선"), 끄면 보이는 그림을 받는지
//   · 누구에게나 열린 그림 서버(CORS *)는 허용 없이 받는지. 닫힌 그림 서버는 받지 않고, 허용을 묻는 작은 창을 띄우고 그렇다고 적는지
//   · 보관함 화면이 열려 있지 않으면 새 탭으로 열고, 들어갈 때까지 기다렸다가 넣는지
//   · 같은 기계의 다른 포트에 열린 보관함(시험용 사본)에는 넣지 않는지
//   · 방주 주소가 없으면 설정 화면을 열고 그렇다고 적는지. 설정 화면이 틀린 주소를 저장하지 않는지
//   · 확장 버튼을 다시 누르면 고르는 줄이 사라지고 페이지에 남는 것이 없는지
// 허용을 묻는 브라우저의 창은 시험에서 누를 수 없다. 그래서 시험은 확장의 사본에 127.0.0.1에 대한 허용을 미리 적어 넣고 돈다
// (그림 서버 허용은 이름이 다른 localhost로 본다). 허용 창에서 "허용"을 누른 뒤의 일은 사람이 확인한다.
// 확장을 실을 수 있는 브라우저(Chrome for Testing, Chromium)가 있어야 해서 run-all.sh에는 넣지 않았다. 따로 돌린다:
//   node page-extension.cjs <base> [가짜 사이트 포트] [둘째 방주의 base]   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const http = require('node:http');
const puppeteer = require('puppeteer-core');
const { pattern } = require('./pictures.cjs');
const [base, sitePort = '7996', otherBase = ''] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(200); } }

(async () => {
    // --- 확장의 사본(시험용 허용을 적어 넣음)
    const source = path.join(__dirname, '..', '..', 'extension', 'bangju-finder');
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-ext-'));
    for (const name of fs.readdirSync(source)) fs.copyFileSync(path.join(source, name), path.join(copy, name));
    const manifest = JSON.parse(fs.readFileSync(path.join(copy, 'manifest.json'), 'utf8'));
    ok('the extension asks for no site at install: only the pressed tab, scripting and its own storage', JSON.stringify(manifest.permissions) === '["activeTab","scripting","storage"]' && !manifest.host_permissions && !manifest.content_scripts, JSON.stringify(manifest.permissions));
    manifest.host_permissions = ['http://127.0.0.1/*'];
    fs.writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(manifest));

    // --- 가짜 사이트: 127.0.0.1(사이트 자신)과 localhost(그림 전용 서버 노릇)로 같은 포트를 듣는다
    const pictures = {
        '/thumb/one.png': await pattern(11, 160, 160), '/full/one.png': await pattern(11, 640, 640),
        '/member/two.png': await pattern(12, 300, 300), '/pic/three.png': await pattern(13, 300, 300),
        '/open/four.png': await pattern(14, 300, 300), '/closed/five.png': await pattern(15, 300, 300), '/pic/icon.png': await pattern(16, 24, 24),
        '/gone/six.png': await pattern(17, 300, 300),
    };
    const hits = {};
    const site = http.createServer((request, response) => {
        const url = new URL(request.url, 'http://x');
        const who = request.headers['sec-fetch-dest'] === 'image' ? 'page' : 'other';
        hits[url.pathname] = hits[url.pathname] || { page: 0, other: 0 };
        hits[url.pathname][who]++;
        if (url.pathname === '/page.html') {
            response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'member=1; Path=/' });
            response.end(`<!doctype html><meta charset="utf-8"><title>가짜 커뮤</title><body style="margin:20px;background:#fff">
                <a href="/full/one.png" id="a1"><img id="one" src="/thumb/one.png" width="160" height="160"></a>
                <img id="two" src="/member/two.png" width="220" height="220">
                <a href="/post/3" id="a3"><img id="three" src="/pic/three.png" width="200" height="200"></a>
                <img id="four" src="http://localhost:${sitePort}/open/four.png" width="200" height="200">
                <img id="five" src="http://localhost:${sitePort}/closed/five.png" width="200" height="200">
                <img id="icon" src="/pic/icon.png" width="24" height="24">
                <img id="missing" src="/pic/missing.png" width="200" height="200" alt="x">
                <img id="gone" src="/gone/six.png" width="200" height="200">
                <p style="height:300px">글</p></body>`);
            return;
        }
        const bytes = pictures[url.pathname];
        // a picture whose address works only while the page shows it (a link that has run out): anyone else gets 404
        if (!bytes || (url.pathname.startsWith('/gone/') && who !== 'page')) { response.writeHead(404); response.end('no'); return; }
        // the member's picture is given only to a signed-in visitor (the cookie)
        if (url.pathname.startsWith('/member/') && !/member=1/.test(request.headers.cookie || '')) { response.writeHead(403); response.end('members only'); return; }
        const headers = { 'content-type': 'image/png', 'content-length': bytes.length };
        if (url.pathname.startsWith('/open/')) headers['access-control-allow-origin'] = '*';
        response.writeHead(200, headers);
        response.end(bytes);
    });
    await new Promise(resolve => site.listen(Number(sitePort), resolve));
    const siteUrl = `http://127.0.0.1:${sitePort}`;

    let browser;
    try {
        browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', enableExtensions: [copy], args: ['--no-sandbox', '--disable-gpu'] });
    } catch (error) { console.log('TEST CRASHED could not start a browser with the extension: ' + error.message); process.exit(1); }
    const workerTarget = await browser.waitForTarget(target => target.type() === 'service_worker' && target.url().endsWith('background.js'), { timeout: 15000 }).catch(() => null);
    if (!workerTarget) { console.log('TEST CRASHED this browser did not load the extension (it needs Chrome for Testing or Chromium)'); await browser.close(); site.close(); process.exit(1); }
    const worker = await workerTarget.worker();
    const extensionId = new URL(workerTarget.url()).host;
    const errors = [];

    // --- 보관함 화면(들어가 둔다)
    const openArchive = async (from, target) => {
        await target.goto(`${from}/bangju/archive`, { waitUntil: 'domcontentloaded' });
        await enter(target);
    };
    const enter = async target => {
        await until(() => target.evaluate(() => Boolean(document.getElementById('password'))), 10000);
        if (await target.$eval('#password', box => box.getClientRects().length > 0).catch(() => false)) { await target.type('#password', 'test1234'); await target.click('#loginButton'); }
        await target.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    };
    const archive = await browser.newPage();
    archive.on('pageerror', error => errors.push('archive: ' + String(error).slice(0, 160)));
    await archive.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await openArchive(base, archive);
    const heads = target => target.$$eval('#lookList .look-head', items => items.map(item => item.textContent.replace(/\s+/g, ' ').trim()));
    const lookOpen = target => target.evaluate(() => document.getElementById('lookDialog').open);
    const closeLook = async target => { if (await lookOpen(target)) { await target.$eval('#lookCancel', button => button.click()); await sleep(300); } };

    // --- 가짜 사이트의 페이지
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push('site: ' + String(error).slice(0, 160)));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await page.goto(`${siteUrl}/page.html`, { waitUntil: 'load' });
    await sleep(300);
    // The extension's button: its own listener is called with the tab, as the browser does when the button is pressed.
    const pressAction = () => worker.evaluate(async address => { const [tab] = await chrome.tabs.query({ url: address }); chrome.action.onClicked.dispatch(tab); }, `${siteUrl}/page.html`);
    const bar = id => page.evaluate(name => { const host = document.getElementById('bangju-picker-host'); const item = host && host.shadowRoot.getElementById(name); return item ? { text: item.textContent.replace(/\s+/g, ' ').trim(), disabled: Boolean(item.disabled), hidden: Boolean(item.hidden) } : null; }, id);
    const pressBar = id => page.evaluate(name => document.getElementById('bangju-picker-host').shadowRoot.getElementById(name).click(), id);
    const pickedIds = () => page.$$eval('img.bangju-picked', list => list.map(image => image.id).join());
    const clickImage = async id => { const at = await page.$eval('#' + id, image => { const box = image.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; }); await page.mouse.click(at.x, at.y); await sleep(120); };
    const noteDone = (word, ms = 30000) => until(async () => { const note = await bar('note'); return note && note.text.includes(word) ? note.text : ''; }, ms);

    // --- 방주 주소가 아직 없을 때
    await pressAction();
    await until(() => page.$('#bangju-picker-host'), 8000);
    const first = { count: await bar('count'), send: await bar('send') };
    ok('pressing the extension\'s button puts the picking bar on that page; nothing is picked and "방주에서 찾기" cannot be pressed yet', !!first.count && first.count.text === '그림을 눌러 고르세요' && first.send.disabled, JSON.stringify(first));
    await clickImage('three');
    const pagesBefore = (await browser.pages()).length;
    await pressBar('send');
    const noBase = await noteDone('방주 주소가 아직 없습니다');
    const optionsPage = await until(async () => (await browser.pages()).find(item => item.url().startsWith(`chrome-extension://${extensionId}/options.html`)), 8000);
    ok('without the address of 방주 nothing is sent: the bar says so and the settings page opens', !!noBase && !!optionsPage && (await browser.pages()).length === pagesBefore + 1 && !(await lookOpen(archive)), noBase);
    // the settings page refuses what is not an address (before it would ask for a permission)
    await optionsPage.type('#base', 'abc');
    await optionsPage.click('#save');
    await sleep(300);
    const refused = await optionsPage.$eval('#state', item => item.textContent);
    ok('the settings page does not save what is not an address', refused.includes('주소를 읽을 수 없습니다') && !(await worker.evaluate(async () => (await chrome.storage.local.get('bangjuBase')).bangjuBase)), refused);
    await optionsPage.close();
    await worker.evaluate(address => chrome.storage.local.set({ bangjuBase: address }), base);
    await page.bringToFront();

    // --- 고르기
    ok('a picked picture wears the mark, and the count says so', (await pickedIds()) === 'three' && (await bar('count')).text === '1장 고름' && !(await bar('send')).disabled);
    await clickImage('one');
    ok('pressing a picture that is a link picks it and does not leave the page', page.url() === `${siteUrl}/page.html` && (await pickedIds()) === 'one,three');
    await clickImage('three');
    ok('pressing a picked picture again takes it out', (await pickedIds()) === 'one' && (await bar('count')).text === '1장 고름');
    await pressBar('all');
    await sleep(200);
    ok('"이 페이지 전부" picks the pictures of some size, and leaves the icon and the broken picture', (await pickedIds()) === 'one,two,three,four,five,gone' && (await bar('count')).text === '6장 고름', await pickedIds());
    await pressBar('none');
    await sleep(150);
    ok('"모두 풀기" clears the choice', (await pickedIds()) === '' && (await bar('send')).disabled);

    // --- 보내기: 원본 링크, 로그인 쿠키, 열린 그림 서버, 받지 못한 그림
    for (const id of ['one', 'two', 'three', 'four', 'gone']) await clickImage(id);
    const hitsBefore = JSON.parse(JSON.stringify(hits));
    await pressBar('send');
    const sent = await noteDone('보관함 화면에 4장을 넣었습니다');
    const got = await until(async () => ((await lookOpen(archive)) && (await heads(archive)).length === 4 ? heads(archive) : null), 20000);
    ok('"방주에서 찾기" puts the pictures into the open archive page at once: the look window opens with one heading for each, in the order picked', !!got && ['one.png', 'two.png', 'three.png', 'four.png'].every((name, at) => got[at].includes(name)), JSON.stringify(got));
    ok('the bar says how many went in, and names the one that could not be fetched with the reason', !!sent && sent.includes('받지 못한 것 1장') && sent.includes('six.png') && sent.includes('404'), sent || JSON.stringify(await bar('note')));
    ok('a small picture that links to its original file is fetched as the original, not as the small one', (hits['/full/one.png'] || {}).other === 1 && hits['/thumb/one.png'].other === (hitsBefore['/thumb/one.png'] || { other: 0 }).other, JSON.stringify({ full: hits['/full/one.png'], thumb: hits['/thumb/one.png'] }));
    ok('the browser fetches with the site\'s sign-in: a picture that only a signed-in visitor gets was fetched', !!got && got.some(text => text.includes('two.png')) && hits['/member/two.png'].other === 1, JSON.stringify(hits['/member/two.png']));
    ok('a picture server that is open to everyone is read without asking for a permission', !!got && got.some(text => text.includes('four.png')) && !(await browser.targets()).some(target => target.url().includes('permit.html')));
    ok('after a send the choice is cleared, and the archive page is the tab in front', (await pickedIds()) === '' && await archive.evaluate(() => document.visibilityState === 'visible'));
    const bytesInLook = await archive.evaluate(() => document.querySelectorAll('#lookList .look-head').length);
    ok('the archive page itself was not changed by this (no error on it, its list is still there)', bytesInLook === 4 && (await archive.$$eval('#list .row, #list .tile', list => list.length)) > 0);
    await closeLook(archive);

    // --- 보이는 그림 그대로 받기
    await page.bringToFront();
    await page.evaluate(() => { document.getElementById('bangju-picker-host').shadowRoot.getElementById('original').click(); });
    await clickImage('one');
    await pressBar('send');
    await noteDone('보관함 화면에 1장을 넣었습니다');
    await until(async () => (await lookOpen(archive)) && (await heads(archive)).length === 1, 15000);
    ok('with "링크된 원본 우선" off, the picture as shown is fetched', hits['/thumb/one.png'].other === (hitsBefore['/thumb/one.png'] || { other: 0 }).other + 1 && hits['/full/one.png'].other === 1, JSON.stringify({ full: hits['/full/one.png'], thumb: hits['/thumb/one.png'] }));
    await closeLook(archive);

    // --- 닫힌 그림 서버: 허용을 묻는다
    await page.bringToFront();
    await clickImage('five');
    await pressBar('send');
    const needs = await noteDone('허용이 한 번 필요합니다');
    const permit = await until(async () => (await browser.pages()).find(item => item.url().includes('permit.html')) || (await browser.targets()).find(target => target.url().includes('permit.html')), 8000);
    const permitPage = permit && (permit.url && typeof permit.goto === 'function' ? permit : await permit.page());
    const asked = permitPage ? await permitPage.$$eval('#hosts li', list => list.map(item => item.textContent).join()) : '';
    ok('a picture on a server the extension may not read is not fetched: the bar names the server and a small window asks to allow it', !!needs && needs.includes('localhost') && asked === 'http://localhost' && !(await lookOpen(archive)), `${needs} / ${asked}`);
    ok('nothing is lost by that: the picture is still picked, to be sent again after allowing', (await pickedIds()) === 'five' && !(await bar('send')).disabled);
    if (permitPage) await permitPage.close();
    await pressBar('none');

    // --- 같은 기계의 다른 포트에 열린 보관함에는 넣지 않는다
    if (otherBase) {
        const other = await browser.newPage();
        await openArchive(otherBase, other);
        await archive.bringToFront();
        await page.bringToFront();
        await clickImage('three');
        await pressBar('send');
        await noteDone('보관함 화면에 1장을 넣었습니다');
        await until(() => lookOpen(archive), 15000);
        ok('an archive page of another 방주 on the same machine (another port) gets nothing: the pictures go to the address in the settings', (await lookOpen(archive)) && !(await lookOpen(other)));
        await closeLook(archive);
        await other.close();
    }

    // --- 보관함 화면이 열려 있지 않을 때
    await archive.close();
    await page.bringToFront();
    await clickImage('three');
    await clickImage('two');
    const tabsBefore = (await browser.pages()).length;
    await pressBar('send');
    const opened = await until(async () => (await browser.pages()).find(item => item.url().startsWith(`${base}/bangju/archive`)), 20000);
    ok('when no archive page is open, one is opened in a new tab', !!opened && (await browser.pages()).length === tabsBefore + 1);
    if (opened) {
        const waiting = await until(async () => { const note = await bar('note'); return note && /들어가면/.test(note.text) ? note.text : ''; }, 20000);
        const dialogBefore = await opened.evaluate(() => { const box = document.getElementById('lookDialog'); return Boolean(box && box.open); });
        ok('while that page waits for the password nothing is put in; the bar says it will go in once you are in', !!waiting && !dialogBefore, waiting);
        await enter(opened);
        const late = await noteDone('보관함 화면에 2장을 넣었습니다', 30000);
        const lateHeads = await until(async () => ((await lookOpen(opened)) && (await heads(opened)).length === 2 ? heads(opened) : null), 15000);
        ok('as soon as you are in, the pictures go in (in the order picked)', !!late && !!lateHeads && lateHeads[0].includes('three.png') && lateHeads[1].includes('two.png'), JSON.stringify(lateHeads));
    }

    // --- 닫기
    await page.bringToFront();
    await clickImage('one');
    await pressAction();
    await sleep(400);
    const left = await page.evaluate(() => ({ host: Boolean(document.getElementById('bangju-picker-host')), marks: document.querySelectorAll('.bangju-picked').length, mode: document.documentElement.classList.contains('bangju-picking'), style: [...document.querySelectorAll('style')].some(style => style.textContent.includes('bangju-picked')) }));
    ok('pressing the extension\'s button again takes the bar away and leaves nothing on the page', !left.host && left.marks === 0 && !left.mode && !left.style, JSON.stringify(left));
    await page.click('#a3').catch(() => {});
    await sleep(400);
    ok('after that the page\'s own links work as before', page.url() === `${siteUrl}/post/3`, page.url());

    ok('no script errors on the pages', errors.length === 0, errors.join(' | '));
    await browser.close();
    site.close();
    fs.rmSync(copy, { recursive: true, force: true });
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
