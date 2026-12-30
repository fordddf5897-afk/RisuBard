'use strict';
// 플러그인을 켜고 끌 때(g49)를 실제 앱에서 본다. 앱은 하나를 끄더라도 플러그인을 모두 내렸다가 다시 올린다.
//   · 답을 만드는 중에 다른 플러그인을 끄면: 답은 끝까지 오고, 그다음에 꺼진다(전에는 답이 끝나지 않았다)
//   · 끈 뒤에도 플러그인의 모델이 그대로 되는지(전에는 "Unknown Plugin"이 났다), 주고받는 글을 바꾸는 플러그인이 있어도 말이 나가는지(전에는 앱을 다시 열 때까지 막혔다)
//   · 앱이 답을 만드는 중에 플러그인을 바로 내리면(RisuBard의 플러그인 설정, 플러그인 업데이트): 기다리지 않고 까닭을 말한다
//   · 연달아 끄면 마지막 것까지 정말 꺼진다
//   · 모델에 도구(MCP)를 주던 플러그인을 끄면 그 도구도 거둬지고, 다음 말이 나간다
// 플러그인은 시험용 가짜다(실제 모델에는 아무것도 가지 않는다).
// 사용: node page-plugin-switch.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const plugin = (name, body) => ({ name, arguments: {}, realArg: {}, argMeta: {}, version: '3.0', customLink: [], enabled: true, script: `//@name ${name}\n//@api 3.0\nsetInterval(() => console.log('ALIVE ${name}'), 250);\n(async () => { ${body} })();\n` });

