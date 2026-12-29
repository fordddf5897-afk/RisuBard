'use strict';
// 간편 설정의 "앱을 여는 데 걸린 시간" — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 앱을 열 때마다 이 기기(브라우저)의 기록에 한 줄이 더해지는지: 걸린 시간과 받은 저장 자료의 양(숫자만)
//   · 간편 설정에 그 기록이 보이는지(요약 한 줄 + 줄마다 언제·몇 초·얼마나 받았는지)
//   · "기록 지우기"가 이 기기의 기록만 지우는지, 앱의 저장 자료에는 아무것도 쓰지 않는지
//   · 기록에 작품·대화의 이름이나 내용이 들어가지 않는지
//   · (g40) 모든 기기: 휴대폰이 테일스케일 주소로 연 기록이 NAS에 모이고 PC에서 보이는지, 기기와 길로 묶여 하나만 골라 볼 수 있는지,
//     접속한 주소는 어디에도 적히지 않는지, 못 보낸 줄은 다음에 열 때 가는지, 두 번 가지 않는지, NAS의 기록 지우기(먼저 묻는다)
// 사용: node page-easy-startup-log.cjs <base> <root>   (seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path');
const { client } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const KEY = 'bangju.startup.log';

(async () => {
    const api = await client(base).login();
    const before = await api.readDb();
    const writes = [];
    const app = await appPage(base, { width: 1100, height: 900, onRequest: (request, url) => { if (/\/api\/(write|patch)(\?|$)/.test(url)) writes.push(request.method() + ' ' + url.replace(base, '')); return false; } });
    const { page, press, text } = app;
    const kept = () => page.evaluate(key => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return 'broken'; } }, KEY);
    const openSettings = async () => { await until(() => page.$('button[aria-label="간편 모드 설정"]'), 10000); await press('button[aria-label="간편 모드 설정"]'); const there = await until(() => page.$('[data-easy-startup-section]'), 10000); await press('[data-easy-startup-where="here"]'); await sleep(200); return there; };
    const lines = () => page.$$eval('[data-easy-startup-run]', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim()));

    // --- the first start
    const startedAt = Date.now();
    ok('the app opens', await app.open());
    await until(async () => (await kept()).length === 1, 8000);
    const first = await kept();
    const one = first[0] || {};
    ok('opening the app adds one line to this device\'s record: when, how long it took, and how much save data came (numbers only)',
        first.length === 1 && Object.keys(one).filter(name => name !== 'waitedMs').sort().join() === 'asleepMs,at,began,bytes,receiveMs,totalMs' && Object.values(one).every(value => Number.isInteger(value) && value >= 0)
        && one.at >= startedAt && one.at <= Date.now() && one.totalMs > 0 && one.totalMs <= Date.now() - startedAt + 2000 && one.bytes > 1000 && one.receiveMs > 0, JSON.stringify(first));
    const wholeText = JSON.stringify(first);
    ok('no name of a bot or a chat is in it', !/Bot \d|Chat \d/.test(wholeText) && !before.db.characters.some(c => wholeText.includes(c.name) || wholeText.includes(c.chaId)), wholeText.slice(0, 200));

    // --- shown in the easy-mode settings
    ok('the easy-mode settings have "앱을 여는 데 걸린 시간"', Boolean(await openSettings()) && (await text('[data-easy-startup-section] h3')) === '앱을 여는 데 걸린 시간'
        && (await text('[data-easy-startup-section]')).includes('NAS에도 14일 동안 모아 둬서') && (await text('[data-easy-startup-section]')).includes('접속한 주소나 대화 내용은 적지 않아요'), (await text('[data-easy-startup-section]')).slice(0, 160));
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
        folded.length === 5 && unfolded.length === 8 && (await text('[data-easy-startup-more]')) === '줄이기' && unfolded[5].includes('저장 자료를 받은 양은 확인하지 못함')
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

    // ================= g40: 모든 기기 =================
    const file = path.join(root, 'bangju/startup-log.json');
    const gathered = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).runs; } catch { return []; } };
    ok('the starts of this browser were gathered on the server: numbers, the kind of device and the way in, nothing else', gathered().length >= 4
        && gathered().every(run => Object.keys(run).filter(name => name !== 'waitedMs').sort().join() === 'asleepMs,at,began,bytes,device,receiveMs,route,totalMs' && run.route === 'this' && run.device.startsWith('pc')), JSON.stringify(gathered().slice(0, 2)));
    fs.rmSync(file, { force: true });

    // a phone that opens the app through Tailscale; the first time the server does not take the record
    const port = new URL(base).port;
    const host = 'nas.tail1234.ts.net';
    const net = { down: true, sent: 0 };
    const phone = await appPage(`http://${host}:${port}`, { width: 412, height: 915, chromeArgs: [`--host-resolver-rules=MAP ${host} 127.0.0.1`], onRequest: (request, url) => {
        if (!url.includes('/api/bangju/startup/add')) return false;
        net.sent += 1;
        if (!net.down) return false;
        request.respond({ status: 503, contentType: 'application/json', body: '{}' }).catch(() => {});
        return true;
    } });
    await phone.page.setUserAgent('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36');
    ok('the app opens on a phone through a Tailscale address', await phone.open());
    await until(() => net.sent > 0, 15000);
    await sleep(500);
    ok('a record that could not be sent is not lost and says nothing on the screen', gathered().length === 0 && net.sent === 1 && phone.errors.length === 0, `${net.sent} ${phone.errors.join()}`);
    net.down = false;
    await phone.open();
    await until(() => gathered().length === 2, 15000);
    ok('it goes with the next start: both starts of the phone are there, known as a phone through Tailscale', gathered().length === 2 && gathered().every(run => run.device === 'phone-android' && run.route === 'tailscale' && run.bytes > 1000), JSON.stringify(gathered()));
    await sleep(500);
    ok('the address itself is written nowhere', !fs.readFileSync(file, 'utf8').includes('ts.net') && !fs.readFileSync(file, 'utf8').includes(host));
    await phone.open();
    await until(() => gathered().length === 3, 15000);
    ok('what was sent is not sent again', gathered().length === 3 && new Set(gathered().map(run => run.at)).size === 3, String(gathered().length));
    await phone.browser.close();

    // looked at from a PC inside the house
    const pc = await appPage(`http://192.168.0.50:${port}`, { width: 1100, height: 1000, chromeArgs: ['--host-resolver-rules=MAP 192.168.0.50 127.0.0.1'] });
    ok('the app opens on a PC at an address inside the house', await pc.open());
    await until(() => gathered().length === 4, 15000);
    await until(() => pc.page.$('button[aria-label="간편 모드 설정"]'), 10000);
    await pc.press('button[aria-label="간편 모드 설정"]');
    const groups = () => pc.page.$$eval('[data-easy-startup-group]', items => items.map(item => `${item.dataset.easyStartupGroup}=${item.innerText.replace(/\s+/g, ' ').trim()}`));
    await until(async () => (await groups().catch(() => [])).length === 2, 15000);
    const seen = await groups();
    const list = () => pc.page.$$eval('[data-easy-startup-run]', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim()));
    ok('the PC shows both: the phone through Tailscale (three starts, usual time and speed) and itself inside the house', seen.length === 2 && /^pc-linux\/home=PC \(리눅스\) · 집 안 주소 1번 보통 /.test(seen[0])
        && /^phone-android\/tailscale=휴대폰 \(안드로이드\) · 테일스케일 3번 보통 [\d.]+초 · 가장 길었을 때 [\d.]+초 · 받는 속도 보통 1초에 [\d.]+(MB|KB)$/.test(seen[1]) && (await list()).length === 4, seen.join(' | '));
    if (process.env.BANGJU_SHOT) { await pc.page.$eval('[data-easy-startup-section]', item => item.scrollIntoView({ block: 'start' })); await sleep(300); await pc.page.screenshot({ path: process.env.BANGJU_SHOT }); }
    await pc.press('[data-easy-startup-group="phone-android/tailscale"]');
    await sleep(300);
    const onlyPhone = await list();
    ok('pressing one shows only that one', onlyPhone.length === 3 && onlyPhone.every(line => line.includes('휴대폰 (안드로이드) · 테일스케일')), onlyPhone.join(' | '));
    await pc.press('[data-easy-startup-group="phone-android/tailscale"]');
    // clearing asks first (the settings themselves are a window too: the question is the one that was not there before)
    const windows = () => pc.page.$$eval('[role="alertdialog"], [role="dialog"]', items => items.map(item => item.innerText.trim()).filter(words => words.includes('모두 지울까요')));
    const say = pattern => pc.page.evaluate(source => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].filter(item => item.innerText.includes('모두 지울까요')).flatMap(item => [...item.querySelectorAll('button')]).find(button => new RegExp(source, 'i').test(button.textContent.trim()))?.click(), pattern.source);
    await pc.press('[data-easy-startup-clear]');
    const question = (await until(async () => (await windows())[0], 6000)) || '';
    await say(/^(no|아니오|아니요)$/);
    await until(async () => (await windows()).length === 0, 6000);
    const stayed = gathered().length;
    await pc.press('[data-easy-startup-clear]');
    await until(async () => (await windows()).length === 1, 6000);
    await say(/^(yes|예|네)$/);
    await until(() => gathered().length === 0, 8000);
    ok('"NAS의 기록 지우기" asks first; no leaves everything, yes empties it for every device', question.includes('모든 기기의 것이 지워지고') && stayed === 4 && gathered().length === 0
        && Boolean(await until(() => pc.page.$('[data-easy-startup-empty]'), 5000)), question.replace(/\s+/g, ' '));
    ok('no error on these pages either', pc.errors.length === 0, pc.errors.join(' | '));
    await pc.browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
