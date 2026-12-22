'use strict';
// 보관함 표의 칸에 글을 적는 도중에 뒤에서 읽은 값이 와도 적던 글이 끊기지 않는지(실제 브라우저).
//   서버가 봇의 파일을 뒤에서 읽는 동안 화면은 3초마다 묻고, 새 값이 오면 표를 다시 그린다. 전에는 그때 적던 칸이 사라지면서
//   반만 적은 글이 저장되고 나머지 글자는 없어졌다. 지금은 다 적을 때까지 기다렸다가 그린다.
//   커뮤 아이디 칸, 번역 이름 칸, 정렬이 그 값으로 되어 있어 물을 때마다 다시 그리는 때, 그리고 다 적은 뒤에는 정말 다시 그리는지까지.
// 사용: node page-typing.cjs <base> <root>   (서버는 BANGJU_ARCHIVE_SETTLE=now, seed2 자료 12개)
const puppeteer = require('puppeteer-core');
const { client } = require('./h.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 15000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got || Date.now() > end) return got; await sleep(100); } };
(async () => {
    const api = await client(base).login();
    const list = (await api.get('/api/bangju/archive')).json;
    await api.post('/api/bangju/archive/move', { ids: list.active.slice(0, 8).map(bot => bot.id), direction: 'archive' });
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    // The answers about the bots' files, as on a server that is still reading a big collection: `pending` more, and every answer a little different.
    const net = { pending: 5, polls: 0, edits: [], names: [] };
    await page.setRequestInterception(true);
    page.on('request', async request => {
        const url = request.url();
        if (request.method() === 'POST' && url.endsWith('/api/bangju/archive/makers/edit')) net.edits.push(JSON.parse(request.postData()).change);
        if (request.method() === 'POST' && url.endsWith('/api/bangju/names')) net.names.push(JSON.parse(request.postData()).set);
        if (!url.includes('/api/bangju/archive/twins')) return request.continue();
        try {
            const body = await (await fetch(url, { headers: request.headers() })).json();
            net.polls += 1;
            body.pending = net.pending;
            for (const measure of Object.values(body.measures.archived)) measure.t = 1000 + net.polls;
            if (net.pending) { const ids = Object.keys(body.measures.archived); for (const id of ids.slice(Math.min(ids.length, 1 + net.polls))) delete body.measures.archived[id]; }
            await request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
        } catch { request.abort().catch(() => {}); }
    });
    await page.evaluateOnNewDocument(() => { localStorage.setItem('bangju.view', 'table'); localStorage.setItem('bangju.sort', 'tokens'); });
    await page.setViewport({ width: 1500, height: 1200 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    await page.$eval('#tabArchived', button => button.click());
    await until(() => page.$('#list tr.row input[data-kind="community"]'));
    // a mark on a row that is drawn: it is gone once the table has been drawn again
    const mark = () => page.$$eval('#list tr.row', rows => { for (const row of rows) row.dataset.mark = '1'; });
    const marked = () => page.$$eval('#list tr.row', rows => rows.length > 0 && rows.every(row => row.dataset.mark === '1'));
    const polled = async more => { const from = net.polls; await until(() => net.polls >= from + more, 12000); await sleep(250); };
    const focusOn = async kind => { const cell = await page.$(`#list tr.row input[data-kind="${kind}"]`); const id = await cell.evaluate(item => item.closest('tr').dataset.id); await cell.click(); return id; };
    const cellOf = (id, kind) => page.$$eval('#list tr.row', (rows, wanted, which) => rows.find(row => row.dataset.id === wanted)?.querySelector(`input[data-kind="${which}"]`)?.value ?? null, id, kind);

    // the test must be able to fail: with nobody typing, the answers do draw the table again
    await mark();
    await polled(2);
    ok('(with nobody typing, an answer from the server draws the table again)', !(await marked()));

    // a community id, with answers coming in between the letters
    await mark();
    const id = await focusOn('community');
    await page.keyboard.type('적는중');
    await polled(2);
    const middle = { value: await cellOf(id, 'community'), focus: await page.evaluate(() => document.activeElement?.dataset?.kind || document.activeElement?.tagName), same: await marked(), edits: net.edits.length };
    ok('while a cell is being written in, the table is not drawn again and nothing is saved', middle.value === '적는중' && middle.focus === 'community' && middle.same && middle.edits === 0, JSON.stringify(middle));
    await page.keyboard.type('인아이디');
    await page.keyboard.press('Enter');
    await until(() => net.edits.length > 0);
    ok('the whole id is saved, once', net.edits.length === 1 && net.edits[0].set.community === '적는중인아이디', JSON.stringify(net.edits));
    const saved = async () => (await api.get('/api/bangju/archive/twins')).json.measures.archived[id]?.mc;
    ok('and it is in the bot\'s file', (await until(async () => (await saved()) === '적는중인아이디' || null)) === true, String(await saved()));
    ok('once the cell is left, the waiting answer is drawn', (await until(async () => !(await marked()) || null, 8000)) === true && (await cellOf(id, 'community')) === '적는중인아이디', String(await cellOf(id, 'community')));

    // from one cell straight to the next with Tab: still writing
    await mark();
    const second = await focusOn('realm');
    await page.keyboard.type('ab');
    await page.keyboard.press('Tab');
    await page.keyboard.type('cd');
    await polled(2);
    const tabbed = { focus: await page.evaluate(() => document.activeElement?.dataset?.kind), value: await cellOf(second, 'community') };
    await page.keyboard.type('ef');
    await page.keyboard.press('Enter');
    await until(() => net.edits.length >= 3);
    ok('going on to the next cell with Tab counts as still writing', tabbed.focus === 'community' && tabbed.value.endsWith('cd') && net.edits.length === 3 && net.edits[1].set.realm === 'ab' && String(net.edits[2].set.community).endsWith('cdef'), `${JSON.stringify(tabbed)} ${JSON.stringify(net.edits.slice(1))}`);

    // the translated name, in the last answer (nothing more to come): it must still be drawn afterwards
    await sleep(600);
    await mark();
    const named = await focusOn('alias');
    await page.keyboard.type('번역');
    net.pending = 0;
    await polled(1);
    await page.keyboard.type(' 이름');
    await page.keyboard.press('Enter');
    await until(() => net.names.length > 0);
    ok('a translated name is not cut off either', net.names.length === 1 && net.names[0][named] === '번역 이름', JSON.stringify(net.names));
    ok('the last answer is drawn after the cell is left, although no other answer follows', (await until(async () => !(await marked()) || null, 8000)) === true && (await cellOf(named, 'alias')) === '번역 이름');
    ok('no script error on the page', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
