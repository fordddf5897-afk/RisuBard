'use strict';
// 플러그인의 설정 · 권한(g47)을 실제 앱에서 본다: 옆 창 안에서 열리는지, 묻는 창의 "계속 허용", 다시 열어도·나흘이 지나도 묻지 않는지,
// 여러 플러그인의 권한을 한꺼번에 정하기(g48), 같은 id의 버튼을 둘 넣는 플러그인(g48: 전에는 옆 창이 each_key_duplicate로 멈췄다),
// 아니오가 앱을 다시 열 때까지 듣는지, 막으면 정말 못 쓰는지(모델, 앱 화면), 묻기로 돌리면 다시 묻는지, 코드가 바뀌면 한 번 다시 묻는지, 앱에서 업데이트하면 허용이 이어지고 3일은 다시 시작되지 않는지(g56), RisuBard 설정의 방패 버튼, 설정값 고치기, 폰.
// 플러그인은 시험용 가짜다(실제 모델에는 아무것도 가지 않는다).
// 사용: node page-easy-permissions.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const plugin = version => ({
    name: 'pm', displayName: '가짜 PM', arguments: { api_key: 'string', turns: 'int', mode: ['빠르게', '꼼꼼하게'], hidden_state: 'string', loud: 'int' }, realArg: { api_key: 'abc', turns: 3, mode: '빠르게', hidden_state: 'x', loud: '0' },
    argMeta: { api_key: { name: '열쇠 이름', description: '시험용 값' }, loud: { checkbox: '크게 말하기' } }, version: '3.0', customLink: [], enabled: true, versionOfPlugin: `1.0.${version}`, updateURL: '',
    script: `//@name pm\n//@display-name 가짜 PM\n//@api 3.0\n//@version 1.0.${version}\n(async () => { for (const name of ['main', 'sub']) await risuai.addProvider('[PM] ' + name, async () => { console.log('PMCALL ' + name); return { success: true, content: name === 'main' ? '주 모델의 답이에요.' : 'NONE' } }, { model: { name: '[PM] ' + name, shortName: '[PM] ' + name, fullName: '[PM] ' + name } }); const root = await risuai.getRootDocument(); console.log('PMROOT ' + (root ? 'yes' : 'no')); })();\n`,
});
// puts a button into the settings menu and one into the side menu under one id, as some plugins do
const twice = { name: 'twice', displayName: '두 버튼', arguments: {}, realArg: {}, argMeta: {}, version: '3.0', customLink: [], enabled: true, versionOfPlugin: '1', updateURL: '',
    script: `//@name twice\n//@api 3.0\n(async () => { await risuai.registerSetting('설정에서 열기', () => {}, '', 'none', 'same'); await risuai.registerButton({ name: '메뉴에서 열기', icon: '', iconType: 'none', location: 'hamburger', id: 'same' }, () => {}); globalThis.later = async () => { await risuai.getDatabase(); await risuai.getRootDocument(); }; })();\n` };
const older = { name: 'older', displayName: '구형', arguments: {}, realArg: {}, argMeta: {}, version: '2.1', customLink: [], enabled: false, script: '' };
const STATE = 'cache/plugin-permissions/state.json';

