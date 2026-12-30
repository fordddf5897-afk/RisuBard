'use strict';
// "무엇이 큰가" 화면을 실제 브라우저로 본다: 들어가기, 합계와 봇 줄, 모듈·프리셋 묶음, 다시 계산,
// 그리고 보관함·업데이트 화면에서 이 화면으로 가는 길.
//   node page-size.cjs <base>
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (probe, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await probe(); if (value) return value; await sleep(200); } return null; };

(async () => {
    // a module that is clearly the biggest thing, a small one, and a preset
    const api = await client(base).login();
    const read = await api.readDb();
    const modules = [{ name: '아주 큰 모듈', id: 'big-module', description: '', lorebook: [{ key: '', comment: '큰 항목', content: '가'.repeat(900000), mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false }] }, { name: '작은 모듈', id: 'small-module', description: '' }];
    // what plugins stored: two keys of a plugin that is in the app, one of a plugin that is gone, one with no owner (its name is markup)
    const storedData = { 'halo:save': 'h'.repeat(300000), 'halo:opt': 'small', 'gone:data': 'g'.repeat(100000), '<img src=x onerror="window.__ran=2">': 'o'.repeat(50000) };
    const storedOwners = { 'halo:save': { plugin: 'halo', updatedAt: 1 }, 'halo:opt': { plugin: 'halo', updatedAt: 2 }, 'gone:data': { plugin: 'gone-plugin', updatedAt: 3 } };
    const patched = await api.patchDb([
        { op: 'add', path: '/modules', value: modules },
        { op: 'add', path: '/plugins', value: [{ name: 'halo', displayName: 'HALO <b>플러그인</b>', script: '//@name halo', realArg: {}, arguments: {}, version: '3.0', enabled: false }] },
        { op: 'add', path: '/pluginCustomStorage', value: storedData },
        { op: 'add', path: '/pluginStorageMeta', value: storedOwners },
    ], serverHash(read.db));
    ok('a big module is put in for the test', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error).slice(0, 200)));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const text = selector => page.$eval(selector, node => node.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');

    for (const [from, label] of [['/bangju/archive', '보관함'], ['/bangju/update', '업데이트']]) {
        await page.goto(`${base}${from}`, { waitUntil: 'domcontentloaded' });
        const link = await page.$eval('header a[href="/bangju/size"]', node => node.textContent.trim()).catch(() => '');
        ok(`the ${label} page links to it`, link === '무엇이 큰가', link);
    }

    await page.goto(`${base}/bangju/size`, { waitUntil: 'domcontentloaded' });
    const hiddenFirst = await page.$eval('#main', node => node.classList.contains('hidden'));
    await page.type('#password', 'wrong-password');
    await page.click('#loginButton');
    const refused = await until(() => text('#loginError'));
    ok('nothing is shown before signing in, and a wrong password is refused', hiddenFirst && refused === '비밀번호가 맞지 않습니다.', String(refused));
    await page.$eval('#password', box => { box.value = ''; });
    await page.type('#password', 'test1234');
    await page.keyboard.press('Enter');
    const opened = await until(() => page.$eval('#main', node => !node.classList.contains('hidden')));
    ok('the right password opens it', Boolean(opened), await text('#loginError'));

    const total = await text('#totalSize');
    const totalNote = await text('#total .note');
    ok('it says how much the app receives on opening, and the real and compressed size', /^약 \d+(\.\d)?MB$/.test(total) && totalNote.includes('실제로 받는 크기') && totalNote.includes('압축되어'), `${total} / ${totalNote}`);
    const split = await text('#split');
    ok('one line says which part takes how much, biggest first', /^모듈 \d+(\.\d)?MB \(\d+%\) · 봇 \d+(\.\d)?MB \(\d+%\)/.test(split), split);
    const rows = await page.$$eval('#botRows .row', list => list.map(row => ({ name: row.querySelector('.name').firstChild.textContent.trim(), size: row.querySelector('.size').textContent, share: row.querySelector('.share').textContent, parts: row.querySelector('.parts')?.textContent || '', fill: row.querySelector('.fill').style.width })));
    ok('every bot has a line with its size, its share and its biggest fields', rows.length === 12 && rows.every(row => row.name.startsWith('Bot ') && /\d(KB|MB|B)$/.test(row.size) && row.share.endsWith('%') && row.fill.endsWith('%')) && rows.some(row => row.parts.includes('채팅')),
        JSON.stringify(rows[0]));
    ok('the bot summary counts them', (await text('#botSummary')).startsWith('12개 · '), await text('#botSummary'));
    const groups = await page.$$eval('#groups [data-group]', list => list.map(box => box.querySelector('summary').textContent.replace(/\s+/g, ' ').trim()));
    ok('modules are grouped with their count and share, the biggest group first', groups.length >= 1 && /^모듈 2개 · \d+(\.\d)?MB · 전체의 \d+%$/.test(groups[0]) && groups.slice(1).every(line => !line.startsWith('모듈')), JSON.stringify(groups));
    await page.$eval('#groups [data-group="modules"] summary', node => node.click());
    const moduleRows = await page.$$eval('#groups [data-group="modules"] .row .name', list => list.map(node => node.textContent.trim()));
    ok('opened, the group lists its items biggest first', moduleRows.join(',') === '아주 큰 모듈,작은 모듈', moduleRows.join(','));
    ok('settings and the rest are a closed section of their own', (await text('#rest summary')).startsWith('설정과 그 밖의 것'), await text('#rest summary'));

    // where small pictures are made: asked of the server when the page opens (the server starts the separate maker to see that it gets ready)
    let coverLine = '';
    for (let round = 0; round < 100 && !/준비됨|서버가 직접|읽지 못했습니다/.test(coverLine); round += 1) { coverLine = await text('#coverStatus'); await new Promise(resolve => setTimeout(resolve, 200)); }
    ok('the page says where small pictures are made (the separate maker, ready) and how many are kept', coverLine.startsWith('작은 그림 만들기: 별도 프로그램으로 만듭니다(준비됨)') && /만들어 둔 작은 그림 \d+장/.test(coverLine)
        && (await page.$eval('#coverStatus', node => node.dataset.maker)) === 'ready', coverLine);

    // what plugins stored: its own closed section, by plugin and by key
    ok('what plugins stored has a closed section of its own, with its count and size', (await text('#storedSummary')).startsWith('4개 · ') && !(await page.$eval('#storedDetails', node => node.open)), await text('#storedSummary'));
    await page.$eval('#storedDetails summary', node => node.click());
    const ownerRows = await page.$$eval('#storedOwners .row .name', list => list.map(node => node.textContent.trim()));
    ok('it is summed by plugin, biggest first: the plugin in the app, the plugin that is gone, and what has no owner', ownerRows.length === 3 && ownerRows[0].startsWith('HALO <b>플러그인</b>') && ownerRows[0].includes('2개')
        && ownerRows[1].startsWith('gone-plugin') && ownerRows[1].includes('지금 앱에 없는 플러그인') && ownerRows[2].startsWith('주인 모름'), ownerRows.join(' | '));
    const itemRows = await page.$$eval('#storedItems .row .name', list => list.map(node => node.textContent.trim()));
    ok('its keys are listed biggest first with their owner, as plain text', itemRows.length === 4 && itemRows[0].startsWith('halo:save') && itemRows[2].startsWith('<img src=x') && itemRows[2].includes('주인 모름')
        && !(await page.evaluate(() => window.__ran)) && !(await page.$('#stored img, #stored .name b')), itemRows.join(' | '));
    ok('the stored values themselves are never on the page', !(await page.evaluate(() => document.body.innerHTML.includes('hhhhhhhh'))));

    // names are shown as text, never run as markup
    const read2 = await api.readDb();
    const renamed = await api.patchDb([{ op: 'replace', path: '/modules/1/name', value: '<img src=x onerror="window.__ran=1"><b>굵게</b>' }], serverHash(read2.db));
    await page.click('#again');
    const escaped = await until(async () => (await page.$$eval('#groups [data-group="modules"] .row .name', list => list.map(node => node.textContent.trim()))).find(name => name.includes('<b>굵게</b>')));
    ok('"다시 계산" measures again, and a name with markup is shown as plain text', renamed.status === 200 && Boolean(escaped) && !(await page.evaluate(() => window.__ran)) && !(await page.$('#groups b b, #groups img')), String(escaped));
    ok('the foot says when it was measured', (await text('#foot')).includes('에 계산함'), await text('#foot'));

    const after = await api.readDb();
    ok('looking changed nothing in the save file', serverHash(after.db) === serverHash((await api.readDb()).db) && after.db.modules.length === 2 && after.db.characters.length === 12 && Object.keys(after.db.pluginCustomStorage).length === 4);
    ok('no script error on the page', errors.length === 0, errors.join(' | '));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/size.png`, fullPage: true });
    await browser.close();
})().catch(error => { console.log('TEST CRASHED', error); process.exitCode = 1; });
