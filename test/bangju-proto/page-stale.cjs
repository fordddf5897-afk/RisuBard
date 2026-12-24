'use strict';
// 낡은 화면과 멀쩡한 화면(g52), 실제 앱과 실제 브라우저. 서버는 평소 방식(옮긴 뒤 조금 있다가 목록을 다시 읽음).
//   · 멀쩡한 화면은 막히지 않는지: 처음 연 화면, 간편 홈에서 보관함으로 옮긴 뒤, 서버를 다시 켠 뒤, 다른 기기에서 새로 연 화면, 새로고침한 탭,
//     목록이 바뀐 뒤 새로 불러온 탭. 저장이 거절된 적(423)도, 저장이 멈췄다는 창도 없어야 한다
//   · 낡은 화면: 보관함 화면에서 봇을 불러온 뒤, 알림 연결이 막힌 화면(1분마다 스스로 다시 등록한다)과 서버를 다시 켠 뒤의 화면이 무엇을 해도
//     저장되지 않고 저장이 멈췄다는 창이 뜨는지, 불러온 봇이 남는지, 그 창의 버튼으로 새로 불러오면 다시 쓸 수 있는지
// 사용: node page-stale.cjs <base> <root> <port> <log>   (seed2.cjs로 봇 12개, dist를 먼저 지어 둔다. 서버는 이 시험이 껐다 켠다)
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base, root, port, log] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const PAUSED = '저장이 중단되었습니다';
async function restart() {
    execFileSync(path.join(__dirname, 'stop.sh'), [port]);
    await sleep(1500);
    for (let attempt = 0; ; attempt++) {
        try { execFileSync(path.join(__dirname, 'srv.sh'), [port, root, log], { stdio: 'pipe' }); break; } catch (error) { if (attempt >= 8) throw error; await sleep(2000); }
    }
    await sleep(1500);
}
const folderNames = () => JSON.parse(fs.readFileSync(path.join(root, 'settings/app.json'), 'utf8')).characterOrder.filter(item => item && typeof item === 'object').map(item => item.name);

// One device: its own browser with the app open. `refused`: the saves the server refused.
async function device({ blockEvents = false } = {}) {
    const refused = [];
    const registered = [];
    const app = await appPage(base, { onRequest: (request, url) => {
        if (blockEvents && /\/api\/live-files\/events/.test(url)) { request.abort().catch(() => {}); return true; }
        if (request.method() === 'POST' && /\/api\/session$/.test(url)) registered.push(Date.now());
        return false;
    } });
    app.page.on('response', response => { if (response.status() === 423) refused.push(response.url().replace(base, '')); });
    await app.page.evaluateOnNewDocument(() => { try { const key = 'risu-easy-mode:prefs:v1'; localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) || '{}'), homePanel: 'all' })); } catch { /* no storage yet */ } });
    const windows = () => app.page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].map(box => box.innerText.replace(/\s+/g, ' ').trim()));
    const paused = async () => (await windows()).some(text => text.includes(PAUSED));
    // The user makes a folder; the app saves it by itself a few seconds later.
    async function makeFolder(name) {
        await app.page.click('[data-easy-folder-add]');
        await app.page.waitForSelector('#alert-input', { timeout: 10000 });
        await app.page.type('#alert-input', name);
        await app.page.keyboard.press('Enter');
    }
    const saved = name => until(() => { try { return folderNames().includes(name); } catch { return false; } }, 25000);
    const closeEditor = async () => { for (let press = 0; press < 3 && await app.page.$('[data-easy-folder-editor]'); press++) { await app.page.keyboard.press('Escape'); await sleep(500); }
        // (the home shows the new, empty folder after that: back to all works)
        await app.page.evaluate(() => [...document.querySelectorAll('[data-easy-folders] button')].find(button => button.textContent.trim().startsWith('모든 폴더'))?.click());
        await sleep(400);
    };
    // Does something and says whether it reached the server with nothing refused and no window in the way.
    async function works(name) {
        const before = refused.length;
        await makeFolder(name);
        const reached = Boolean(await saved(name));
        const quarrel = await paused();
        await closeEditor();
        return { fine: reached && !quarrel && refused.length === before, detail: `saved ${reached}, window ${quarrel}, refused ${refused.slice(before).join(',') || 'none'}` };
    }
    const names = () => app.page.$$eval('[data-easy-work-card] p.font-semibold', list => list.map(item => item.textContent.trim()));
    return { ...app, refused, registered, windows, paused, makeFolder, saved, works, names };
}

