'use strict';
// 대화에서 나가기(g42): 제 모듈이 묶인 봇의 대화를 닫을 때 화면이 멈추지 않는지, 간편 모드와 원래 화면 모두에서 본다.
// RisuBard 1.1.8부터 켜진 모듈이 달라지면 대화가 닫히는 도중에 메시지를 다시 그리려 했다: 고른 봇이 이미 없어서 오류가 나고, 화면이
// 대화에 머문 채 아무것도 눌리지 않았다. (EasyModeShell.svelte의 apply가 대화 화면을 먼저 치우고 나서 봇을 놓는다.)
// 사용: node page-leave-chat.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const { db } = await api.readDb();
    const modules = ['a', 'b'].map(id => ({ name: `모듈 ${id}`, id: `own-${id}`, description: '', lorebook: [], regex: [], trigger: [], backgroundEmbedding: id === 'b' ? '<div class="own-b">배경</div>' : '' }));
    const ops = [{ op: 'add', path: '/modules', value: modules }, { op: 'add', path: '/language', value: 'ko' }];
    db.characters.forEach((bot, at) => { if (at < 2) ops.push({ op: 'add', path: `/characters/${at}/modules`, value: [modules[at].id] }); });
    const status = (await api.patchDb(ops, serverHash(db))).status;
    const own = db.characters.slice(0, 2).map(bot => bot.chaId);
    const app = await appPage(base);
    const { page, press, errors } = app;
    ok('the app opens', status === 200 && await app.open());
    const start = async () => { await sleep(600); await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click()); return until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); };
    for (const id of own) {
        await app.openWork(id);
        const opened = Boolean(await start());
        await sleep(800);
        await page.$eval('[data-easy-chat] header button[aria-label="뒤로"]', button => button.click());
        const work = Boolean(await until(() => page.$('[data-easy-detail]'), 6000)) && !(await page.$('[data-easy-chat]'));
        ok(`easy mode: back from the chat of a bot with its own module (${own.indexOf(id) + 1})`, opened && work && !errors.length, errors.join(' | '));
        if (!work) { errors.length = 0; break; }
        await start();
        await sleep(800);
        await press('[data-easy-chat] [data-easy-go-home]');
        ok('… and straight home', Boolean(await until(() => page.$('[data-easy-home]'), 6000)) && !(await page.$('[data-easy-chat]')) && !errors.length, errors.join(' | '));
    }

    // ---- 원래 화면: 봇을 열고 홈으로, 두 번
    await app.shut();
    await page.goto(`${base}/?classic`, { waitUntil: 'domcontentloaded' });
    const names = db.characters.slice(0, 2).map(bot => bot.name);
    // (the sidebar's button of the bot: its name is written in it, or is what it is called)
    const pick = async name => page.evaluate(want => { const hit = [...document.querySelectorAll('button, [role="button"]')].find(item => item.offsetParent && [item.getAttribute('aria-label'), item.getAttribute('title'), item.innerText].some(text => (text || '').trim().split('\n')[0].trim() === want)); hit?.click(); return Boolean(hit); }, name);
    const shown = () => page.$('textarea.text-input-area');
    const goHome = async () => {
        // (the list button at the top of the sidebar opens the menu that has the house in it)
        const house = () => page.evaluate(() => { const button = [...document.querySelectorAll('svg.lucide-house, svg.lucide-home')].map(icon => icon.closest('button')).find(item => item?.offsetParent); button?.click(); return Boolean(button); });
        if (await house()) return true;
        await page.evaluate(() => [...document.querySelectorAll('svg.lucide-list')].map(icon => icon.closest('button')).find(item => item?.offsetParent)?.click());
        return until(house, 5000);
    };
    for (const name of names) {
        await page.keyboard.press('Escape');
        const picked = await until(() => pick(name), 30000);
        const chat = Boolean(await until(shown, 15000));
        await sleep(1000);
        const home = await goHome();
        ok(`the classic screen: home from the chat of a bot with its own module (${names.indexOf(name) + 1})`, Boolean(picked) && chat && Boolean(home) && Boolean(await until(async () => !(await shown()), 6000)) && !errors.length, `${Boolean(picked)} ${chat} ${Boolean(home)} ${errors.join(' | ')}`);
        await sleep(800);
    }
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
