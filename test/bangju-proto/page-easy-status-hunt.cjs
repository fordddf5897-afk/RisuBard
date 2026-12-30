'use strict';
// 상태창 찾기(g51)와 대화 곁의 상태창을 실제 앱에서 본다.
//   · 작품 관리 → 상태창 찾기: 쓰는 작품, 보관함의 봇, 모듈, 플러그인을 있음 / 있을 수도 있음 / 없음으로 맞게 나누는지. 누르기 전에는 아무것도 묻지 않는지
//   · 보관함에서 꺼내지 않고, 저장 자료를 바꾸지 않고, 모델도 밖의 사이트도 부르지 않는지. 결과 복사에 대화의 내용이 들어가지 않는지
//   · 대화 열기로 가면 상태 탭에 바로 나오고, 돌아오면 목록이 그대로인지. 보관함의 봇은 보관함 화면에서 그 이름으로 열리는지
//   · 대화 배경에 깔린 것(모듈)과 플러그인이 입력칸 위에 띄운 것이 상태 탭에 나오는지, 답 안에 있으면 그것이 먼저인지, 버튼이 듣는지, 접기가 없는지, 바뀌면 따라 바뀌는지
//   · 서버가 답하지 못하면 까닭을 말하고 전에 찾은 것은 남는지, 멈추기가 듣는지
//   · (g55) 대화 열기가 상태창을 본 그 대화를 여는지, 전체에 켠 모듈이나 그 대화에만 묶은 모듈이 꾸미는 작품도 있음인지, 상태창 안의 말이 결과에 들어가지 않는지, 보관함의 목록을 못 받으면 말하는지
//   · (g55) 읽지 못한 봇과 맡긴 모듈의 수를 말하는지
// 사용: node page-easy-status-hunt.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const fs = require('node:fs');
const path = require('node:path');
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

const card = '<div class="hud"><div>장소: $1</div><div>시간: $2</div><div>호감도: $3 / 100</div></div>';
const script = { comment: '상태창', in: '\\[상태\\|(.+?)\\|(.+?)\\|(\\d+)\\]', out: card, type: 'editdisplay', ableFlag: false };
const SECRET = '들키면안되는말';
const message = (role, data, at) => ({ role, data, chatId: `m-${role}-${at}`, time: 1700000000000 + at * 1000 });
const chat = (id, texts) => ({ id, name: '대화', note: '', localLore: [], fmIndex: -1, message: texts.flatMap((text, at) => [message('user', 'ㅎ', `${id}${at}`), message('char', text, `${id}${at}`)]) });
const mod = (id, name, more) => ({ id, name, description: '', lorebook: [], regex: [], trigger: [], assets: [], ...more });
const plugin = (name, code) => ({ name, displayName: '', arguments: {}, realArg: {}, argMeta: {}, version: '3.0', customLink: [], enabled: true, script: `//@name ${name}\n//@api 3.0\n(async () => { ${code} })();\n` });
const hud = '<div style="position:fixed;top:4px;left:4px"><div>장소: 배경의 숲</div><div>시간: 새벽</div><button risu-trigger="hud">쉬기</button></div>';