(async () => {
    const admin = await client(base).login();
    const { db } = await admin.readDb();
    await admin.patchDb([{ op: 'add', path: '/language', value: 'ko' }], serverHash(db));
    const idOf = name => admin.get('/api/bangju/archive').then(answer => [...answer.json.active, ...answer.json.archived].find(bot => bot.name === name).id);
    const three = await idOf('Bot 0003');
    const nine = await idOf('Bot 0009');
    const move = async (id, direction) => (await admin.post('/api/bangju/archive/move', { ids: [id], direction })).json?.moved?.length;
    const inUse = id => fs.existsSync(path.join(root, 'characters', id));

    // ---- healthy pages
    ok('setup: a bot goes to the archive', await move(three, 'archive') === 1);
    const pc = await device();
    ok('the app opens', await pc.open());
    await sleep(2500);
    let did = await pc.works('처음 연 화면');
    ok('a page opened after a move can save', did.fine, did.detail);

    await pc.press('[data-easy-archive-pick]');
    await sleep(300);
    const leaving = (await pc.names())[0];
    await (await pc.page.$$('[data-easy-work-card]'))[0].click();
    await pc.press('[data-easy-archive-go]');
    await pc.asked();
    await pc.answerYes();
    const back = await until(async () => { try { return !(await pc.page.$('[data-easy-archive-bar]')) && Boolean(await pc.page.$('[data-easy-home]')) && !(await pc.names()).includes(leaving) && (await pc.names()).length === 10; } catch { return false; } }, 60000);
    await sleep(2500);
    did = await pc.works('옮긴 뒤');
    ok('after moving a work to the archive from the easy home, the app (which loads itself again) can save', back === true && did.fine, `${leaving} moved; ${did.detail}`);

    await sleep(3000);
    await restart();
    did = await pc.works('서버를 다시 켠 뒤');
    ok('after a restart of the server the same page goes on saving', did.fine, did.detail);

    const phone = await device();
    await phone.open();
    await sleep(2500);
    did = await phone.works('다른 기기');
    ok('a page opened now on another device can save', did.fine, did.detail);

    await pc.page.reload({ waitUntil: 'domcontentloaded' });
    await until(() => pc.page.$('[data-easy-home]'), 60000);
    await sleep(2500);
    did = await pc.works('새로고침한 탭');
    ok('a tab that was reloaded can save', did.fine, did.detail);
    ok('nothing a healthy page sent was refused, and nothing broke', pc.refused.length === 0 && phone.refused.length === 0 && !pc.errors.length && !phone.errors.length, [...pc.refused, ...phone.refused, ...pc.errors, ...phone.errors].join(' | '));
    await phone.browser.close();

    // ---- stale pages: a bot is brought back from the archive page while they are open
    const blocked = await device({ blockEvents: true });
    await blocked.open();
    await sleep(2500);
    const cards = (await blocked.names()).length;
    ok('a bot is brought back from the archive page', await move(three, 'restore') === 1 && inUse(three));
    const since = Date.now();
    const signed = await until(() => blocked.registered.some(at => at > since), 130000);
    await sleep(1500);
    await blocked.makeFolder('낡은 화면의 폴더');
    const stopped = await until(() => blocked.paused(), 25000);
    await sleep(6000);
    ok('an open page that signs its session in again by itself is still refused, and says that saving has stopped', signed === true && stopped === true && blocked.refused.length > 0 && !folderNames().includes('낡은 화면의 폴더') && inUse(three), `signed in again ${signed}, window ${stopped}, refused ${blocked.refused.join(',')}`);
    await blocked.browser.close();

    await restart();
    await pc.makeFolder('더 낡은 화면의 폴더');
    const pcStopped = await until(() => pc.paused(), 25000);
    await sleep(6000);
    ok('after a restart of the server the old page is refused and says so; the bot is still there', pcStopped === true && pc.refused.length > 0 && !folderNames().includes('더 낡은 화면의 폴더') && inUse(three), `window ${pcStopped}, refused ${pc.refused.join(',')}`);
    // the way out: the button of that window
    await pc.choose('서버의 최신 내용으로 다시 불러오기');
    await until(async () => (await pc.windows()).some(text => text.includes('버리고 다시 불러올까요')), 8000);
    await pc.answerYes();
    const fresh = await until(async () => { try { return (await pc.names()).length === cards + 1 && !(await pc.paused()); } catch { return false; } }, 60000);
    await sleep(2500);
    const count = pc.refused.length;
    did = await pc.works('다시 불러온 화면');
    ok('its button loads the list again: the bot is there and the page can save', fresh === true && did.fine && (await pc.names()).includes('Bot 0003') && pc.refused.length === count, did.detail);

    // ---- the other way round: a bot the page still shows is archived; the page is only looked at
    ok('a bot is archived from the archive page', await move(nine, 'archive') === 1);
    await sleep(3000);
    await restart();
    await pc.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const told = await until(() => pc.paused(), 15000);
    ok('coming back to an old page is enough to be told (the server says "stale" also after a restart)', told === true && !inUse(nine), `window ${told}`);
    const end = await client(base).login();
    const names = (await end.readDb()).db.characters.map(bot => bot.name);
    ok('at the end every bot is where it was put', names.includes('Bot 0003') && !names.includes('Bot 0009') && !names.includes(leaving) && names.length === 10, names.join(','));
    await pc.browser.close();
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
