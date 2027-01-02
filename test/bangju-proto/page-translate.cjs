'use strict';
// 보관함 화면의 "번역 이름"과 "이름 번역", 실제 브라우저:
//   표의 번역 이름 칸에 바로 적기(쓰는 봇·보관된 봇), 번역 이름으로 찾기,
//   고른 봇을 구글 번역으로(가짜 구글) 옮겨 미리 보고 "적용"해야 적히는지, 한 걸음 되돌리기,
//   AI 번역: 열려 있는 앱이 없을 때의 안내, 앱(가짜: 같은 브라우저의 다른 탭)이 답할 때 묶음씩 채워지는지, 앱이 실패를 알릴 때,
//   이미 한국어인 이름은 보내지 않는지, 번역 이름이 있는 봇은 건너뛰는지.
// 사용: node page-translate.cjs <base> <root> <stub port>   (서버는 BANGJU_ARCHIVE_SETTLE=now BANGJU_GOOGLE_TRANSLATE_URL=http://127.0.0.1:<stub port>, seed2 자료 12개)
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const { startGoogleStub } = require('./google-stub.cjs');
const [base, , stubPort] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(150); } };

(async () => {
    const stub = await startGoogleStub(Number(stubPort));
    let tab = await client(base).login();
    const read = await tab.readDb();
    // one bot already has a Korean name: it is never sent to a translator
    await tab.patchDb([{ op: 'replace', path: `/characters/${read.db.characters.findIndex(c => c.name === 'Bot 0004')}/name`, value: '이미 한국어 이름' }], serverHash(read.db));
    // (the server writes a changed bot to its file a few seconds later; the list reads the files)
    let list = await until(async () => { const got = (await tab.get('/api/bangju/archive')).json; return got.active.some(c => c.name === '이미 한국어 이름') ? got : null; }, 30000);
    await tab.post('/api/bangju/archive/move', { ids: ['Bot 0001', 'Bot 0002', 'Bot 0003', '이미 한국어 이름', 'Bot 0005'].map(name => list.active.find(c => c.name === name).id), direction: 'archive' });
    tab = await client(base).login();
    list = (await tab.get('/api/bangju/archive')).json;
    const idOf = name => (list.archived.find(c => c.name === name) || list.active.find(c => c.name === name)).id;
    // (one sign-in for all the looks at what is written: the server takes only so many sign-ins in half a minute)
    let api = tab;
    const saved = async () => { let got = await api.get('/api/bangju/names'); if (got.status !== 200) { api = await client(base).login(); got = await api.get('/api/bangju/names'); } return got.json; };

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await page.evaluateOnNewDocument(() => { try { if (!localStorage.getItem('bangju.pickedTop')) { localStorage.setItem('bangju.pickedTop', '0'); localStorage.setItem('bangju.panel', 'all'); localStorage.setItem('bangju.sort', 'size'); localStorage.setItem('bangju.folderView', '0'); } } catch {} });
    await page.setViewport({ width: 1400, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    await page.type('#password', 'test1234');
    await page.click('#loginButton');
    await page.waitForFunction(() => document.querySelectorAll('#list .row, #list .tile').length > 0, { timeout: 15000 });
    const text = sel => page.$eval(`#${sel}`, item => item.textContent.replace(/\s+/g, ' ').trim());
    const press = sel => page.evaluate(wanted => document.querySelector(wanted).click(), sel);
    const shown = sel => page.$eval(`#${sel}`, item => !item.classList.contains('hidden') && getComputedStyle(item).display !== 'none');
    const rows = () => page.$$eval('#list tr.row .name', items => items.map(item => item.textContent).sort().join(','));
    const aliasIn = name => page.$$eval('#list tr.row', (items, wanted) => { const row = items.find(item => item.querySelector('.name').textContent === wanted); const box = row && row.querySelector('input[data-kind="alias"]'); return box ? box.value : null; }, name);
    const typeAlias = async (name, value) => {
        const handle = await page.evaluateHandle(wanted => [...document.querySelectorAll('#list tr.row')].find(item => item.querySelector('.name').textContent === wanted).querySelector('input[data-kind="alias"]'), name);
        await handle.click({ clickCount: 3 });
        await handle.evaluate(box => box.select());
        await page.keyboard.press('Backspace');
        if (value) await handle.type(value);
        await page.keyboard.press('Enter');
    };
    const pick = name => page.evaluate(wanted => { const row = [...document.querySelectorAll('#list tr.row')].find(one => one.querySelector('.name').textContent === wanted); row.querySelector('input[type=checkbox]').click(); }, name);
    const lines = () => page.$$eval('#translateList .tr-row', items => items.map(item => item.querySelector('.from').textContent + ' → ' + item.querySelector('input').value).join(' | '));

    // --- the column, and writing into it
    await press('#tabArchived');
    await sleep(300);
    ok('the button for translating shows only in the table', !(await shown('translateButton')));
    await press('#viewTable');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 5, { timeout: 15000 });
    const heads = await page.$$eval('#list thead th', items => items.map(item => item.textContent.replace(' ⇅', '').trim()).filter(Boolean).slice(0, 3).join(' | '));
    ok('the table has a "번역 이름" column beside the name, and the button waits for bots to be picked', heads === '이름 | 번역 이름 | Realm 아이디' && await shown('translateButton') && await page.$eval('#translateButton', button => button.disabled), heads);
    await typeAlias('Bot 0001', '  봇   하나  ');
    const first = await until(async () => { const got = await saved(); return got.names[idOf('Bot 0001')] ? got : null; });
    ok('a name typed into the cell is written (tidied), and the page says the bot itself was not changed', first?.names[idOf('Bot 0001')] === '봇 하나' && (await aliasIn('Bot 0001')) === '봇 하나'
        && (await text('editNote')) === 'Bot 0001 — 번역 이름 "봇 하나": 적었습니다. 봇의 원래 이름과 봇 파일은 그대로입니다.', `${JSON.stringify(first?.names)} / ${await text('editNote')}`);
    await page.$eval('#search', box => { box.value = '봇 하나'; box.dispatchEvent(new Event('input')); });
    await sleep(500);
    ok('a bot is found by its translated name', (await rows()) === 'Bot 0001', await rows());
    await page.$eval('#search', box => { box.value = ''; box.dispatchEvent(new Event('input')); });
    await sleep(400);
    await press('#tabActive');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 7, { timeout: 15000 });
    await typeAlias('Bot 0007', '쓰는 봇 일곱');
    const second = await until(async () => { const got = await saved(); return got.names[idOf('Bot 0007')] ? got : null; });
    ok('a bot in use can be given a translated name here too', second?.names[idOf('Bot 0007')] === '쓰는 봇 일곱', JSON.stringify(second?.names));
    await press('#tabArchived');
    await page.waitForFunction(() => document.querySelectorAll('#list tr.row').length === 5, { timeout: 15000 });

    // --- "이름 번역" with Google: shown first, written only on "적용"
    for (const name of ['Bot 0001', 'Bot 0002', 'Bot 0003', '이미 한국어 이름']) await pick(name);
    await press('#translateButton');
    await page.waitForFunction(() => document.getElementById('translateDialog').open, { timeout: 10000 });
    ok('the window lists the picked bots with the names they have, and says which need no translating', (await lines()) === 'Bot 0001 → 봇 하나 | Bot 0002 →  | Bot 0003 →  | 이미 한국어 이름 → '
        && (await text('translateStatus')).startsWith('고른 봇 4개 (이미 한국어인 이름 1개는 번역하지 않습니다).'), `${await lines()} / ${await text('translateStatus')}`);
    const namesBefore = JSON.stringify((await saved()).names);
    const pressed = id => page.$eval(`#${id}`, item => item.getAttribute('aria-pressed'));
    ok('the window opens with no way chosen: "시작" cannot be pressed, and it says that choosing alone sends nothing', (await pressed('translateAi')) === 'false' && (await pressed('translateGoogle')) === 'false'
        && await page.$eval('#translateStart', button => button.disabled) && (await text('translateStartNote')) === '방법을 고른 뒤 시작을 누르면 보냅니다. 고르기만 해서는 아무것도 보내지 않습니다.' && !(await shown('translateModelRow')), await text('translateStartNote'));
    await press('#translateGoogle');
    await sleep(700);
    ok('choosing "구글 번역" sends nothing yet: it is marked, "시작" can be pressed, and no model is asked for', (await pressed('translateGoogle')) === 'true' && stub.seen.length === 0 && !(await page.$eval('#translateStart', button => button.disabled))
        && (await text('translateStartNote')) === '시작을 누르면 봇의 이름만 NAS를 거쳐 구글 번역으로 보냅니다.' && !(await shown('translateModelRow')) && (await lines()).includes('Bot 0002 →  |'), `${stub.seen.length} / ${await text('translateStartNote')}`);
    await press('#translateStart');
    await until(async () => (await text('translateStatus')).startsWith('구글 번역: 이름'));
    const googleSaid = await text('translateStatus');
    ok('Google fills the empty boxes only: a bot that has a name is skipped, a Korean name is not sent', (await lines()) === 'Bot 0001 → 봇 하나 | Bot 0002 → 번역:Bot 0002 | Bot 0003 → 번역:Bot 0003 | 이미 한국어 이름 → '
        && googleSaid.startsWith('구글 번역: 이름 2개를 보내 2개를 채웠습니다. 걸린 시간 ') && googleSaid.includes('아직 아무것도 적히지 않았습니다')
        && stub.seen.map(asked => asked.q).sort().join('|') === 'Bot 0002|Bot 0003', `${await lines()} / ${googleSaid} / ${JSON.stringify(stub.seen.map(asked => asked.q))}`);
    ok('nothing is written until "적용" is pressed', JSON.stringify((await saved()).names) === namesBefore);
    // a box may be corrected before applying
    await page.$eval('#translateList .tr-row:nth-child(3) input', box => { box.value = '  고쳐 쓴 셋 '; });
    await press('#translateApply');
    await page.waitForFunction(() => !document.getElementById('translateDialog').open, { timeout: 10000 });
    const applied = await saved();
    ok('"적용" writes what the boxes hold (with the correction), shows it in the table, and offers one step back', applied.names[idOf('Bot 0002')] === '번역:Bot 0002' && applied.names[idOf('Bot 0003')] === '고쳐 쓴 셋'
        && applied.names[idOf('Bot 0001')] === '봇 하나' && !(idOf('이미 한국어 이름') in applied.names) && (await aliasIn('Bot 0003')) === '고쳐 쓴 셋'
        && (await text('editNote')).startsWith('번역 이름 2개를 적었습니다. 봇의 원래 이름과 봇 파일은 그대로입니다.') && await shown('aliasUndoChip') && (await text('aliasUndoChip')) === '번역 이름 되돌리기 2개',
        `${JSON.stringify(applied.names)} / ${await text('editNote')} / ${await text('aliasUndoChip')}`);
    await press('#aliasUndoChip');
    const undone = await until(async () => { const got = await saved(); return !(idOf('Bot 0002') in got.names) ? got : null; });
    await until(async () => (await aliasIn('Bot 0002')) === '' && !(await shown('aliasUndoChip')), 8000);
    ok('the step back takes those names away again, and only those', undone && !(idOf('Bot 0003') in undone.names) && undone.names[idOf('Bot 0001')] === '봇 하나' && (await aliasIn('Bot 0002')) === '' && !(await shown('aliasUndoChip')),
        JSON.stringify(undone?.names));

    // --- AI: the app does it. With no app open, the page says so.
    await press('#selectNone');
    await sleep(300);
    for (const name of ['Bot 0001', 'Bot 0002', 'Bot 0003', '이미 한국어 이름']) await pick(name);
    await until(() => page.$eval('#translateButton', button => !button.disabled), 5000);
    await press('#translateButton');
    await page.waitForFunction(() => document.getElementById('translateDialog').open, { timeout: 10000 });
    await press('#translateAi');
    await sleep(700);
    ok('choosing "AI 번역" sends nothing either; with no app open the model row says the list could not be had and what a start would do', (await pressed('translateAi')) === 'true' && await shown('translateModelRow')
        && (await text('translateModelNote')).startsWith('모델 목록을 받지 못했습니다.') && (await text('translateStatus')).startsWith('고른 봇 4개') && (await text('translateStartNote')) === '시작을 누르면 봇의 이름만 앱을 거쳐 모델로 보냅니다.', await text('translateModelNote'));
    await press('#translateStart');
    await until(async () => (await text('translateStatus')).startsWith('번역해 줄 앱을 찾지 못했습니다'), 8000);
    ok('with no app open in another tab, AI translating says what to do', (await text('translateStatus')).startsWith('번역해 줄 앱을 찾지 못했습니다. 이 브라우저의 다른 탭에 앱(RisuBard)을 열고')
        && (await lines()) === 'Bot 0001 → 봇 하나 | Bot 0002 →  | Bot 0003 →  | 이미 한국어 이름 → ', `${await text('translateStatus')} / ${await lines()}`);
    // a stand-in for the open app: another tab of the same site that answers on the channel the way the app does
    const app = await browser.newPage();
    await app.goto(`${base}/bangju/update`, { waitUntil: 'domcontentloaded' });
    await app.evaluate(() => {
        window.heard = [];
        window.mode = 'answer';
        const channel = new BroadcastChannel('bangju-translate');
        channel.onmessage = event => {
            const message = event.data || {};
            window.heard.push(message);
            if (message.type === 'ask') channel.postMessage({ type: 'here', id: message.id, tab: 'app-1' });
            if (message.type === 'models') channel.postMessage({ type: 'models-are', id: message.id, tab: 'app-1', line: '쓰는 모델: 프리셋 가 (기본값)',
                options: [{ value: '', label: '기본값: 프리셋 가' }, { value: 'p-b', label: '프리셋 나' }, { value: '@legacy', label: '앱의 보조 모델 (레거시 설정) · 옛 보조' }, { value: '@legacy-main', label: '앱의 주 모델 (레거시 설정) · 옛 주' }] });
            if (message.type === 'go' && message.tab === 'app-1') {
                if (window.mode === 'fail') { channel.postMessage({ type: 'failed', id: message.id, error: 'API 키가 없습니다' }); return; }
                const names = message.names.map(name => '에이아이:' + name);
                // two parts, the way batches arrive
                channel.postMessage({ type: 'part', id: message.id, at: 0, names: names.slice(0, 1), done: 1, total: names.length });
                setTimeout(() => {
                    channel.postMessage({ type: 'part', id: message.id, at: 1, names: names.slice(1), done: names.length, total: names.length });
                    channel.postMessage({ type: 'done', id: message.id, unread: 0 });
                }, 300);
            }
        };
    });
    // the archive page is the tab in front, the app is a tab behind it (as when one works in the table)
    await page.bringToFront();
    await press('#translateAi');
    const modelChoices = () => page.$$eval('#translateModel option', items => items.map(item => item.value + '=' + item.textContent).join(' | '));
    await until(async () => (await modelChoices()).includes('프리셋 나'), 6000);
    ok('with the app open, choosing "AI 번역" asks it which models there are and lists them (names only), the default first; still nothing is sent',
        (await modelChoices()) === '=기본값: 프리셋 가 | p-b=프리셋 나 | @legacy=앱의 보조 모델 (레거시 설정) · 옛 보조 | @legacy-main=앱의 주 모델 (레거시 설정) · 옛 주'
        && (await text('translateModelNote')) === '쓰는 모델: 프리셋 가 (기본값)' && await app.evaluate(() => window.heard.every(message => message.type !== 'go')), `${await modelChoices()} / ${await text('translateModelNote')}`);
    await press('#translateStart');
    await until(async () => (await text('translateStatus')).startsWith('AI 번역(앱의 AI 도우미 모델): 이름'));
    const heard = await app.evaluate(() => window.heard.filter(message => message.type === 'go').map(message => message.names));
    const helpersHeard = () => app.evaluate(() => window.heard.filter(message => message.type === 'go').map(message => message.helper));
    ok('started without choosing a model, the app is told to use its default', JSON.stringify(await helpersHeard()) === '[""]', JSON.stringify(await helpersHeard()));
    ok('with the app open, it is asked for the names that need it and its answers fill the boxes part by part', (await lines()) === 'Bot 0001 → 봇 하나 | Bot 0002 → 에이아이:Bot 0002 | Bot 0003 → 에이아이:Bot 0003 | 이미 한국어 이름 → '
        && (await text('translateStatus')).startsWith('AI 번역(앱의 AI 도우미 모델): 이름 2개를 보내 2개를 채웠습니다. 걸린 시간 ') && JSON.stringify(heard) === '[["Bot 0002","Bot 0003"]]',
        `${await lines()} / ${await text('translateStatus')} / ${JSON.stringify(heard)}`);
    // translating again over names that are there: only when the box is unticked
    await press('#translateSkip');
    await page.select('#translateModel', '@legacy-main');
    ok('a model chosen in the window is for this translation only, and the window says so', (await text('translateModelNote')) === '이번 번역만 이 모델로 보냅니다.', await text('translateModelNote'));
    await press('#translateStart');
    await until(async () => (await text('translateStatus')).startsWith('AI 번역(앱의 주 모델 (레거시 설정) · 옛 주): 이름 3개를 보내'));
    ok('the app is told which model was chosen, and the result names it', JSON.stringify(await helpersHeard()) === '["","@legacy-main"]', JSON.stringify(await helpersHeard()));
    ok('with "건너뛰기" off, bots that have a name are translated again too', (await lines()) === 'Bot 0001 → 에이아이:Bot 0001 | Bot 0002 → 에이아이:Bot 0002 | Bot 0003 → 에이아이:Bot 0003 | 이미 한국어 이름 → ', await lines());
    await app.evaluate(() => { window.mode = 'fail'; });
    await press('#translateStart');
    await until(async () => (await text('translateStatus')).startsWith('앱이 번역하지 못했습니다'));
    ok('when the app cannot translate, its reason is shown and the boxes keep what they had', (await text('translateStatus')).startsWith('앱이 번역하지 못했습니다: API 키가 없습니다 — 앱의 간편 설정에서 AI 도우미 모델을 골랐는지와, 그 모델의 키를 확인해 주세요.')
        && (await lines()).startsWith('Bot 0001 → 에이아이:Bot 0001'), await text('translateStatus'));
    await press('#translateApply');
    await until(() => page.evaluate(() => !document.getElementById('translateDialog').open), 10000);
    const last = await saved();
    const told = await until(() => app.evaluate(() => window.heard.some(message => message.type === 'saved')), 5000);
    ok('applying writes the names, and tells the open app that names were written', last.names[idOf('Bot 0001')] === '에이아이:Bot 0001' && last.names[idOf('Bot 0003')] === '에이아이:Bot 0003' && told === true, `${JSON.stringify(last.names)} / ${told}`);
    ok('no script errors', errors.length === 0, errors.join(' | '));
    await browser.close();
    await stub.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