(async () => {
    const api = await client(base).login();
    const got = await api.readDb(); const db = got.db;
    const [a, b, c, d, e, f, g, h, i, j, k, l] = db.characters;
    const plain = { customscript: [], modules: [], triggerscript: [], firstMessage: '안녕.', desc: '', chatPage: 0 };
    Object.assign(a, plain, { name: '비 오는 항구', customscript: [script], chats: [chat('ca', [`${SECRET} [상태|북쪽 항구|저녁|28]`, `${SECRET} [상태|등대|밤|30]`])] });
    Object.assign(b, plain, { name: '글 상자 숲', chats: [chat('cb', [1, 2].map(n => `이야기.\n\n\`\`\`\n[상태창]\n장소: 숲 ${n}\n체력: ${n}/100\n소지품: 활\n\`\`\``))] });
    Object.assign(c, plain, { name: '코드로 그리는 탑', triggerscript: [{ comment: '', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'listenEdit("editDisplay", function(id, text) return text .. "<div>장소: " .. place .. "</div><div>호감도: " .. love .. "</div>" end)' }] }], chats: [chat('cc', ['조용했다.'])] });
    Object.assign(d, plain, { name: '아무것도 없는 방', chats: [chat('cd', ['“장소는 여기야.” 시간이 흘렀다.'])] });
    Object.assign(e, plain, { name: '모듈을 묶은 마을', modules: ['m-tied'], chats: [chat('ce', ['조용했다.'])] });
    Object.assign(f, plain, { name: '휴지통의 봇', customscript: [script], trashTime: Date.now(), chats: [chat('cf', ['.'])] });
    Object.assign(g, plain, { name: '보관된 성 & 탑', customscript: [script], chats: [chat('cg', ['[상태|성|낮|3]'])] });
    Object.assign(h, plain, { name: '보관된 빈 방', chats: [chat('ch', ['조용했다.'])] });
    Object.assign(i, plain, { name: '배경에 깐 섬', modules: ['m-back'], chats: [chat('ci', ['조용했다.'])] });
    Object.assign(j, plain, { name: '적으라는 말만 있는 길', desc: `${SECRET} 매번 답 끝에 상태창을 적는다.`, chats: [chat('cj', ['조용했다.'])] });
    // the chat with the status window is not the one that was open last: that one has no answer yet. In its window somebody says something.
    Object.assign(k, plain, { name: '두 대화의 언덕', chatPage: 0, chats: [{ ...chat('ck-new', []), name: '새 대화' }, chat('ck', [1, 2].map(n => `글.\n\n<div><div>장소: 언덕</div><div>기분: 좋음 ${n}</div><div>관계를 끝내고 싶다</div></div>`))] });
    // drawn by a module that is on for all works; and one by a module tied to its last chat alone
    Object.assign(l, plain, { name: '모두의 모듈로 그리는 다리', chats: [chat('cl', ['글.\n\n[공용|다리|아침]'])] });
    if (db.characters.length < 13) db.characters.push({ ...JSON.parse(JSON.stringify(d)), chaId: 'status-hunt-13' });
    const m = db.characters[12];
    Object.assign(m, plain, { name: '대화에만 묶은 샘', chats: [{ ...chat('cm', ['조용했다.']), modules: ['m-tied'] }] });
    for (const rest of db.characters.slice(13)) Object.assign(rest, plain, { chats: [chat(`x${rest.chaId}`, ['조용했다.'])] });
    db.modules = [mod('m-tied', '상태 모듈', { regex: [script] }), mod('m-back', '배경 모듈', { backgroundEmbedding: hud }), mod('m-pics', '그림 묶음', {}), mod('m-all', '모두의 모듈', { regex: [{ ...script, in: '\\[공용\\|(.+?)\\|(.+?)\\]' }] })];
    db.enabledModules = ['m-pics', 'm-all'];
    db.plugins = [
        plugin('box-plugin', `const draw = async n => risuai.setChatPanel('<div>장소: 플러그인의 집</div><div>시간: ' + n + '시</div><div>호감도: ' + n + '</div>', { id: 'box' }); await draw(3); setTimeout(() => draw(4), 9000);`),
        plugin('draw-plugin', `const later = async () => { const root = await risuai.getRootDocument(); const box = await root.createElement('div'); await box.setInnerHTML('<div>장소: 항구</div><div>시간: 밤</div><div>기분: 좋음</div>'); };`),
        plugin('other-plugin', `console.log('nothing to see');`),
    ];
    const wrote = await api.writeDb(db, got.etag);
    const patched = await api.patchDb([...SUB_MODEL_OPS, { op: 'add', path: '/language', value: 'ko' }], serverHash((await api.readDb()).db));
    const keptModule = await api.post('/api/bangju/addons/keep', { kind: 'modules', name: '맡겨 둔 모듈', record: mod('m-kept', '맡겨 둔 모듈', { regex: [script] }) });
    const keptPlugin = await api.post('/api/bangju/addons/keep', { kind: 'plugins', name: 'kept-plugin', record: plugin('kept-plugin', `risuai.setChatPanel('<div>날짜: ' + d + '</div><div>날씨: ' + w + '</div><div>소지금: ' + m + '</div>')`) });
    await sleep(1500);
    const moved = await api.post('/api/bangju/archive/move', { ids: [g.chaId, h.chaId], direction: 'archive' });
    await sleep(3000);
    ok('works, bots in the archive, modules and plugins are put in', [wrote, patched, keptModule, keptPlugin, moved].every(one => one.status === 200), [wrote, patched, keptModule, keptPlugin, moved].map(one => one.status).join());

    const asked = []; const outside = [];
    const app = await appPage(base, { onRequest: (request, url) => { if (/status-find/.test(url)) asked.push(request.method()); if (/\/proxy2$/.test(url) || !(url.startsWith(base) || /^(data|blob):/.test(url))) outside.push(url); return false; } });
    const { page, press, errors } = app;
    const flat = text => text.replace(/\s+/g, ' ').trim();
    const allow = async () => { for (let step = 0; step < 14; step++) { if (await page.$('[role="dialog"], [role="alertdialog"]')) await app.choose('계속 허용 (다시 묻지 않기)') || await app.choose('허용'); await sleep(200); } };
    ok('the app opens', await app.open()); await allow();
    const openHunt = async () => { if (!(await page.$('[data-easy-status-hunt-open-sheet]'))) await press('[data-easy-menu="tools"]'); await until(() => page.$('[data-easy-status-hunt-open-sheet]'), 5000); await press('[data-easy-status-hunt-open-sheet]'); return until(() => page.$('[data-easy-status-hunt]'), 5000); };
    const rows = () => page.$$eval('[data-easy-status-hunt-row]', list => list.map(item => item.querySelector('p span').textContent));
    const chips = () => page.$$eval('[data-easy-status-hunt-place], [data-easy-status-hunt-level]', list => list.map(item => item.textContent.trim()).join(' / '));
    const see = async (place, level) => { await press(`[data-easy-status-hunt-place="${place}"]`); await press(`[data-easy-status-hunt-level="${level}"]`); await sleep(120); return (await rows()).sort().join(', '); };
    const row = name => page.evaluate(wanted => { const item = [...document.querySelectorAll('[data-easy-status-hunt-row]')].find(one => one.textContent.includes(wanted)); return item ? item.innerText.replace(/\s+/g, ' ').trim() : ''; }, name);

    ok('작품 관리 → 상태창 찾기 opens, and nothing is asked before the button is pressed', Boolean(await openHunt()) && asked.length === 0 && !(await page.$('[data-easy-status-hunt-list]')));
    const storedBefore = JSON.stringify((await api.readDb()).db); const outsideBefore = outside.length;
    await press('[data-easy-status-hunt-start]');
    ok('찾기 goes through everything', await until(() => page.$('[data-easy-status-hunt-list]'), 20000), await app.text('[data-easy-status-hunt-failed]'));
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-1.png` });
    const workSure = await see('work', 'sure');
    ok('works that have one: by a script, in a code box, by a module tied to them', workSure === ['글 상자 숲', '대화에만 묶은 샘', '두 대화의 언덕', '모두의 모듈로 그리는 다리', '모듈을 묶은 마을', '배경에 깐 섬', '비 오는 항구'].join(', '), workSure);
    ok('one drawn by a module that is on for all works, only where it has something to draw; one by a module of its chat alone (g55)', /전체에 켠 모듈이 꾸밈 : 장소, 시간, 호감도.*대화 열기/.test(await row('모두의 모듈로')) && /묶인 모듈에 있음/.test(await row('대화에만 묶은')), `${await row('모두의 모듈로')} | ${await row('대화에만 묶은')}`);
    ok('with how it is made and its labels, and those that can be seen at once first', /정규식이 꾸밈 : 장소, 시간, 호감도.*대화 열기/.test(await row('비 오는 항구')) && /예전 대화에 있음/.test(await row('글 상자 숲')) && /묶인 모듈에 있음.*작품 보기/.test(await row('모듈을 묶은')) && /대화 열기/.test(await row('배경에 깐')) && (await rows()).slice(-2).sort().join() === '대화에만 묶은 샘,모듈을 묶은 마을', `${await row('비 오는 항구')} | ${await row('모듈을 묶은')} | ${(await rows()).join()}`);
    const workMaybe = await see('work', 'maybe');
    ok('works that may have one: drawn by a code, or only told to write one', workMaybe === '적으라는 말만 있는 길, 코드로 그리는 탑', workMaybe);
    const workNone = await see('work', 'none');
    ok('works without one; the one in the trash is in no list', /아무것도 없는 방/.test(workNone) && !`${workSure}${workMaybe}${workNone}`.includes('휴지통'), workNone);
    const archived = [await see('archived', 'sure'), await see('archived', 'none')].join(' | ');
    ok('the bots in the archive', archived === '보관된 성 & 탑 | 보관된 빈 방', archived);
    const modules = [await see('module', 'sure'), await see('module', 'none')].join(' | ');
    ok('the modules, the one kept in the archive too', modules === '맡겨 둔 모듈, 모두의 모듈, 배경 모듈, 상태 모듈 | 그림 묶음', modules);
    const plugins = [await see('plugin', 'maybe'), await see('plugin', 'none')].join(' | ');
    ok('the plugins, with where they draw', plugins === 'box-plugin, draw-plugin, kept-plugin | other-plugin' && /입력칸 위에 띄움/.test((await see('plugin', 'maybe'), await row('box-plugin'))) && /화면에 직접 그림/.test(await row('draw-plugin')), `${plugins} | ${await row('draw-plugin')}`);
    ok('nothing was moved or changed, and nothing went out', JSON.stringify((await api.readDb()).db) === storedBefore && outside.length === outsideBefore && (await api.get('/api/bangju/status-find')).json.archived.length === 2, outside.slice(outsideBefore).join());
    await press('[data-easy-status-hunt-copy]'); await until(() => page.$('[data-easy-status-hunt-copied] textarea'), 4000);
    const copied = await page.$eval('[data-easy-status-hunt-copied] textarea', box => box.value);
    ok('결과 복사: names, labels and how, and nothing of what the chats say', /\(있음\) 비 오는 항구: .*장소, 시간, 호감도/.test(copied) && /\[보관함의 봇\] 있음 1개 · 있을 수도 있음 0개 · 없음 1개/.test(copied) && !copied.includes(SECRET) && !/등대|북쪽|28/.test(copied), copied.slice(0, 200));
    ok('nor a line that somebody says inside a status window (g55)', /두 대화의 언덕: 예전 대화에 있음 — 장소, 기분\n/.test(copied) && !/끝내고/.test(copied), copied.split('\n').find(line => line.includes('언덕')));

    // ---- 보관함의 봇은 보관함 화면에서
    await see('archived', 'sure');
    const link = await page.$eval('[data-easy-status-hunt-archive]', item => item.href);
    const other = await app.browser.newPage(); await other.setViewport({ width: 1300, height: 900 }); await other.goto(link, { waitUntil: 'load' });
    const at = await other.evaluate(() => ({ search: document.getElementById('search')?.value, address: location.href }));
    ok('보관함에서 보기: the archive opens with that name in its search, and the name does not stay in the address', at.search === '보관된 성 & 탑' && !at.address.includes('#'), JSON.stringify(at));
    await other.close(); await page.bringToFront();

    // ---- 대화 열기, 돌아오기
    await see('work', 'sure');
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-status-hunt-row]')].find(one => one.textContent.includes('비 오는 항구')).querySelector('[data-easy-status-hunt-chat]').click());
    await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); await sleep(900);
    const openTab = async () => { if (!(await page.$('[data-easy-side]'))) await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons-tab="status"]'), 8000); await press('[data-easy-addons-tab="status"]'); return until(() => page.$('[data-easy-side-status]'), 5000); };
    const box = async () => flat(await page.$eval('[data-easy-side-status] [data-easy-status-box]', item => item.innerText).catch(() => ''));
    const place = async () => flat(await page.$eval('[data-easy-status-place]', item => item.innerText).catch(() => ''));
    ok('대화 열기: the chat opens and the 상태 tab shows it; one in an answer goes before the box of a plugin', Boolean(await openTab()) && await until(async () => /장소: 등대 시간: 밤 호감도: 30/.test(await box()), 8000) && await place() === '', await box());
    const home = async () => { await press('[data-easy-go-home]'); await until(() => page.$('[data-easy-home]'), 8000); await sleep(300); };
    await home(); await openHunt();
    ok('back home the list is still there', (await rows()).length === 7 && await page.$eval('[data-easy-status-hunt-place="work"]', item => item.getAttribute('aria-pressed')) === 'true', (await rows()).join());

    // the chat that was looked at, not the one that was open last (that one is empty)
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-status-hunt-row]')].find(one => one.textContent.includes('두 대화의 언덕')).querySelector('[data-easy-status-hunt-chat]').click());
    await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); await sleep(900); await openTab();
    ok('대화 열기 opens the chat in which it was found (g55)', await until(async () => /장소: 언덕 기분: 좋음 2/.test(await box()), 8000), await box());
    await home(); await openHunt();

    // ---- 대화 곁의 상태창: 플러그인의 칸
    const enter = async one => { if (await page.$('[data-easy-sheet]')) { await page.keyboard.press('Escape'); await sleep(300); } await app.openWork(one.chaId); await sleep(500); await page.evaluate(() => { const buttons = [...document.querySelectorAll('[data-easy-detail] button')]; (buttons.find(item => /이어서/.test(item.textContent)) ?? buttons.find(item => item.textContent.includes('대화'))).click(); }); await until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); await sleep(1200); };
    await enter(d); await openTab();
    const inPanel = await until(async () => /장소: 플러그인의 집/.test(await box()), 8000);
    ok('the box a plugin keeps over the input line is shown when no answer has one, and it says where it is from', inPanel && await place() === '플러그인의 칸' && !(await page.$('[data-easy-status-fold]')) && !(await page.$('[data-easy-status-back]')) && /입력칸 위에/.test(await app.text('[data-easy-status-beside]')), `${await box()} ${await place()}`);
    ok('it follows when the plugin changes it', await until(async () => /시간: 4시/.test(await box()), 12000), await box());
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-2.png` });

    // ---- 대화 배경
    await home(); await enter(i); await openTab();
    await press('[data-easy-status-choose]'); await until(() => page.$('[data-easy-status-candidate]'), 4000);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-status-candidate]')].find(item => /배경의 숲/.test(item.textContent))?.querySelector('[data-easy-status-pick]').click());
    ok('what a module puts behind the chat can be chosen, and is shown', await until(async () => /장소: 배경의 숲 시간: 새벽/.test(await box()), 6000) && await place() === '대화 배경', `${await box()} ${await place()}`);
    const size = await page.$eval('[data-easy-side-status] [data-easy-status-box]', item => { const own = item.getBoundingClientRect(); const inner = item.firstElementChild.getBoundingClientRect(); return { height: Math.round(own.height), inside: inner.top >= own.top - 1 && inner.bottom <= own.bottom + 1, position: getComputedStyle(item.firstElementChild).position }; });
    ok('one that floats over the screen stands in the tab like the rest', size.height > 30 && size.inside && size.position === 'relative', JSON.stringify(size));
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-3.png` });
    await page.evaluate(() => { window.__pressed = 0; [...document.querySelectorAll('[data-chat-dock-workspace] [risu-trigger="hud"]')].forEach(item => item.addEventListener('click', () => { window.__pressed++; })); });
    await page.$eval('[data-easy-side-status] [risu-trigger="hud"]', item => item.click()); await sleep(200);
    ok('its button is pressed where it really stands', await page.evaluate(() => window.__pressed) === 1);
    await home(); await enter(i); await openTab();
    ok('and it is remembered for this work', await until(async () => /배경의 숲/.test(await box()), 6000), await box());

    // ---- 답하지 못하는 서버, 멈추기
    await home(); await openHunt();
    await page.setRequestInterception(true).catch(() => {});
    await page.evaluate(() => { const real = window.fetch; window.__real = real; window.fetch = (input, init) => (String(input).includes('status-find') ? Promise.resolve(new Response('{}', { status: 503 })) : real(input, init)); });
    await press('[data-easy-status-hunt-start]');
    ok('a server that cannot answer: it says so, and what was found before stays', await until(async () => /503/.test(await app.text('[data-easy-status-hunt-failed]')), 8000) && (await rows()).length === 7);
    await page.evaluate(() => { const real = window.__real; window.fetch = async (input, init) => { if (String(input).includes('status-find')) await new Promise(done => setTimeout(done, 1500)); return real(input, init); }; });
    await press('[data-easy-status-hunt-start]'); await sleep(500); await press('[data-easy-status-hunt-start]');
    ok('멈추기 stops it, and the list from before stays', await until(async () => /멈췄습니다/.test(await app.text('[data-easy-status-hunt]')), 8000) && (await rows()).length === 7);
    // the list of the modules kept in the archive cannot be had
    await page.evaluate(() => { const real = window.__real; window.fetch = (input, init) => (/bangju\/addons\?kind=modules$/.test(String(input)) ? Promise.resolve(new Response('{}', { status: 503 })) : real(input, init)); });
    await press('[data-easy-status-hunt-start]'); await sleep(300); await until(async () => !(await page.$('[data-easy-status-hunt-words]')), 20000);
    ok('without the list of the archive it says what is missing (g55)', /보관함에 맡긴 모듈의 목록을 받지 못해서/.test(await app.text('[data-easy-status-hunt-missed]')) && !(await see('module', 'sure')).includes('맡겨 둔 모듈') && (await see('plugin', 'maybe')).includes('kept-plugin'), await app.text('[data-easy-status-hunt-missed]'));
    await page.evaluate(() => { window.fetch = window.__real; });
    await press('[data-easy-status-hunt-start]'); await sleep(300); await until(async () => !(await page.$('[data-easy-status-hunt-words]')), 20000);
    ok('and no more when it is there again', !(await page.$('[data-easy-status-hunt-missed]')) && (await see('module', 'sure')).includes('맡겨 둔 모듈'));
    ok('no page errors', errors.length === 0, errors.join(' | '));

    // ---- 폰
    await app.shut(); await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await allow(); await openHunt(); await press('[data-easy-status-hunt-start]'); await until(() => page.$('[data-easy-status-hunt-list]'), 20000);
    const wide = await page.$eval('[data-easy-status-hunt]', item => item.scrollWidth <= item.clientWidth && [...item.querySelectorAll('button, a')].every(one => one.getBoundingClientRect().right <= innerWidth));
    ok('on a phone nothing stands out over the side', wide);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-4.png` });

    // ---- 읽지 못한 것: 보관된 봇 하나와 맡긴 모듈 하나의 파일이 깨져 있음
    fs.writeFileSync(path.join(root, 'risubard/bangju-archive/characters', h.chaId, 'metadata.json'), '{ broken');
    fs.writeFileSync(path.join(root, 'risubard/bangju-archive/addons/modules', `${'0'.repeat(32)}.json`), '{ broken');
    const list = (await api.get('/api/bangju/addons?kind=modules')).json;
    await press('[data-easy-status-hunt-start]'); await sleep(300); await until(async () => !(await page.$('[data-easy-status-hunt-words]')), 20000);
    ok('what could not be read is counted: a bot, and one in the list of the archive (g55-9)', /읽지 못한 것이 2개 있습니다/.test(await app.text('[data-easy-status-hunt]')) && (await see('archived', 'sure')) === '보관된 성 & 탑' && (await see('archived', 'none')) === '' && (await see('module', 'sure')).includes('맡겨 둔 모듈'), `${JSON.stringify(list).slice(0, 200)} | ${(await app.text('[data-easy-status-hunt]')).match(/읽지 못한 것이[^.]*/)?.[0]}`);
    await app.browser.close();
})().catch(error => { console.error('TEST CRASHED', error); process.exit(1); });
