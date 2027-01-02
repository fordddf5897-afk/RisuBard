'use strict';
// Drives the test page in a real (headless) browser at phone size.
const puppeteer = require('puppeteer-core');
const [base, given] = process.argv.slice(2);
const shot = /\.png$/.test(given || '') ? given : '/tmp/bangju-page-test.png';   // (one.sh passes the data folder here, not a picture)
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    // These checks were written for the plain list: the folder tiles and "picked on top" (on by default, checked in page-manage.cjs) are switched off here.
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem('bangju.folderView', '0'); localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); } catch {} });
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    page.on('dialog', d => d.accept());
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(sel, el => el.innerText);
    console.log('totals:', (await text('#totals')).replace(/\n/g, ' / '));
    console.log('rows shown:', await page.$$eval('#list .row', rows => rows.length), '| first row:', await page.$eval('#list .row', r => r.innerText.replace(/\n/g, ' ')));
    await page.type('#search', 'Bot 000');
    await sleep(200);
    console.log('rows after search "Bot 000":', await page.$$eval('#list .row', rows => rows.length));
    // pick the first two rows
    // (found and clicked in one step, in every test of this page: $$eval looks the rows up first and acts in a second message, and when the
    //  server's first answer redraws the list in between, the click lands on a row that is no longer there and nothing gets picked)
    await page.evaluate(() => { const boxes = document.querySelectorAll('#list .row input'); boxes[0].click(); boxes[1].click(); });
    console.log('selected label:', await text('#selected'));
    await page.screenshot({ path: shot.replace('.png', '-1.png') });
    await page.click('#moveButton');
    await page.waitForFunction(() => /완료/.test(document.getElementById('result').innerText), { timeout: 30000 });
    console.log('result after archive:', (await text('#result')).replace(/\n/g, ' / '));
    await page.click('#tabArchived');
    // The rows of the tab come from the server: wait for them, not for a fixed moment (a slow machine needs longer than a fast one).
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length === 2, { timeout: 20000 });
    console.log('archive tab rows:', await page.$$eval('#list .row', rows => rows.map(r => r.innerText.replace(/\n/g, ' '))));
    await page.screenshot({ path: shot.replace('.png', '-2.png') });
    await page.click('#selectAll');
    await page.click('#moveButton');
    await page.waitForFunction(() => /불러오기 2개 완료/.test(document.getElementById('result').innerText), { timeout: 30000 });
    console.log('result after restore:', (await text('#result')).replace(/\n/g, ' / '));
    // The server reloads its list a little later; the page adds a line when that is done.
    await page.waitForFunction(() => /목록 정리 완료/.test(document.getElementById('result').innerText), { timeout: 30000 });
    console.log('after the reload:', (await text('#result')).split('\n').slice(-1)[0]);
    // An expired login token: the server refuses the first move request; the page must renew the token and retry.
    await page.setRequestInterception(true);
    let refused = 0, renewed = 0;
    const onRequest = request => {
        if (request.url().endsWith('/api/token/refresh')) renewed += 1;
        if (request.url().endsWith('/api/bangju/archive/move') && refused === 0) {
            refused += 1;
            return request.respond({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Token Expired' }) });
        }
        request.continue();
    };
    page.on('request', onRequest);
    await page.click('#tabActive');
    await sleep(200);
    await page.evaluate(() => { document.querySelector('#list .row input').click(); });
    await page.click('#moveButton');
    await page.waitForFunction(() => /보관 1개 완료/.test(document.getElementById('result').innerText), { timeout: 30000 });
    console.log('expired token: refused', refused, '| renewed', renewed, '| then:', (await text('#result')).split('\n')[0]);
    await page.click('#tabArchived');
    await sleep(200);
    await page.click('#selectAll');
    await page.click('#moveButton');
    await page.waitForFunction(() => /불러오기 1개 완료/.test(document.getElementById('result').innerText), { timeout: 30000 });
    page.off('request', onRequest);
    await page.setRequestInterception(false);
    // Covers are off until asked for; then only rows on screen fetch theirs.
    await page.click('#tabActive');
    const coverRequests = [];
    page.on('request', request => { if (request.url().includes('/api/bangju/archive/cover/')) coverRequests.push(request.url()); });
    console.log('covers before the switch:', await page.$$eval('#list .cover', covers => covers.filter(c => getComputedStyle(c).display !== 'none').length), 'shown,', coverRequests.length, 'requested');
    await page.click('#showCovers');
    await sleep(1500);
    // The seeded images are not real pictures, so nothing can be drawn; what matters is which rows asked.
    console.log('covers after the switch:', await page.$$eval('#list .cover', covers => covers.filter(c => getComputedStyle(c).display !== 'none').length), 'shown of',
        await page.$$eval('#list .row', rows => rows.length), 'rows,', coverRequests.length, 'requested (only bots that have one)');
    await page.click('#showCovers');
    // Reopening the page shows the last result again (kept on the server).
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => /마지막 작업/.test(document.getElementById('result').innerText), { timeout: 15000 });
    console.log('after reopening:', (await text('#result')).split('\n').slice(0, 2).join(' / '));
    console.log('version line:', await text('#version'));
    console.log('page errors:', errors.length ? errors : 'none');
    console.log(errors.length ? 'FAIL  the page ran without script errors' : 'PASS  the page ran every step without script errors');
    if (errors.length) process.exitCode = 1;
    await browser.close();
})().catch(e => { console.error('PAGE TEST FAILED', e.message); process.exit(1); });
