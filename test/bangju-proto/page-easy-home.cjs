'use strict';
// 간편 홈의 새 모양, 들어갈 때의 진행 표시, 간편 홈에서 보관함으로 옮기기 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 네 버튼(폴더 · 태그 · 정렬 · 옵션): 처음에는 접혀 있고, 누르면 하나씩 펼쳐지고, 버튼에 지금 값이 적히고, 펼쳐 둔 것을 기억하는지
//   · 정렬: 쓰는 순서대로 놓였는지, 쓰고 있는 정렬을 한 번 더 누르면 뒤집히는지(▲/▼), 다른 정렬은 보통 방향으로 시작하는지
//   · 카드 크기: 넓은 화면에서 한 줄에 작게 10 · 중간 5 · 크게 3장, 폰에서는 4 · 3 · 2장, 작게는 그림과 이름만, 기억하는지
//   · 작품 관리(예전 이름 옵션): 태그 관리 · 만든 사람 · 상태창 찾기 · 변수 쓰는 작품 · 보관함으로 옮기기 · 보관함 열기. 가장자리의 손잡이가 모듈·플러그인 창을 열고, 거기서 앱의 원래 관리 화면으로 갈 수 있는지
//   · 보관함으로 옮기기: 고르는 중에는 카드를 눌러도 열리지 않고 골라지는지, 옮기면 앱이 스스로 다시 불러와지고 그 작품이 없고
//     보관함에 있으며 알림이 뜨는지, 그 뒤 앱이 저장 충돌 없이 그대로 쓰이는지. (서버는 평소 방식: 옮긴 뒤 정리는 나중에)
//   · 들어갈 때의 진행 표시: 느린 선(가짜)에서 받은 양·속도가 보이는지, 두 번째에는 지난번 크기에 견준 %와 남은 시간이 보이는지,
//     다 받으면 그렇게 적히고 앱이 켜지면 사라지는지, 지켜보는 것이 앱이 받는 자료를 바꾸지 않는지(작품 수가 그대로)
// 사용: node page-easy-home.cjs <base> <root> [느린 선 포트]   (서버는 평소 방식 — BANGJU_ARCHIVE_SETTLE를 주지 않는다 — seed2 자료 60개)
const fs = require('node:fs'); const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { startSlowProxy } = require('./slow-proxy.cjs');
const [base, root, proxyPort = '7995'] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(200); } }

