'use strict';
// 간편 설정의 "앱을 여는 데 걸린 시간" — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 앱을 열 때마다 이 기기(브라우저)의 기록에 한 줄이 더해지는지: 걸린 시간과 받은 저장 자료의 양(숫자만)
//   · 간편 설정에 그 기록이 보이는지(요약 한 줄 + 줄마다 언제·몇 초·얼마나 받았는지)
//   · "기록 지우기"가 이 기기의 기록만 지우는지, 앱의 저장 자료에는 아무것도 쓰지 않는지
//   · 기록에 작품·대화의 이름이나 내용이 들어가지 않는지
// 사용: node page-easy-startup-log.cjs <base> <root>   (seed2 자료 12개)
const { client } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const KEY = 'bangju.startup.log';

(async () => {
    const api = await client(base).login();
    const before = await api.readDb();
    const writes = [];
    const app = await appPage(base, { width: 1100, height: 900, onRequest: (request, url) => { if (/\/api\/(write|patch)(\?|$)/.test(url)) writes.push(request.method() + ' ' + url.replace(base, '')); return false; } });
    const { page, press, text } = app;
    const kept = () => page.evaluate(key => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return 'broken'; } }, KEY);
    const openSettings = async () => { await until(() => page.$('button[aria-label="간편 모드 설정"]'), 10000); await press('button[aria-label="간편 모드 설정"]'); return until(() => page.$('[data-easy-startup-section]'), 10000); };
    const lines = () => page.$$eval('[data-easy-startup-run]', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim()));

    // --- the first start
    const startedAt = Date.now();
    ok('the app opens', await app.open());
    await until(async () => (await kept()).length === 1, 8000);
    const first = await kept();
    const one = first[0] || {};
    ok('opening the app adds one line to this device\'s record: when, how long it took, and how much save data came (numbers only)',
        first.length === 1 && Object.keys(one).sort().join() === 'asleepMs,at,bytes,receiveMs,totalMs' && Object.values(one).every(value => Number.isInteger(value) && value >= 0)
        && one.at >= startedAt && one.at <= Date.now() && one.totalMs > 0 && one.totalMs <= Date.now() - startedAt + 2000 && one.bytes > 1000 && one.receiveMs > 0, JSON.stringify(first));
    const wholeText = JSON.stringify(first);
    ok('no name of a bot or a chat is in it', !/Bot \d|Chat \d/.test(wholeText) && !before.db.characters.some(c => wholeText.includes(c.name) || wholeText.includes(c.chaId)), wholeText.slice(0, 200));

    // --- shown in the easy-mode settings
    ok('the easy-mode settings have "앱을 여는 데 걸린 시간"', Boolean(await openSettings()) && (await text('[data-easy-startup-section] h3')) === '앱을 여는 데 걸린 시간'
        && (await text('[data-easy-startup-section]')).includes('이 기기에만 있어요(서버로 보내지 않아요)'), (await text('[data-easy-startup-section]')).slice(0, 160));
    const firstLines = await lines();
    const summary = await text('[data-easy-startup-summary]');
    ok('it shows a line for that start (the minute, the seconds it took, how much came) under a one-line summary', firstLines.length === 1 && /^\d+월 \d+일 \d\d:\d\d \d/.test(firstLines[0]) && /초 저장 자료 \d[\d.]*(KB|MB)를 \d[\d.]*초에 받음$/.test(firstLines[0])
        && /^최근 1번 · 보통 \d[\d.]*초 · 가장 최근에 받은 양 \d[\d.]*(KB|MB)$/.test(summary), `${firstLines.join(' | ')} / ${summary}`);

    // --- a second and a third start
    ok('the app opens again', await app.open());
    await until(async () => (await kept()).length === 2, 8000);
    ok('and once more', await app.open());
    await until(async () => (await kept()).length === 3, 8000);
    const three = await kept();
    ok('every start adds a line, the newest first', three.length === 3 && three[0].at >= three[1].at && three[1].at >= three[2].at && three[2].at === one.at, JSON.stringify(three.map(run => run.at)));
    await openSettings();
    ok('the settings list them and the summary counts three, with the longest of them', (await lines()).length === 3 && /^최근 3번 · 보통 \d[\d.]*초 · 가장 길었을 때 \d[\d.]*초 · 가장 최근에 받은 양 /.test(await text('[data-easy-startup-summary]')), await text('[data-easy-startup-summary]'));

    // --- more than five: folded, and unfolded on asking
    await page.evaluate((key, now) => {
        const runs = JSON.parse(localStorage.getItem(key));
        for (let at = 1; at <= 4; at++) runs.push({ at: now - at * 86400000, totalMs: 20000 + at * 1000, bytes: 0, receiveMs: 0, asleepMs: at === 4 ? 90000 : 0 });
        localStorage.setItem(key, JSON.stringify(runs));
    }, KEY, Date.now());
    ok('the app opens again (four older lines were put into the record by hand)', await app.open());
    await until(async () => (await kept()).length === 8, 8000);
    // (the app itself tidies its data a few seconds after it opens; that is let through before the save data is compared)
    await sleep(7000);
    const settled = await (await client(base).login()).readDb();
    const writesBefore = writes.length;
    await openSettings();
    const folded = await lines();
    await press('[data-easy-startup-more]');
    await until(async () => (await lines()).length === 8, 4000);
    const unfolded = await lines();
    ok('with more than five it shows the newest five and a button for all of them; a start whose amount was not seen says so, and time behind another tab is told apart',
        folded.length === 5 && unfolded.length === 8 && (await text('[data-easy-startup-more]')) === '줄이기' && unfolded[5].includes('저장 자료를 받은 양은 재지 못함')
        && unfolded[7].endsWith('탭이 뒤에 있던 1분 30초는 뺌'), `${folded.length} / ${unfolded.slice(5).join(' | ')}`);

    // --- clearing it
    await press('[data-easy-startup-clear]');
    await until(() => page.$('[data-easy-startup-empty]'), 4000);
    ok('"기록 지우기" empties this device\'s record and the screen says there is none yet', (await kept()).length === 0 && (await text('[data-easy-startup-empty]')).startsWith('아직 기록이 없어요.') && (await lines()).length === 0, JSON.stringify(await kept()));

    // --- nothing of the app's data was touched
    await sleep(6500);   // (the app's own save comes five seconds after a change: there must be none)
    const after = await (await client(base).login()).readDb();
    ok('looking at the record, unfolding it and clearing it sent nothing to save, and the save data is the same as before', writes.length === writesBefore && after.etag === settled.etag, `${writes.slice(writesBefore).join(' | ')} / ${settled.etag} → ${after.etag}`);
    ok('no error on the page', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