(async () => {
    const api = await client(base).login();
    const pm = plugin('pm', `for (const n of ['main', 'sub']) await risuai.addProvider('[PM] ' + n, async arg => { const last = arg.prompt_chat.filter(item => item.role === 'user').at(-1); const slow = JSON.stringify(last ?? '').includes('천천히'); if (n === 'main') console.log('CALL ' + (slow ? 'slow' : 'quick')); await new Promise(done => setTimeout(done, slow && n === 'main' ? 5000 : 200)); return { success: true, content: n === 'main' ? '답이에요.' : 'NONE' }; }, {});`);
    const words = plugin('words', `await risuai.addRisuReplacer('beforeRequest', async list => { console.log('REPLACED'); return list; }); await risuai.addRisuScriptHandler('display', async text => text);`);
    // starts all plugins again at once when it is told to, like the app's own plugin settings do
    const hasty = plugin('hasty', `await risuai.registerSetting('모두 다시 켜기', async () => { console.log('HASTY'); await risuai.loadPlugins(); }, '', 'none', 'again');`);
    // gives the model a tool, through a module that is on everywhere (as some plugins do)
    const tool = plugin('tool', `await risuai.registerMCP({ identifier: 'plugin:tool', name: '도구', version: '1', description: '' }, async () => { console.log('TOOLS'); return [{ name: 'dice', description: '주사위', inputSchema: { type: 'object', properties: {} } }]; }, async () => [{ type: 'text', text: '6' }]);`);
    const list = [tool, plugin('a', ''), pm, plugin('b', ''), words, hasty, plugin('c', '')];
    const module = { name: '도구 모듈', id: 'm-tool', description: '', lorebook: [], regex: [], trigger: [], assets: [], mcp: { url: 'plugin:tool' } };
    const status = (await api.patchDb([{ op: 'add', path: '/plugins', value: list }, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 },
        { op: 'add', path: '/modules', value: [module] }, { op: 'add', path: '/enabledModules', value: ['m-tool'] },
        { op: 'add', path: '/aiModel', value: 'pluginmodel:::[PM] main' }, { op: 'add', path: '/subModel', value: 'pluginmodel:::[PM] sub' }], serverHash((await api.readDb()).db))).status;
    const app = await appPage(base);
    const { page, press, errors } = app;
    let alive = new Set(); const said = [];
    page.on('console', message => { const text = message.text(); const one = /^ALIVE (\w+)/.exec(text); if (one) alive.add(one[1]); else if (/^(CALL|REPLACED|HASTY|TOOLS)/.test(text)) said.push(text); });
    const running = async () => { alive = new Set(); await sleep(900); return [...alive].sort().join(); };
    // whatever the plugins ask for is allowed
    const calm = async (ms, enough = null) => { const end = Date.now() + ms; while (Date.now() < end) { if (enough && await enough()) return true; if (await page.$('[role="dialog"], [role="alertdialog"]')) await app.choose('계속 허용 (다시 묻지 않기)') || await app.choose('허용'); await sleep(120); } return enough ? Boolean(await enough()) : true; };
    const answers = () => page.$$eval('[data-easy-chat] .chattext', items => items.filter(item => item.innerText.includes('답이에요.')).length);
    const send = async text => { await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.focus()); await page.keyboard.type(text); await page.keyboard.press('Enter'); };
    const flip = name => press(`[data-easy-plugin="${name}"] [data-easy-plugin-switch] button`);
    const notes = () => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast], [role="alertdialog"], [role="dialog"], .chattext')].map(item => item.innerText.replace(/\s+/g, ' ')).join(' // '));

    ok('the app opens', status === 200 && await app.open());
    await calm(2500);
    await app.openWork(await page.$eval('[data-easy-work-card]', item => item.getAttribute('data-easy-work-card'))); await sleep(500);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
    await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000);
    if (!(await page.$('[data-easy-side]'))) await press('[data-easy-addons-handle]');
    await press('[data-easy-addons-tab="plugins"]'); await until(() => page.$('[data-easy-plugin="a"]'), 8000);
    ok('all of the plugins run', await running() === 'a,b,c,hasty,pm,tool,words');

    // ---- 답을 만드는 중에
    await send('천천히 말해 줘');
    await calm(8000, () => said.includes('CALL slow')); await sleep(600);
    await flip('a');
    const told = await until(async () => /끝나면 플러그인을 켜고 끈 것을/.test(await notes()), 3000);
    const meanwhile = await running();
    ok('turned off in the middle of an answer: it is said that it waits, and all of them still run', told && meanwhile === 'a,b,c,hasty,pm,tool,words' && await answers() === 0, meanwhile);
    ok('the answer comes to its end', await calm(12000, async () => await answers() === 1));
    ok('then the plugin is off, and only that one', await until(async () => await running() === 'b,c,hasty,pm,tool,words', 9000), await running());

    // ---- 끈 뒤에
    said.length = 0;
    await calm(800); await send('다음 말');
    ok('the model of the other plugin still answers, and the plugin that changes what is sent is asked once', await calm(12000, async () => await answers() === 2) && said.filter(line => line === 'REPLACED').length >= 1 && said.filter(line => line === 'CALL quick').length === 1, said.join());

    // ---- 연달아
    await flip('b'); await flip('c');
    ok('two turned off one right after the other: both are', await until(async () => await running() === 'hasty,pm,tool,words', 9000), await running());
    await flip('a');
    ok('and one turned on again runs', await until(async () => await running() === 'a,hasty,pm,tool,words', 9000), await running());

    // ---- 앱이 바로 내릴 때
    await press('[data-easy-plugin="hasty"] [data-easy-plugin-open]'); await until(() => page.$('[data-easy-plugin-run="again"]'), 5000);
    said.length = 0;
    await send('천천히 말해 줘');
    await calm(8000, () => said.includes('CALL slow')); await sleep(500);
    await page.$eval('[data-easy-plugin-run="again"]', button => button.click());
    // (the app tries again by itself, and may find the model not there yet: then it says that instead)
    ok('when the app takes the plugins down at once, the answer ends with an error instead of never', await calm(6000, async () => /답을 끝까지 받지 못했습니다|Unknown Plugin/.test(await notes())), (await notes()).slice(-200));
    for (let i = 0; i < 4 && await page.$('[role="alertdialog"], [role="dialog"]'); i++) { await app.answer(/^(확인|ok|닫기)$/); await sleep(300); }
    await calm(1500); await send('다시 말해 줘');
    ok('and the next message is answered', await calm(12000, async () => await answers() === 3), String(await answers()));

    // ---- 도구를 주던 플러그인을 끈 뒤: 남아 있으면 앱이 그 도구의 목록을 끝없이 기다려서 아무 말도 나가지 않는다
    const toolsAsked = said.includes('TOOLS');
    if (!(await page.$('[data-easy-plugin="tool"]'))) { if (!(await page.$('[data-easy-side]'))) await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons-tab="plugins"]'), 8000); await press('[data-easy-addons-tab="plugins"]'); await until(() => page.$('[data-easy-plugin="tool"]'), 8000); }
    await flip('tool');
    await until(async () => await running() === 'a,hasty,pm,words', 9000);
    said.length = 0;
    await send('도구 없이 말해 줘');
    ok('a plugin that gave the model a tool is turned off: its tool is gone with it, and the next message is answered', toolsAsked && await calm(12000, async () => await answers() === 4) && !said.includes('TOOLS'), `${toolsAsked} / ${await answers()} / ${said.join()}`);
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
