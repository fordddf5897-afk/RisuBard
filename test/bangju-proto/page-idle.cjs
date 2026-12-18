'use strict';
// 보관함 화면의 "오래 안 쓴 것만 보기"(실제 브라우저): 쓰는 것 탭에서 마지막 대화가 고른 날수보다 오래된 봇만 걸러 본다.
// 보기만 바뀐다 — 고르지도 보관하지도 않고, 서버에 묻는 것도 저장하는 것도 없다(고른 날수만 이 브라우저에 기억한다).
// 사용: node page-idle.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 10000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };
const DAY = 86400000;
(async () => {
    // --- three bots were last talked to long ago (200, 100 and 45 days); the rest are fresh
    const tab = await client(base).login();
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const now = Date.now();
    const aged = { 'Bot 0001': 200, 'Bot 0002': 100, 'Bot 0004': 45 };
    const ops = [];
    for (const [name, days] of Object.entries(aged)) {
        const index = at(name);
        const when = now - days * DAY;
        ops.push({ op: 'add', path: `/characters/${index}/modification_date`, value: when });
        read.db.characters[index].chats.forEach((chat, chatAt) => ops.push({ op: 'add', path: `/characters/${index}/chats/${chatAt}/lastDate`, value: when }));
    }
    const patched = await tab.patchDb(ops, serverHash(read.db));
    // (the app's save reaches the list of chats a few seconds after the change: wait for it)
    let listed = null;
    const agoOf = name => Math.round((now - listed.active.find(c => c.name === name).lastChatAt) / DAY);
    await until(async () => { listed = (await tab.get('/api/bangju/archive')).json; return agoOf('Bot 0001') === 200 && agoOf('Bot 0004') === 45; }, 20000);
    ok('(setup) the list tells when each bot was last talked to: 200, 100 and 45 days ago for three of them, today for the others',
        patched.status === 200 && agoOf('Bot 0001') === 200 && agoOf('Bot 0002') === 100 && agoOf('Bot 0004') === 45 && agoOf('Bot 0003') === 0, `${patched.status} ${agoOf('Bot 0001')} ${agoOf('Bot 0002')} ${agoOf('Bot 0004')} ${agoOf('Bot 0003')}`);

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('bangju.folderView', '0'); localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); } catch {} });
    const errors = [];
    const writes = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('request', request => { if (request.method() !== 'GET' && !/\/login|\/api\/(crypto|session|auth)/.test(request.url())) writes.push(request.method() + ' ' + request.url().replace(base, '')); });
    await page.setViewport({ width: 1200, height: 900 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    const names = () => page.$$eval('#list .row .name', items => items.map(item => item.textContent).sort().join(','));
    const text = id => page.$eval(`#${id}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const shown = id => page.$eval(`#${id}`, item => !item.classList.contains('hidden') && item.getClientRects().length > 0);
    const pressed = id => page.$eval(`#${id}`, item => item.getAttribute('aria-pressed'));
    const picked = () => page.$$eval('#list .row.picked', items => items.length);
    const all = await names();
    const writesAtStart = writes.length;

    // --- the control
    ok('among the in-use bots there is a control to see only the long unused ones: it starts at 90 days and counts them (the two of 200 and 100 days)',
        await shown('idleGroup') && await page.$eval('#idleDays', select => select.value) === '90' && (await text('idleCount')) === '넘게 안 쓴 봇 2개' && (await text('idleOnly')) === '이것만 보기' && (await pressed('idleOnly')) === 'false',
        `${await text('idleCount')} / ${await text('idleOnly')}`);
    ok('nothing is filtered until it is pressed: every bot is listed', all.split(',').length === 12 && all.includes('Bot 0003'), all);
    await page.click('#idleOnly');
    await until(async () => (await names()) === 'Bot 0001,Bot 0002');
    ok('pressing it leaves only the bots last talked to more than 90 days ago; the button turns into "전부 보기" and the 옵션 button says what is being shown',
        (await names()) === 'Bot 0001,Bot 0002' && (await text('idleOnly')) === '전부 보기' && (await pressed('idleOnly')) === 'true' && (await text('menuToolsValue')) === '90일 넘게 안 쓴 것만 보는 중', `${await names()} / ${await text('menuToolsValue')}`);
    ok('a line under the sorts says what is shown, that nothing was picked or archived, and how to archive them', (await text('sortNote')).includes('마지막 대화가 90일보다 오래된 봇만 보는 중입니다')
        && (await text('sortNote')).includes('아무것도 고르거나 보관하지 않았습니다') && (await text('sortNote')).includes('"찾은 것 모두 고르기"') && (await picked()) === 0, await text('sortNote'));

    // --- another number of days
    await page.select('#idleDays', '30');
    await until(async () => (await names()) === 'Bot 0001,Bot 0002,Bot 0004');
    ok('choosing 30 days takes in the bot of 45 days too, and the count follows', (await names()) === 'Bot 0001,Bot 0002,Bot 0004' && (await text('idleCount')) === '넘게 안 쓴 봇 3개'
        && (await text('menuToolsValue')) === '30일 넘게 안 쓴 것만 보는 중', `${await names()} / ${await text('idleCount')}`);
    await page.select('#idleDays', '180');
    await until(async () => (await names()) === 'Bot 0001');
    ok('choosing 180 days leaves the one of 200 days', (await names()) === 'Bot 0001' && (await text('idleCount')) === '넘게 안 쓴 봇 1개', `${await names()} / ${await text('idleCount')}`);
    await page.select('#idleDays', '365');
    await until(async () => (await page.$$eval('#list .row', items => items.length)) === 0);
    ok('choosing a year leaves none (the count says 0) and the way back is still there', (await page.$$eval('#list .row', items => items.length)) === 0 && (await text('idleCount')) === '넘게 안 쓴 봇 0개'
        && (await text('idleOnly')) === '전부 보기' && !(await page.$eval('#idleOnly', button => button.disabled)) && (await text('menuToolsValue')) === '1년 넘게 안 쓴 것만 보는 중', `${await text('idleCount')} / ${await text('menuToolsValue')}`);
    await page.select('#idleDays', '30');
    await until(async () => (await names()) === 'Bot 0001,Bot 0002,Bot 0004');

    // --- picking what was filtered (the existing buttons), without archiving
    await page.click('#selectAll');
    await until(async () => (await picked()) === 3);
    ok('"찾은 것 모두 고르기" picks just the filtered bots, and the bottom button offers to archive them', (await picked()) === 3 && (await text('moveButton')).startsWith('고른 것 보관하기'), `${await picked()} / ${await text('moveButton')}`);
    await page.click('#selectNone');
    await until(async () => (await picked()) === 0);

    // --- the other tabs do not have it, and coming back shows everything again
    await page.click('#tabArchived');
    await sleep(500);
    ok('the archive tab has no such control (those bots are archived already)', !(await shown('idleGroup')) && (await text('menuToolsValue')) === '', await text('menuToolsValue'));
    await page.click('#tabActive');
    await until(async () => (await names()) === all);
    ok('back among the in-use bots everything is listed again (the filter is not kept on), with the chosen number of days remembered', (await names()) === all && (await pressed('idleOnly')) === 'false'
        && await page.$eval('#idleDays', select => select.value) === '30' && await page.evaluate(() => localStorage.getItem('bangju.idleDays')) === '30', `${await pressed('idleOnly')} / ${await page.evaluate(() => localStorage.getItem('bangju.idleDays'))}`);

    // --- opening the page again keeps the number of days, not the filter
    // (the page asks for the password again when it is opened anew)
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    ok('when the page is opened again the number of days is the one chosen and the filter is off', await page.$eval('#idleDays', select => select.value) === '30' && (await pressed('idleOnly')) === 'false' && (await names()) === all && (await text('idleCount')) === '넘게 안 쓴 봇 3개', await text('idleCount'));

    // --- it only changes what is shown
    const after = await (await client(base).login()).readDb();
    ok('nothing was written: no request other than reading was sent, and every bot is still in use', writes.length === writesAtStart && after.db.characters.length === read.db.characters.length, `${writes.slice(writesAtStart).join(' | ')} / ${after.db.characters.length}`);
    ok('no error on the page', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
