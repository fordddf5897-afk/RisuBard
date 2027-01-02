'use strict';
// "이 기기 기억하기"와 업데이트 팝업 — 방주 화면(보관함, 무엇이 큰가, 업데이트)을 실제 브라우저로 본다.
//   · 비밀번호 칸 아래에 "이 기기 기억하기"가 있고 처음에는 꺼져 있는지. 켜지 않고 들어가면 다음에 다시 묻는지(지금과 같은지)
//   · 켜고 들어가면 다음부터 그 브라우저에서는 세 화면 모두 비밀번호 없이 들어가는지
//   · "이 기기 기억 지우기"가 물어본 뒤 기억을 지우고, 그다음에는 다시 비밀번호를 묻는지
//   · "업데이트" 링크가 새 화면으로 가지 않고 팝업 창으로 뜨는지, 창 안의 화면이 비밀번호를 다시 묻지 않는지(띄운 화면의 로그인을 건네받는다),
//     창 안에서는 다른 화면으로 가는 링크가 감춰지는지, 닫히는지
// 사용: node page-remember.cjs <base>   (seed2 자료 12개: 비밀번호는 test1234)
const puppeteer = require('puppeteer-core');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (probe, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const value = await probe(); if (value) return value; await sleep(150); } return null; };

(async () => {
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    const asked = [];
    page.on('pageerror', error => errors.push(String(error).slice(0, 200)));
    page.on('dialog', dialog => { asked.push(dialog.message()); dialog.accept().catch(() => {}); });
    await page.setViewport({ width: 1100, height: 850, deviceScaleFactor: 1 });
    const shown = selector => page.$eval(selector, node => !node.classList.contains('hidden') && !node.hidden).catch(() => false);
    const open = async url => { await page.goto(`${base}${url}`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#rememberDevice', { timeout: 10000 }); };
    // has the page settled: either inside (main shown) or at the password box after the silent try
    const settled = async () => { await until(async () => await shown('#main') || await shown('#login')); await sleep(900); return { main: await shown('#main'), login: await shown('#login') }; };
    const signIn = async tick => {
        if (tick) await page.$eval('#rememberDevice', node => { if (!node.checked) node.click(); });
        else await page.$eval('#rememberDevice', node => { if (node.checked) node.click(); });
        await page.type('#password', 'test1234');
        await page.click('#loginButton');
        return until(() => shown('#main'), 20000);
    };
    // (the cookie is asked for once the page is already shown, so a page that has just opened may not have it yet)
    const cookies = async () => (await page.cookies(base)).filter(cookie => cookie.name === `risu-session-${new URL(base).port}`);

    // 1. the box, off at first; signing in without it leaves nothing behind
    await open('/bangju/archive');
    const first = await settled();
    const box = await page.evaluate(() => ({ checked: document.getElementById('rememberDevice').checked, label: document.getElementById('rememberDevice').parentElement.textContent.trim(), note: document.getElementById('rememberNote').textContent }));
    ok('the password box has "이 기기 기억하기", off at first, and says what it does', first.login && !first.main && box.checked === false && box.label === '이 기기 기억하기'
        && box.note.includes('7일 동안 비밀번호를 다시 묻지 않습니다') && box.note.includes('앱도 이 브라우저에서 비밀번호 없이 열립니다') && box.note.includes('내 기기에서만 켜세요'), JSON.stringify(box));
    const inPlain = await signIn(false);
    await sleep(1500);   // (long enough for a cookie to come, if one were asked for)
    ok('signing in without it works as before and leaves no sign-in cookie and no "기억 지우기" button', inPlain === true && (await cookies()).length === 0 && !(await page.$('#forgetDevice')), `cookies ${(await cookies()).length}`);

    // the update link opens a popup; the screen inside takes this page's sign-in (there is no cookie to go by)
    await page.click('header a[href="/bangju/update"]');
    const popup = await until(() => page.$eval('#bangjuUpdatePopup', node => node.open).catch(() => false), 8000);
    const frame = await until(async () => page.frames().find(item => item.url().includes('/bangju/update?in=page')), 8000);
    const inside = frame ? await until(() => frame.$eval('#main', node => !node.classList.contains('hidden')).catch(() => false), 15000) : false;
    const insideLooks = frame ? await frame.evaluate(() => ({
        login: !document.getElementById('login').classList.contains('hidden'),
        links: [...document.querySelectorAll('header a')].filter(link => getComputedStyle(link).display !== 'none').length,
        current: document.getElementById('current').textContent.trim().length > 0,
    })) : null;
    ok('"업데이트" opens the update screen in a popup over the page, not in a page of its own', popup === true && !!frame && page.url().endsWith('/bangju/archive'), page.url());
    ok('the screen inside the popup does not ask for the password again, and its links to other pages are hidden', inside === true && insideLooks?.login === false && insideLooks?.links === 0 && insideLooks?.current === true, JSON.stringify(insideLooks));
    // the words inside can be read whatever the colour scheme (the screen inside paints its own background)
    const readable = () => {
        const numbers = text => (String(text).match(/[\d.]+/g) || []).map(Number);
        const light = ([r, g, b]) => { const part = value => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b); };
        const back = numbers(getComputedStyle(document.documentElement).backgroundColor);
        const words = numbers(getComputedStyle(document.querySelector('#main h2') || document.body).color);
        const a = light(back), b = light(words);
        return { painted: back.length < 4 || back[3] === 1, ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 10) / 10, back: back.join(), words: words.join() };
    };
    const colours = [];
    for (const scheme of ['dark', 'light']) {
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
        await sleep(300);
        colours.push({ scheme, ...(frame ? await frame.evaluate(readable) : { painted: false, ratio: 0 }) });
    }
    await page.emulateMediaFeatures([]);
    ok('the words inside the popup can be read, with a dark and with a light colour scheme', colours.every(item => item.painted && item.ratio >= 4.5), JSON.stringify(colours));
    await page.click('#bangjuUpdatePopupClose');
    const closed = await until(async () => !(await page.$eval('#bangjuUpdatePopup', node => node.open)), 5000);
    const letGo = await until(async () => (await page.$eval('#bangjuUpdateFrame', node => node.src)) === 'about:blank', 5000);
    ok('the popup closes and lets go of the screen inside', closed === true && letGo === true);

    await open('/bangju/archive');
    const second = await settled();
    ok('the next visit asks for the password again (nothing was remembered)', second.login && !second.main);

    // 2. with it on: remembered on all three pages
    const inKept = await signIn(true);
    const kept = await until(async () => { const now = await cookies(); return now.length ? now : null; }) || [];
    const forgetShown = await until(() => shown('#forgetDevice'));
    ok('signing in with it on keeps a sign-in cookie that scripts cannot read and other sites cannot send, and shows "이 기기 기억 지우기"', inKept === true && kept.length === 1 && kept[0].httpOnly === true && kept[0].sameSite === 'Strict'
        && forgetShown === true && !(await page.evaluate(() => document.cookie.includes('risu-session'))), JSON.stringify(kept.map(cookie => [cookie.httpOnly, cookie.sameSite])));
    const entered = [];
    for (const url of ['/bangju/archive', '/bangju/size', '/bangju/update']) {
        await open(url);
        const now = await until(() => shown('#main'), 15000);
        // (the page is shown first and its list is read after that; the button comes once the list is there)
        const forget = await until(() => shown('#forgetDevice'), 10000);
        entered.push(`${url}:${now === true && !(await shown('#login'))}:${forget === true}`);
    }
    ok('after that the archive, size and update pages all open without the password in this browser', entered.join() === '/bangju/archive:true:true,/bangju/size:true:true,/bangju/update:true:true', entered.join());
    const typed = await page.evaluate(() => document.getElementById('password').value);
    ok('the password itself is kept nowhere', typed === '' && !(await page.evaluate(() => JSON.stringify({ ...localStorage }).includes('test1234'))));

    // 3. forgetting
    await open('/bangju/size');
    await until(() => shown('#forgetDevice'), 15000);
    asked.length = 0;
    await page.click('#forgetDevice');
    const gone = await until(async () => (await cookies()).length === 0 && !(await shown('#forgetDevice')), 8000);
    ok('"이 기기 기억 지우기" asks first, then drops the cookie and hides itself', gone === true && asked.length === 1 && asked[0].includes('로그인 기억을 지웁니다') && asked[0].includes('방주 화면도 앱도 비밀번호를 묻습니다'), asked.join(' | ').replace(/\s+/g, ' '));
    ok('the page that is open goes on working', await shown('#main'));
    await open('/bangju/archive');
    const third = await settled();
    ok('the next visit asks for the password again, and the box is off again', third.login && !third.main && (await page.$eval('#rememberDevice', node => node.checked)) === false);

    ok('no script error on the pages', errors.length === 0, errors.join(' | '));
    await browser.close();
})().catch(error => { console.log('TEST CRASHED', error); process.exitCode = 1; });
