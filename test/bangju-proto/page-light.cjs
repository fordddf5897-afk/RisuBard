'use strict';
// 저사양 모드(g44)를 실제 앱에서 본다: 설정에서 켜고 끄기, 흐림·부드러운 움직임이 어느 화면에서도 남지 않는지, 고른 것을 알리는 테두리는 남는지,
// 이 기기에만 기억하는지(저장 자료는 그대로), 기존 화면에도 듣는지, 끄면 전과 같은지.
// 사용: node page-light.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const names = async () => Object.keys((await (await client(base).login()).readDb()).db).sort().join();
    const app = await appPage(base, { width: 390, height: 844 });
    const { page, press, errors } = app;
    ok('the app opens', await app.open());
    await sleep(4000); // (the app writes the settings that are new to it once, after it has started)
    const before = await names();
    const marked = () => page.evaluate(() => document.documentElement.hasAttribute('data-bangju-light'));
    // what is still blurred or moves softly on the screen right now
    const heavy = () => page.evaluate(() => {
        let blur = 0, soft = 0; const cards = [];
        for (const item of document.querySelectorAll('body *')) {
            const style = getComputedStyle(item);
            if (style.backdropFilter && style.backdropFilter !== 'none') { blur += 1; if (item.closest('[data-easy-work-card]')) cards.push(item.innerText.trim()); }
            if (style.transitionDuration.split(',').some(part => parseFloat(part) > 0)) soft += 1;
        }
        return { blur, soft, cards };
    });
    const settings = async () => { await until(() => page.$('button[aria-label="간편 모드 설정"]'), 10000); await press('button[aria-label="간편 모드 설정"]'); return until(() => page.$('[data-easy-light] [role="switch"]'), 8000); };
    const flip = async () => { await page.$eval('[data-easy-light] [role="switch"]', item => { item.scrollIntoView(); item.click(); }); await sleep(300); };
    const shut = async () => { await press('[data-easy-sheet] header button'); await until(async () => !(await page.$('[data-easy-sheet]')), 5000); };

    const usual = await heavy();
    ok('off unless it is turned on: the home is drawn as always', !(await marked()) && usual.blur > 0 && usual.soft > 0, JSON.stringify(usual));
    ok('the switch is in the settings, with what it does beside it', Boolean(await settings()) && (await app.text('[data-easy-light]')).startsWith('저사양 모드') && (await app.text('[data-easy-light]')).includes('이 기기에만'));
    await flip();
    const pressedOn = await page.$eval('[data-easy-light] [role="switch"]', item => item.getAttribute('aria-checked'));
    const ring = await page.evaluate(() => { const item = document.createElement('div'); item.className = 'ring-2'; document.body.append(item); const line = getComputedStyle(item).boxShadow; item.remove(); return line; });
    const inSettings = await heavy();
    await shut();
    const home = await heavy();
    ok('turned on, nothing is blurred and nothing moves softly, at once', pressedOn === 'true' && await marked() && !inSettings.blur && !inSettings.soft && !home.blur && !home.soft, JSON.stringify({ inSettings, home }));
    ok('the line round a chosen thing is still there', ring !== 'none' && /2px/.test(ring), ring);

    // ---- 다시 열어도, 작품과 대화 화면에서도
    await app.shut(); await app.open();
    const again = await marked();
    const work = await page.$eval('[data-easy-work-card]', item => item.getAttribute('data-easy-work-card'));
    await app.openWork(work); await sleep(600);
    const detail = await heavy();
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
    const chat = Boolean(await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000));
    const inChat = await heavy();
    ok('it is remembered on this device, and holds on a work\'s page and in a chat', again && chat && !detail.blur && !detail.soft && !inChat.blur && !inChat.soft, JSON.stringify({ detail, inChat }));
    await page.goto(`${base}/?classic`, { waitUntil: 'domcontentloaded' });
    await until(() => page.evaluate(() => document.querySelectorAll('button').length > 5 && !document.querySelector('#preloading')), 30000);
    await sleep(1500);
    const classic = await heavy();
    ok('the classic screens too', await marked() && !(await page.$('[data-easy-home]')) && !classic.blur && !classic.soft, JSON.stringify(classic));

    // (a card may have got its "방금 대화" mark since, which is blurred as well: counted apart)
    // ---- 다른 기기(다른 브라우저)는 그대로, 끄면 전과 같이
    const other = await appPage(base);
    await other.open();
    ok('another device is as it was', !(await other.page.evaluate(() => document.documentElement.hasAttribute('data-bangju-light'))));
    await other.browser.close();
    await app.shut(); await app.open();
    await settings(); await flip(); await shut();
    const back = await heavy();
    ok('turned off, everything is as before', !(await marked()) && back.blur - back.cards.length === usual.blur - usual.cards.length && usual.blur > usual.cards.length && back.soft > 0, `${JSON.stringify(usual)} → ${JSON.stringify(back)}`);
    const after = await names();
    ok('nothing of it is written in the saved data', after === before, after.split(',').filter(name => !before.split(',').includes(name)).join());
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