(async () => {
    const patch = async ops => { const api = await client(base).login(); return (await api.patchDb(ops, serverHash((await api.readDb()).db))).status; };
    // (one sign-in for all the looking: the server takes only ten in thirty seconds)
    const reader = await client(base).login();
    const readKept = async key => { const api = reader; const answer = await fetch(`${base}/api/read`, { headers: api.headers({ 'file-path': Buffer.from(key).toString('hex') }) }); const text = await answer.text(); return text ? JSON.parse(text) : null; };
    const app = await appPage(base);
    const { page, press, errors } = app;
    const calls = []; const roots = [];
    page.on('console', message => { const call = /^PMCALL (\w+)/.exec(message.text()); if (call) calls.push(call[1]); const root = /^PMROOT (\w+)/.exec(message.text()); if (root) roots.push(root[1]); });
    const question = () => page.evaluate(() => { const box = [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].find(item => /플러그인 pm/.test(item.innerText)); return box ? box.innerText.replace(/\s+/g, ' ').trim() : ''; });
    const kinds = text => (/Provider/.test(text) ? 'provider' : /Document/.test(text) ? 'mainDom' : '?');
    // answers whatever is asked for a while; returns what was asked
    // (`enough`: once this holds, a second more is looked for another question, and that is all)
    const answering = async (answers, ms, enough = null) => { const asked = []; let end = Date.now() + ms; while (Date.now() < end) { if (enough && await enough(asked)) { end = Math.min(end, Date.now() + 1200); enough = null; } const text = await question(); if (text) { const kind = kinds(text); asked.push(kind); await app.choose(answers[kind]); await until(async () => !(await question()) || kinds(await question()) !== kind, 3000); } await sleep(120); } return asked; };
    const openChat = async () => { await app.openWork(await page.$eval('[data-easy-work-card]', item => item.getAttribute('data-easy-work-card'))); await sleep(600); await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click()); return until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); };
    const send = async words => { await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.focus()); await page.keyboard.type(words); await page.keyboard.press('Enter'); };
    const replies = () => page.$$eval('[data-easy-chat] .chattext', list => list.filter(item => item.innerText.includes('주 모델의 답이에요.')).length);
    const ALWAYS = '계속 허용 (다시 묻지 않기)', DAYS = '3일 동안 허용', YES = '허용', NO = '아니오';
    const openPlugin = async () => { if (!(await page.$('[data-easy-side]'))) { await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons]'), 8000); } await press('[data-easy-addons-tab="plugins"]'); await until(() => page.$('[data-easy-plugin="pm"]'), 8000); if (!(await page.$('[data-easy-plugin-edit-open]'))) await press('[data-easy-plugin="pm"] [data-easy-plugin-open]'); await until(() => page.$('[data-easy-plugin-edit-open]'), 5000); await press('[data-easy-plugin-edit-open]'); return until(() => page.$('[data-easy-plugin-edit="pm"] [data-easy-permission="provider"]'), 8000); };
    const stands = kind => page.$eval(`[data-easy-permission="${kind}"]`, item => `${item.getAttribute('data-easy-permission-now')}: ${item.querySelector('[data-easy-permission-standing]').innerText.trim()}`);
    const pick = async (kind, choice) => { await until(() => page.$(`[data-easy-permission="${kind}"] [data-easy-permission-choice="${choice}"]:not([disabled])`), 5000); await press(`[data-easy-permission="${kind}"] [data-easy-permission-choice="${choice}"]`); await sleep(700); };
    const chatError = pattern => until(() => page.evaluate(source => [...document.querySelectorAll('[data-sonner-toast], [role="alertdialog"], [role="dialog"], .chattext')].map(item => item.innerText.replace(/\s+/g, ' ')).find(line => new RegExp(source).test(line)) || '', pattern), 12000);
    const clear = async () => { for (let i = 0; i < 4; i++) { if (!(await page.$('[role="alertdialog"], [role="dialog"]'))) return; await app.answer(/^(확인|ok|닫기)$/); await sleep(300); } };

    const status = await patch([{ op: 'add', path: '/plugins', value: [plugin(0), twice, older] }, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 },
        { op: 'add', path: '/aiModel', value: 'pluginmodel:::[PM] main' }, { op: 'add', path: '/subModel', value: 'pluginmodel:::[PM] sub' }, { op: 'add', path: '/risuBardAnalysisTurnInterval', value: 1 }]);
    ok('the app opens', status === 200 && await app.open());

    // ---- 묻는 창: 아니오는 앱을 다시 열 때까지
    const first = await until(question, 15000);
    ok('the question has the app\'s own words, and tells where it can be changed later', /메인 Document에 접근/.test(first) && /옆 창 → 플러그인/.test(first) && /허용/.test(first), first.slice(0, 200));
    await sleep(600); await page.keyboard.press('Enter'); await sleep(400);
    ok('an Enter meant for the chat does not answer it', Boolean(await question()));
    await app.choose(YES); await sleep(400);
    await openChat();
    await send('첫 말');
    const refusedAsk = await answering({ provider: NO, mainDom: YES }, 7000);
    const why = await chatError('모델 부르기');
    ok('아니오: asked once for all of it, the plugin\'s model is not called, and the chat says why', refusedAsk.join() === 'provider' && calls.length === 0 && /가짜 PM/.test(why) && /설정 · 권한/.test(why), `${refusedAsk} / ${calls} / ${why.slice(0, 160)}`);
    await clear();
    await send('둘째 말');
    const again = await answering({ provider: NO, mainDom: YES }, 5000);
    ok('the next message is not asked about again', again.length === 0 && calls.length === 0, `${again} / ${calls}`);
    await clear();

    // ---- 계속 허용
    await app.shut(); await app.open(); await openChat();
    await send('셋째 말');
    const always = await answering({ provider: ALWAYS, mainDom: YES }, 9000, () => calls.includes('main'));
    ok('opened again it asks anew; 계속 허용: the answer comes', always.join() === 'provider' && calls.includes('main') && await until(async () => (await replies()) >= 1, 8000), `${always} / ${calls}`);
    const kept = await until(async () => (await readKept('cache/bangju-plugin-permissions.json'))?.pm?.provider, 8000);
    ok('it is written down for this code of the plugin', kept?.choice === 'allow' && /^[0-9a-f]{64}$/.test(kept.code), JSON.stringify(kept));
    await app.shut(); await sleep(1000);
    { const api = await client(base).login(); await api.readDb(); const state = await readKept(STATE); for (const item of state?.cache ?? []) if (typeof item[1] === 'number') item[1] -= 4 * 86400000; if (state) await api.writeKey(STATE, Buffer.from(JSON.stringify(state))); }
    calls.length = 0;
    await app.open(); await openChat(); await send('넷째 말');
    const later = await answering({ provider: NO, mainDom: NO }, 7000, () => calls.includes('main'));
    ok('four days later nothing is asked, and it works', later.length === 0 && calls.includes('main'), `${later} / ${calls}`);

    // ---- 옆 창 안의 설정 · 권한
    const dialogs = () => page.$$eval('[role="dialog"], [role="alertdialog"]', list => list.length);
    ok('설정 · 권한 opens inside the panel, not as a popup, with the chat still beside it', Boolean(await openPlugin()) && await dialogs() === 0 && Boolean(await page.$('[data-easy-side-docked] [data-easy-panel-page]')) && Boolean(await page.$('[data-easy-chat] textarea.text-input-area')));
    const used = await page.$$eval('[data-easy-plugin-edit] section > ul [data-easy-permission]', list => list.map(item => item.getAttribute('data-easy-permission')).join());
    ok('it shows the permissions this plugin uses, the others folded away', used === 'provider,mainDom' && (await page.$$('[data-easy-permission-others] [data-easy-permission]')).length === 8 && await page.$eval('[data-easy-permission-others]', box => !box.open), used);
    ok('and how each stands', /^allow: 묻지 않고 허용합니다/.test(await stands('provider')) && /^ask: 허용해 두었습니다/.test(await stands('mainDom')), `${await stands('provider')} | ${await stands('mainDom')}`);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

    // ---- 막기: 준 것을 거둔다
    calls.length = 0;
    await pick('provider', 'block');
    await send('다섯째 말');
    const blockedAsk = await answering({ provider: YES, mainDom: YES }, 5000);
    ok('막기 takes the model away at once, without a question', blockedAsk.length === 0 && calls.length === 0 && Boolean(await chatError('모델 부르기')), `${blockedAsk} / ${calls}`);
    await clear();
    await pick('provider', 'allow');
    roots.length = 0;
    await pick('mainDom', 'block');
    ok('막기 on what the plugin already holds (the app\'s screen): the plugin is started again and does not get it', await until(() => roots.length > 0, 10000) && roots.join() === 'no', roots.join());
    roots.length = 0;
    await pick('mainDom', 'ask');
    const anew = await answering({ provider: NO, mainDom: YES }, 6000, () => roots.length > 0);
    ok('묻기: it is asked again, although it had been allowed before', anew.join() === 'mainDom' && roots.join() === 'yes', `${anew} / ${roots}`);
    calls.length = 0;
    await clear(); await send('여섯째 말');
    ok('허용 again: the answer comes', (await answering({ provider: NO, mainDom: NO }, 6000, () => calls.includes('main'))).length === 0 && calls.includes('main'), String(calls));

    // ---- 설정값
    await page.$eval('[data-easy-plugin-setting="api_key"] input', box => { box.focus(); box.select(); }); await page.keyboard.type('새 값');
    await page.select('[data-easy-plugin-setting="mode"] select', '꼼꼼하게').catch(() => {});
    await page.$eval('[data-easy-plugin-setting="loud"] button, [data-easy-plugin-setting="loud"] input, [data-easy-plugin-setting="loud"] label', item => item.click());
    const saved = await until(async () => { const now = (await reader.readDb()).db.plugins[0].realArg; return now.api_key === '새 값' && now.loud === '1' ? now : null; }, 15000);
    const shownSettings = await page.$$eval('[data-easy-plugin-setting]', list => list.map(item => item.getAttribute('data-easy-plugin-setting')).join());
    ok('the plugin\'s settings are there and saved as they are changed; hidden ones are not shown', saved?.mode === '꼼꼼하게' && saved?.turns === 3 && saved?.hidden_state === 'x' && shownSettings === 'api_key,turns,mode,loud', `${JSON.stringify(saved)} ${shownSettings}`);
    await page.keyboard.press('Escape'); await sleep(300);
    ok('Esc goes back to the list, and the panel stays', !(await page.$('[data-easy-panel-page]')) && Boolean(await page.$('[data-easy-plugin="pm"]')));

    // ---- 같은 id의 버튼 둘
    await press('[data-easy-plugin="twice"] [data-easy-plugin-open]'); await sleep(500);
    const runs = await page.$$eval('[data-easy-plugin-run]', list => list.map(item => item.textContent.trim()).join());
    ok('a plugin with two buttons under one id: both are there, and the panel does not break', runs === '메뉴에서 열기,설정에서 열기' && errors.length === 0, `${runs} ${errors.join(' | ')}`);

    // ---- 여러 플러그인을 한꺼번에
    const together = kind => page.$eval(`[data-easy-plugin-permissions] [data-easy-permission="${kind}"]`, item => `${item.getAttribute('data-easy-permission-now')}: ${item.querySelector('[data-easy-permission-who]').innerText.trim()}`);
    const keptNow = async () => { const all = await readKept('cache/bangju-plugin-permissions.json'); return Object.fromEntries(Object.entries(all ?? {}).map(([name, own]) => [name, Object.entries(own).map(([kind, one]) => `${kind}=${one.choice}`).sort().join()])); };
    for (const name of ['pm', 'twice', 'older']) await press(`[data-easy-plugin="${name}"] [data-easy-addon-box]`);
    await until(() => page.$('[data-easy-bulk="permissions"]'), 5000); await press('[data-easy-bulk="permissions"]');
    await until(() => page.$('[data-easy-plugin-permissions] [data-easy-permission-all="allow"]:not([disabled])'), 8000);
    const offered = await page.$$eval('[data-easy-plugin-permissions] [data-easy-permission]', list => list.map(item => item.getAttribute('data-easy-permission')).join());
    ok('several picked: one line for each permission their code uses, with who uses it; an older plugin is named apart', offered === 'provider,db,mainDom' && await together('provider') === 'allow: 쓰는 플러그인 1개: 가짜 PM' && await together('mainDom') === 'ask: 쓰는 플러그인 2개: 가짜 PM, 두 버튼' && /구형$/.test(await app.text('[data-easy-permission-older]')), `${offered} | ${await together('provider')} | ${await together('mainDom')}`);
    if (process.env.SHOT_MANY) await page.screenshot({ path: process.env.SHOT_MANY });
    await press('[data-easy-permission="db"] [data-easy-permission-choice="block"]');
    ok('one line changes only those who use it', await until(async () => { const now = await keptNow(); return now.twice === 'db=block' && !/db=/.test(now.pm); }, 8000), JSON.stringify(await keptNow()));
    await press('[data-easy-permission-all="allow"]');
    const allWords = await app.asked(); await app.answerNo(); await app.noQuestion();
    ok('아래를 모두 허용 names every one of them first, and 아니오 changes nothing', /모델 부르기: 가짜 PM/.test(allWords) && /저장 자료 읽기: 두 버튼/.test(allWords) && /앱 화면 만지기: 가짜 PM, 두 버튼/.test(allWords) && /요금/.test(allWords) && (await keptNow()).twice === 'db=block', allWords.replace(/\s+/g, ' ').slice(0, 300));
    if (process.env.SHOT_ASK) { await press('[data-easy-permission-all="allow"]'); await app.asked(); await page.screenshot({ path: process.env.SHOT_ASK }); await app.answerNo(); await app.noQuestion(); }
    await press('[data-easy-permission-all="allow"]'); await app.asked(); await app.answerYes(); await app.noQuestion();
    ok('예: all of them, each for what it uses and nothing more', await until(async () => { const now = await keptNow(); return now.pm === 'mainDom=allow,provider=allow' && now.twice === 'db=allow,mainDom=allow' && !now.older; }, 8000) && /^allow/.test(await together('mainDom')), JSON.stringify(await keptNow()));
    ok('and nothing is asked when the plugins are started again', (await answering({ provider: NO, mainDom: NO }, 4000)).length === 0);
    await press('[data-easy-permission-all="ask"]');
    ok('모두 묻기로 takes it all back', await until(async () => { const now = await keptNow(); return now.pm === 'mainDom=ask,provider=ask' && now.twice === 'db=ask,mainDom=ask'; }, 8000), JSON.stringify(await keptNow()));
    await answering({ provider: YES, mainDom: YES }, 6000, asked => asked.includes('mainDom'));
    await page.keyboard.press('Escape'); await sleep(300);
    ok('Esc goes back to the list with the picks still there', !(await page.$('[data-easy-panel-page]')) && (await page.$$('[data-easy-addon-picked="true"]')).length === 3, String((await page.$$('[data-easy-addon-picked="true"]')).length));
    // (an off plugin used to go on running when others ran beside it: every other one was passed over)
    await press('[data-easy-plugin="twice"] [data-easy-plugin-switch] button');
    if (!(await page.$('[data-easy-plugin-run]'))) await press('[data-easy-plugin="twice"] [data-easy-plugin-open]');
    await answering({ provider: YES, mainDom: YES }, 5000);
    ok('a plugin that is turned off really stops: its buttons are gone', await until(async () => !(await page.$('[data-easy-plugin-run]')), 6000) && await page.$eval('[data-easy-plugin="twice"]', item => item.getAttribute('data-easy-plugin-on')) === 'false');
    await openPlugin(); await pick('provider', 'allow'); await page.keyboard.press('Escape'); await sleep(300);

    // ---- RisuBard의 플러그인 설정에 있는 방패 버튼: 거기서 권한을 고르는 창(1.1.11부터 있음)은 뜨지 않고, 여기서 정한다는 안내와 초기화가 나온다
    const beforeReset = await keptNow();
    await press('[data-easy-addons-manage]'); await until(() => page.$('[data-plugin-permissions="pm"]'), 15000);
    await press('[data-plugin-permissions="pm"]');
    const shield = await app.asked(); await sleep(400);
    const buttons = await page.evaluate(() => [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].map(item => item.textContent.trim()).filter(Boolean).join());
    ok('the shield button in RisuBard\'s own plugin settings does not open a second place to choose permissions: it says where they are chosen, and offers the reset', /"가짜 PM"의 권한/.test(shield) && /권한은 간편 모드에서 정합니다\./.test(shield) && /옆 창 → 플러그인 → 이름 → 설정 · 권한/.test(shield)
        && !/신뢰/.test(shield) && !(await page.$('[data-plugin-permission-list]')) && buttons === '권한 응답 초기화,취소', `${shield.replace(/\s+/g, ' ')} / ${buttons}`);
    if (process.env.SHOT_SHIELD) await page.screenshot({ path: process.env.SHOT_SHIELD });
    await app.choose('취소'); await app.noQuestion(); await sleep(1500);
    const untouched = await keptNow();
    await press('[data-plugin-permissions="pm"]'); await app.asked(); await app.choose('권한 응답 초기화'); await app.noQuestion();
    const forgotten = await until(async () => { const now = await keptNow(); return now.pm === undefined ? now : null; }, 8000);
    ok('취소 changes nothing; the reset clears what was chosen here too, for that plugin only', /provider=allow/.test(beforeReset.pm) && JSON.stringify(untouched) === JSON.stringify(beforeReset) && forgotten !== null && forgotten?.twice === beforeReset.twice, `${JSON.stringify(beforeReset)} → ${JSON.stringify(untouched)} → ${JSON.stringify(forgotten)}`);
    await press('[data-settings-close]'); await until(() => page.$('[data-easy-home], [data-easy-chat], [data-easy-detail]'), 15000); await sleep(500);
    await openPlugin(); await pick('provider', 'allow'); await page.keyboard.press('Escape'); await sleep(300);

    // ---- 앱의 업데이트가 아닌 길로 코드가 바뀜(저장 자료를 바깥에서 고침)
    await app.shut(); await sleep(1500);
    await patch([{ op: 'replace', path: '/plugins', value: [plugin(1), twice, older] }]);
    await app.open();
    const atStart = await answering({ provider: DAYS, mainDom: YES }, 8000, asked => asked.includes('mainDom'));
    await openChat(); await send('일곱째 말');
    const updated = [...atStart, ...await answering({ provider: DAYS, mainDom: YES }, 9000, asked => asked.includes('provider'))];
    ok('the plugin\'s code changed in some other way than an update in the app: each is asked once more', [...updated].sort().join() === 'mainDom,provider', updated.join());
    const after = await until(async () => { const now = (await readKept('cache/bangju-plugin-permissions.json'))?.pm?.provider; return now?.code !== kept.code ? now : null; }, 8000);
    ok('and what was 계속 허용 is so for the new code after any yes', after?.choice === 'allow', JSON.stringify(after));

    // ---- 앱에서 업데이트(g56): 허용은 새 코드로 이어지고, 새로 생긴 권한만 묻는다. 3일은 처음 허용한 때부터 센다
    await app.shut(); await sleep(1500);
    const DAY = 86400000;
    const asks = version => `//@name asks\n//@display-name 묻는 플러그인\n//@api 3.0\n//@version ${version}.0.0\n(async () => { const got = []; got.push('db ' + Boolean(await risuai.getDatabase())); let mine = false; await risuai.addRisuReplacer('beforeRequest', async list => list); got.push('replacer'); ${version > 1 ? "got.push('dbWrite ' + await risuai.requestPluginPermission('dbWrite'));" : ''} console.log('ASKS${version} ' + got.join(', ')); })();\n`;
    const updates = require('node:http').createServer((request, response) => { response.setHeader('access-control-allow-origin', '*'); response.setHeader('access-control-allow-headers', '*'); response.end(request.method === 'OPTIONS' ? '' : asks(2)); });
    await new Promise(done => updates.listen(0, '127.0.0.1', done));
    const updateAt = `http://127.0.0.1:${updates.address().port}/asks.js`;
    await patch([{ op: 'replace', path: '/plugins', value: [{ name: 'asks', displayName: '묻는 플러그인', arguments: {}, realArg: {}, argMeta: {}, version: '3.0', customLink: [], enabled: true, versionOfPlugin: '1.0.0', updateURL: updateAt, script: asks(1) }] }]);
    const ran = []; page.on('console', message => { const one = /^ASKS(\d) (.*)/.exec(message.text()); if (one) ran.push(`${one[1]}: ${one[2]}`); });
    const askedOf = () => page.evaluate(() => { const box = [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].find(item => /플러그인 asks/.test(item.innerText)); return box ? box.innerText.replace(/\s+/g, ' ').trim() : ''; });
    const what = text => (/수정할 권한/.test(text) ? 'dbWrite' : /데이터베이스/.test(text) ? 'db' : 'replacer');
    const settle = async (answers, ms, enough) => { const seen = []; let end = Date.now() + ms; while (Date.now() < end) { if (enough && enough()) { end = Math.min(end, Date.now() + 1500); enough = null; } const text = await askedOf(); if (text) { const kind = what(text); seen.push(kind); await app.choose(answers[kind]); await until(async () => { const now = await askedOf(); return !now || what(now) !== kind; }, 3000); } await sleep(120); } return seen; };
    await app.open();
    const firstTime = await settle({ db: DAYS, replacer: ALWAYS }, 15000, () => ran.length === 1);
    ok('a plugin that asks for two things: one is given for three days, one for good', firstTime.join() === 'db,replacer' && ran.join() === '1: db true, replacer', `${firstTime} / ${ran}`);
    // two days go by
    const ago = async days => { const api = await client(base).login(); await api.readDb(); const state = await readKept(STATE); for (const item of state.cache) if (typeof item[1] === 'number') item[1] -= days * DAY; const wrote = await api.writeKey(STATE, Buffer.from(JSON.stringify(state))); if (wrote !== 200) ok('the days could be moved', false, String(wrote)); };
    await until(async () => (await readKept('cache/bangju-plugin-permissions.json'))?.asks?.replacer?.choice === 'allow', 8000);
    await app.shut(); await sleep(1000);
    await ago(2); ran.length = 0;
    await app.open(); await settle({ db: NO, replacer: NO, dbWrite: NO }, 9000, () => ran.length === 1);
    if (!(await page.$('[data-easy-side]'))) { await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons]'), 8000); }
    await press('[data-easy-addons-tab="plugins"]'); await until(() => page.$('[data-easy-plugin="asks"]'), 8000);
    await press('[data-easy-plugin="asks"] [data-easy-plugin-open]'); await until(() => page.$('[data-easy-plugin-check]'), 5000); await press('[data-easy-plugin-check]');
    await until(() => page.$('[data-easy-plugin-update]'), 10000); await press('[data-easy-plugin-update]');
    if (process.env.SHOT_UPDATE) { await sleep(2500); await page.screenshot({ path: process.env.SHOT_UPDATE }); }
    const afterUpdate = await settle({ db: NO, replacer: NO, dbWrite: NO }, 15000, () => ran.some(line => line.startsWith('2:')));
    ok('updated in the app: what was given goes on without a question, and only what is new in the plugin is asked', afterUpdate.join() === 'dbWrite' && ran.join(' | ') === '1: db true, replacer | 2: db true, replacer, dbWrite false', `${afterUpdate} / ${ran.join(' | ')}`);
    await sleep(1500);
    await app.shut(); await sleep(1000);
    const grants = (await readKept(STATE)).cache.filter(item => /_db_lastGrantTime$/.test(item[0])).map(item => item[1]);
    ok('the update did not start the three days anew: the new code has the day of the old one', grants.length === 2 && grants[0] === grants[1] && Date.now() - grants[0] > 1.9 * DAY, grants.map(at => ((Date.now() - at) / DAY).toFixed(2)).join());
    await ago(1.5); ran.length = 0;
    await app.open();
    const threeDays = await settle({ db: DAYS, replacer: NO, dbWrite: NO }, 12000, () => ran.length === 1);
    ok('three and a half days after it was first given it is asked again; what was given for good is not', threeDays.includes('db') && !threeDays.includes('replacer'), threeDays.join());
    updates.close();
    await app.shut(); await sleep(1000);
    await patch([{ op: 'replace', path: '/plugins', value: [plugin(1), twice, older] }]);

    // ---- 폰
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await openPlugin();
    const fits = await page.evaluate(() => { const panel = document.querySelector('[data-easy-side] nav').getBoundingClientRect(); return [...document.querySelectorAll('[data-easy-plugin-edit] section > ul button, [data-easy-panel-back]')].every(item => { const at = item.getBoundingClientRect(); return at.left >= panel.left - 1 && at.right <= panel.right + 1; }); });
    if (process.env.SHOT_PHONE) await page.screenshot({ path: process.env.SHOT_PHONE });
    await press('[data-easy-panel-back]'); await sleep(300);
    ok('on a phone it fits, and ← goes back', fits && !(await page.$('[data-easy-panel-page]')) && Boolean(await page.$('[data-easy-plugin="pm"]')));
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