(async () => {
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });

    // Opens the app in easy mode (at `from`) and signs in if asked. With `watch`, also notes the lines of the loading screen as they change.
    async function open(from = base, watch = false, target = page) {
        const seen = [];
        await target.goto(`${from}/?easy`, { waitUntil: 'domcontentloaded' });
        const end = Date.now() + 90000;
        while (Date.now() < end) {
            if (watch) {
                const lines = await target.$$eval('[data-bangju-startup] p', list => list.map(item => item.textContent)).catch(() => []);
                if (lines.length && lines[0] && lines[0] !== seen[seen.length - 1]) seen.push(lines[0]);
            }
            if (await target.$('[data-easy-home]')) return watch ? seen : true;
            if (await target.$('#alert-input')) { await target.type('#alert-input', 'test1234'); await target.keyboard.press('Enter'); await sleep(600); }
            await sleep(watch ? 80 : 300);
        }
        return false;
    }
    const names = (target = page) => target.$$eval('[data-easy-work-card] p.font-semibold', list => list.map(item => item.textContent.trim()));
    const menus = () => page.$$eval('[data-easy-menu]', list => list.map(button => button.textContent.replace(/\s+/g, ' ').trim() + (button.getAttribute('aria-expanded') === 'true' ? '*' : '')).join(' | '));
    const shownBoxes = () => page.evaluate(() => ['folders', 'tags', 'sorts', 'tools'].filter(name => document.querySelector(`[data-easy-${name}]`)).join(','));
    const press = selector => page.$eval(selector, item => item.click());
    const prefs = () => page.evaluate(() => JSON.parse(localStorage.getItem('risu-easy-mode:prefs:v1') || '{}'));
    const perRow = () => page.evaluate(() => { const cards = [...document.querySelectorAll('[data-easy-work-card]')]; const top = cards[0].getBoundingClientRect().top; return cards.filter(card => Math.abs(card.getBoundingClientRect().top - top) < 2).length; });

    ok('the app opens in easy mode', await open());
    await sleep(800);
    const all = await names();

    // --- the four buttons
    ok('the home has four buttons — 폴더, 태그, 정렬(with the sort in use and its direction), 작품 관리 — and nothing is unfolded at first', (await menus()) === '폴더 | 태그 | 정렬 최근 대화 ▼ | 작품 관리' && (await shownBoxes()) === ''
        && !(await page.$('[role=radiogroup][aria-label="정렬"]')) && !(await page.$('[data-easy-home-flip]')), `${await menus()} / ${await shownBoxes()}`);
    await press('[data-easy-menu="folder"]');
    await sleep(250);
    const folderOpen = [await menus(), await shownBoxes()];
    await press('[data-easy-menu="sort"]');
    await sleep(250);
    const sortOpen = [await menus(), await shownBoxes()];
    ok('a button unfolds its box under the buttons, one at a time', folderOpen.join(' / ') === '폴더* | 태그 | 정렬 최근 대화 ▼ | 작품 관리 / folders' && sortOpen.join(' / ') === '폴더 | 태그 | 정렬 최근 대화 ▼* | 작품 관리 / sorts', `${folderOpen.join(' / ')} → ${sortOpen.join(' / ')}`);

    // --- the order
    const sortChips = () => page.$$eval('[data-easy-sort]', list => list.map(button => button.textContent.trim() + (button.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' | '));
    ok('the sorts come in the order they are used; the one in use wears an arrow', (await sortChips()) === '최근 대화 ▼* | 이름 | Realm별 | 커뮤별 | 최근 추가', await sortChips());
    await press('[data-easy-sort="name"]');
    await sleep(300);
    const byName = await names();
    const nameChips = await sortChips();
    await press('[data-easy-sort="name"]');
    await sleep(300);
    const flipped = await names();
    ok('another sort starts its usual way round (names: 가나다순, ▲); pressed once more it is turned upside down (▼), and the button says so',
        nameChips.startsWith('최근 대화 | 이름 ▲* |') && byName[0] === 'Bot 0001' && flipped.join() === [...byName].reverse().join() && (await sortChips()).includes('| 이름 ▼* |') && (await menus()).includes('정렬 이름 ▼*')
        && (await page.$eval('[data-easy-sort="name"]', button => button.title)) === '지금 가나다 거꾸로. 한 번 더 누르면 순서를 뒤집어요', `${nameChips} → ${await sortChips()} / ${byName[0]} … ${flipped[0]}`);
    await press('[data-easy-sort="recent"]');
    await sleep(300);
    ok('going back to another sort starts that one its usual way round again', (await sortChips()).startsWith('최근 대화 ▼* | 이름 |') && (await prefs()).homeFlip === false);
    await press('[data-easy-sort="name"]');
    await sleep(300);

    // --- how many cards in a row
    const rows = {};
    for (const size of ['s', 'm', 'l']) { await press(`[data-easy-size="${size}"]`); await sleep(400); rows[size] = await perRow(); }
    await press('[data-easy-size="s"]');
    await sleep(400);
    const smallCard = await page.$eval('[data-easy-work-card]', card => ({ lines: card.querySelectorAll('p').length, size: card.dataset.easyCardSize }));
    ok('the size buttons put 10, 5 or 3 cards in a row on a wide screen; small cards show the picture and the name only', rows.s === 10 && rows.m === 5 && rows.l === 3 && smallCard.lines === 1 && smallCard.size === 's', `${JSON.stringify(rows)} / ${JSON.stringify(smallCard)}`);
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await sleep(500);
    const phone = {};
    for (const size of ['s', 'm', 'l']) { await press(`[data-easy-size="${size}"]`); await sleep(400); phone[size] = await perRow(); }
    ok('on a phone there are fewer in a row: 4, 3 or 2', phone.s === 4 && phone.m === 3 && phone.l === 2 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(phone));
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await press('[data-easy-size="s"]');
    await sleep(300);

    // --- what was chosen is there again the next time
    ok('the app opens again', await open());
    await sleep(600);
    ok('the unfolded box, the sort with its direction and the card size are remembered', (await menus()) === '폴더 | 태그 | 정렬 이름 ▲* | 작품 관리' && (await shownBoxes()) === 'sorts' && (await perRow()) === 10
        && JSON.stringify([(await prefs()).homePanel, (await prefs()).homeSort, (await prefs()).homeCardSize]) === '["sort","name","s"]', `${await menus()} / ${await shownBoxes()} / ${await perRow()}`);
    await press('[data-easy-size="m"]');

    // --- the options
    await press('[data-easy-menu="tools"]');
    await sleep(300);
    const tools = await page.$$eval('[data-easy-tools] > *', list => list.map(item => item.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
    ok('작품 관리 holds tag and maker management, the search for status windows, the count of works that use variables, moving to the archive and the link to the archive (modules and plugins are behind the handle at the screen edge)', tools === '태그 관리 | 만든 사람 | 상태창 찾기 | 변수 쓰는 작품 | 보관함으로 옮기기 | 보관함 열기'
        && (await page.$eval('[data-easy-home-archive]', link => link.getAttribute('href') + ' ' + link.getAttribute('target'))) === '/bangju/archive _blank', tools);
    await press('[data-easy-addons-handle]');
    const modulePanel = await until(async () => !!(await page.$('[data-easy-side] [data-easy-addons="modules"]')), 6000);
    ok('the handle at the screen edge opens the list of modules in a side panel, and the easy home stays', modulePanel === true && !!(await page.$('[data-easy-shell]')));
    await press('[data-easy-addons-manage]');
    const moduleScreen = await until(async () => !(await page.$('[data-easy-shell]')) && !!(await page.$('.settings-page')), 10000);
    ok('its "자세한 관리 열기" opens the app\'s own module management', moduleScreen === true);
    ok('the app opens again (back on the easy home)', await open());
    await sleep(600);

    // --- moving works to the archive, from the home
    await press('[data-easy-archive-pick]');
    await sleep(300);
    const cards = await page.$$('[data-easy-work-card]');
    const leaving = (await names()).slice(0, 3).filter((_, at) => at !== 1);   // the first and the third
    await cards[0].click();
    await cards[1].click();
    await cards[2].click();
    await cards[1].click();   // taken back
    await sleep(300);
    const picking = { bar: await page.$eval('[data-easy-archive-count]', item => item.textContent.replace(/\s+/g, ' ').trim()), marks: await page.$$eval('[data-easy-card-picked="1"]', list => list.length),
        stillHome: Boolean(await page.$('[data-easy-home]')), menu: await menus(), recent: Boolean(await page.$('#easy-recent-title')) };
    ok('while picking, a press on a card picks it instead of opening it (a second press lets it go); the bar at the bottom counts', picking.bar === '2개 고름 — 보관함으로 옮길 작품을 눌러 고르세요.' && picking.marks === 2 && picking.stillHome
        && picking.menu.includes('작품 관리 고르는 중*') && !picking.recent, JSON.stringify(picking));
    await press('[data-easy-archive-cancel]');
    await sleep(300);
    ok('"그만두기" leaves picking and moves nothing', !(await page.$('[data-easy-archive-bar]')) && (await names()).length === all.length && !fs.existsSync(path.join(root, 'risubard/bangju-archive/characters')));
    await press('[data-easy-archive-pick]');
    await sleep(300);
    const again = await page.$$('[data-easy-work-card]');
    await again[0].click();
    await again[2].click();
    await sleep(200);
    await press('[data-easy-archive-go]');
    // the app asks first
    const asked = await until(() => page.evaluate(() => { const box = document.querySelector('[role="alertdialog"], [role="dialog"]'); return box ? box.textContent.replace(/\s+/g, ' ').trim() : ''; }), 8000);
    await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].find(button => /^(yes|예|네)$/i.test(button.textContent.trim()))?.click());
    // it moves them and then loads itself again
    const back = await until(async () => { try { return !(await page.$('[data-easy-archive-bar]')) && Boolean(await page.$('[data-easy-home]')) && (await names()).length === all.length - 2; } catch { return false; } }, 60000);
    await sleep(1200);
    const after = await names();
    const toast = await page.$$eval('[data-sonner-toast]', list => list.map(item => item.textContent.replace(/\s+/g, ' ').trim()).join(' | ')).catch(() => '');
    const kept = fs.existsSync(path.join(root, 'risubard/bangju-archive/characters')) ? fs.readdirSync(path.join(root, 'risubard/bangju-archive/characters')).length : 0;
    ok('"보관함으로 옮기기" asks first, saying the app will load again', String(asked).includes('고른 작품 2개를 보관함으로 옮길까요?') && String(asked).includes('옮긴 뒤에는 앱을 한 번 다시 불러옵니다'), String(asked).slice(0, 160));
    ok('the works are moved and the app loads itself again without them; a note says what was done; they are in the archive', back === true && leaving.every(name => !after.includes(name)) && after.length === all.length - 2
        && toast.includes('보관함으로 2개 옮겼어요') && kept === 2, `${all.length} → ${after.length}, gone ${leaving.join(',')}, toast "${toast}", in the archive ${kept}`);
    // the app goes on as before: a change is saved without a quarrel (no window about a save conflict)
    await press('[data-easy-size="l"]');
    await sleep(7000);
    const quarrel = await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].map(box => box.textContent.replace(/\s+/g, ' ').trim().slice(0, 120)));
    ok('afterwards the app goes on as before (no window about a save that could not be made)', quarrel.length === 0 && Boolean(await page.$('[data-easy-home]')), JSON.stringify(quarrel));
    await press('[data-easy-size="m"]');

    // --- the numbers while the app starts (over a slow line: about 1.5MB a second, uncompressed)
    const slow = await startSlowProxy(proxyPort, base, { bytesPerSecond: 1.5 * 1024 * 1024 });
    const context = await browser.createBrowserContext();
    const guest = await context.newPage();
    guest.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    guest.on('dialog', dialog => dialog.accept().catch(() => {}));
    await guest.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    const first = await open(slow.origin, true, guest);
    await sleep(500);
    const firstRun = await guest.evaluate(() => ({ last: JSON.parse(sessionStorage.getItem('bangju.startup.last') || '{}'), kept: Number(localStorage.getItem('bangju.startup.dbBytes')), box: Boolean(document.querySelector('[data-bangju-startup]')) }));
    const receiving = (Array.isArray(first) ? first : []).filter(line => line.startsWith('저장 자료 받는 중'));
    ok('a first visit over a slow line: the loading screen tells how much has come and how fast (no share or time left: the size is not known yet)', receiving.length >= 3
        && receiving.every(line => /^저장 자료 받는 중 · [\d.]+(KB|MB)( · [\d.]+(KB|MB)\/초)?$/.test(line)) && receiving.some(line => /MB\/초$|KB\/초$/.test(line)), `${receiving.length} lines, e.g. "${receiving[Math.floor(receiving.length / 2)]}"`);
    ok('once the app is up the lines are gone, and how much came is remembered in this browser', firstRun.box === false && firstRun.last.done === true && firstRun.last.bytes > 1024 * 1024 && firstRun.kept === firstRun.last.bytes
        && firstRun.last.receiveMs > 1500, JSON.stringify(firstRun));
    ok('watching changes nothing of what the app receives: the same works are there', (await names(guest)).length === all.length - 2 && slow.slowed >= 1, `${(await names(guest)).length} works, slowed answers ${slow.slowed}`);
    const second = await open(slow.origin, true, guest);
    const withShare = (Array.isArray(second) ? second : []).filter(line => line.startsWith('저장 자료 받는 중'));
    const done = (Array.isArray(second) ? second : []).filter(line => /^저장 자료 [\d.]+(KB|MB)를 [\d.]+초에 받았습니다/.test(line));
    const shares = withShare.map(line => Number((/\((\d+)%\)/.exec(line) || [])[1])).filter(Number.isFinite);
    ok('the next visit goes by the size of last time: how much of about how much, the share, the speed, and about how long is left', withShare.length >= 3
        && withShare.some(line => /^저장 자료 받는 중 · [\d.]+(KB|MB) \/ 약 [\d.]+MB \(\d+%\) · [\d.]+(KB|MB)\/초 · 약 [\d.]+초 남음$/.test(line))
        && shares.length >= 3 && shares.every((share, at) => at === 0 || share >= shares[at - 1]) && shares[shares.length - 1] <= 99, `${withShare.length} lines, e.g. "${withShare[Math.floor(withShare.length / 2)]}", shares ${shares[0]}…${shares[shares.length - 1]}`);
    ok('and when it has all come, the line says how much came in how long', done.length >= 1 || (await guest.evaluate(() => JSON.parse(sessionStorage.getItem('bangju.startup.last') || '{}').done)) === true, done[0] || '(the app was up before the line was read)');
    await context.close();
    await slow.close();

    ok('the app ran without script errors', errors.length === 0, errors.slice(0, 3).join(' ; '));
    await browser.close();
})().catch(e => { console.error('PAGE TEST FAILED', e); process.exit(1); });
