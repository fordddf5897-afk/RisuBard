'use strict';
// 변수를 쓰는 작품 세기(상태창 패널 준비) — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//   · 간편 홈 → 작품 관리 줄에 "변수 쓰는 작품" 버튼이 있고, 창을 열어도 "세기"를 누르기 전에는 아무것도 세지 않는지
//   · 값이 든 작품 / 변수를 적기만 하는 작품 / 변수를 쓰지 않는 작품(그 가운데 HTML로 꾸미는 정규식이 있는 작품)을 맞게 세는지
//   · 앱이 열어 보지 않은 채팅에 든 값도 세는지(서버가 저장된 채팅에서 이름만 읽어 준다), 방주가 스스로 적는 값은 세지 않는지
//   · 서버가 답하지 못하면 세지 않고 까닭을 말하는지
//   · 변수를 적는 모듈과 앱 전체 기본 변수를 세는지, 모임과 휴지통의 봇은 세지 않는지
//   · 목록이 값이 많은 작품부터 나오고, 변수 이름이 많으면 "모두 보기"로 펼쳐지는지
//   · "결과 복사"에 숫자와 이름만 들어가고 변수의 값은 들어가지 않는지
//   · 세는 동안 다른 곳으로 나가는 요청이 없고, 세고 난 뒤 저장된 봇이 그대로인지(읽기만 한다)
//   · 버튼이 실제 마우스로 눌리는지
// 사용: node page-easy-varcount.cjs <base>   (seed2 자료 12개)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

let opened = null;
(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const index = name => read.db.characters.findIndex(c => c.name === name);
    const idOf = name => read.db.characters[index(name)].chaId;
    const at = name => `/characters/${index(name)}`;
    const SECRET = '비밀값-들키면-안됨';
    const many = {};
    for (let n = 1; n <= 12; n++) many[`$stat${String(n).padStart(2, '0')}`] = `${SECRET}-${n}`;
    const patched = await api.patchDb([
        // a bot with values in a chat (12 names), and a default variable
        { op: 'replace', path: `${at('Bot 0001')}/name`, value: '값이 든 성' },
        { op: 'add', path: `${at('Bot 0001')}/defaultVariables`, value: `hp=${SECRET}` },
        // a bot with two values (its values are saved into a chat below)
        { op: 'replace', path: `${at('Bot 0002')}/name`, value: '값이 둘인 마을' },
        // bots that only have the means: script in the first message, and Lua with a name built at run time
        { op: 'replace', path: `${at('Bot 0003')}/name`, value: '적기만 하는 숲' },
        { op: 'replace', path: `${at('Bot 0003')}/firstMessage`, value: `어서 와. {{setvar::route::${SECRET}}} {{addvar::visits::1}} {{getvar::weather}}` },
        { op: 'replace', path: `${at('Bot 0004')}/name`, value: 'Lua로 적는 탑' },
        { op: 'add', path: `${at('Bot 0004')}/triggerscript`, value: [{ comment: 'lua', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'function onStart(id)\n  setChatVar(id, "floor_" .. n, 1)\nend' }] }] },
        // a bot with no variables but a display regex that draws HTML; a bot in the trash that has values
        { op: 'replace', path: `${at('Bot 0005')}/name`, value: '꾸미기만 하는 방' },
        { op: 'add', path: `${at('Bot 0005')}/customscript`, value: [{ comment: 'status', in: '\\[상태:(.+?)\\]', out: '<div class="status">$1</div>', type: 'editdisplay' }] },
        { op: 'replace', path: `${at('Bot 0006')}/name`, value: '휴지통의 봇' },
        // a bot whose chat holds only what 방주 itself keeps there (a preset-note switch)
        { op: 'replace', path: `${at('Bot 0007')}/name`, value: '노트만 켠 집' },
        { op: 'add', path: `${at('Bot 0006')}/trashTime`, value: Date.now() },
        // a module that writes a variable (on for every chat), one that writes none
        { op: 'add', path: '/modules', value: [
            { name: '상태 모듈', id: 'm-vars', description: '', lorebook: [{ key: '', comment: '턴', content: '{{addvar::turn::1}}', mode: 'normal', insertorder: 100, alwaysActive: true, secondkey: '', selective: false }], regex: [], trigger: [] },
            { name: '그림 묶음', id: 'm-pics', description: '', lorebook: [], regex: [], trigger: [] },
        ] },
        { op: 'add', path: '/enabledModules', value: ['m-vars'] },
        { op: 'add', path: '/templateDefaultVariables', value: 'world=1\nseason=봄' },
    ], serverHash(read.db));
    ok('bots with values, bots that only write, a bot that only decorates, a bot in the trash and two modules are put in', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    const castle = idOf('Bot 0001'); const town = idOf('Bot 0002'); const forest = idOf('Bot 0003'); const tower = idOf('Bot 0004');
    // values are saved into chats the way the app saves a chat; the app that opens below has never opened these chats
    const saveChat = async (name, scriptstate) => {
        const bot = read.db.characters[index(name)];
        const chat = bot.chats[0];
        const response = await fetch(`${base}/api/chat-content/${bot.chaId}/0`, { method: 'POST', headers: api.signed({ 'content-type': 'application/json', 'x-chat-id': chat.id }),
            body: JSON.stringify({ id: chat.id, name: chat.name, message: [], note: '', localLore: [], scriptstate }) });
        return response.status;
    };
    const saved = [
        await saveChat('Bot 0001', { ...many, $bangju_note_a: '1' }),
        await saveChat('Bot 0002', { $gold: `${SECRET}-gold`, $day: 3 }),
        await saveChat('Bot 0006', { $trash: 'x' }),
        await saveChat('Bot 0007', { $bangju_note_a: '1', $bangju_note_b: '0' }),
    ];
    const stored = await until(async () => { const answer = await api.get('/api/bangju/chat-vars'); return answer.json?.characters?.[castle]?.liveChats === 1 && answer.json.characters[town]?.liveChats === 1 ? answer.json : null; }, 30000);
    ok('values are saved into chats the app has not opened, and the server has stored them', saved.every(status => status === 200) && !!stored, saved.join());
    const kept = db => JSON.stringify(['값이 든 성', '값이 둘인 마을', '적기만 하는 숲', 'Lua로 적는 탑', '꾸미기만 하는 방'].map(name => db.characters.find(c => c.name === name)));

    const outside = [];
    let watching = false;
    let serverDown = false;
    let asked = 0;
    const app = await appPage(base, {
        onRequest: (request, url) => {
            if (url.includes('/api/bangju/chat-vars')) {
                asked++;
                if (serverDown) { request.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: '채팅에 든 값을 읽는 중에 오류가 났습니다.' }) }).catch(() => {}); return true; }
            }
            if (watching && !url.startsWith(base) && !url.startsWith('data:') && !url.startsWith('blob:')) outside.push(url);
            return false;
        },
    });
    opened = app.browser;
    const { page, press, text, browser } = app;
    await browser.defaultBrowserContext().overridePermissions(base, ['clipboard-read', 'clipboard-write']).catch(() => {});
    ok('the app opens', await app.open());
    await page.evaluate(() => localStorage.setItem('tos2', 'true'));
    const realClick = async selector => {
        const box = await page.$eval(selector, item => { item.scrollIntoView({ block: 'center' }); const r = item.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await sleep(150);
        await page.mouse.click(box.x, box.y);
    };

    // what is stored once the app has opened and settled (the app tidies bots on its own when it opens)
    await sleep(4000);
    const before = (await api.readDb()).db;
    const varsBefore = JSON.stringify((await api.get('/api/bangju/chat-vars')).json?.characters);

    // 1. the button, and nothing is counted before "세기"
    if (!(await page.$('[data-easy-var-count-open]'))) { await press('[data-easy-menu="tools"]'); await until(() => page.$('[data-easy-var-count-open]'), 5000); }
    ok('the home\'s "작품 관리" row has the "변수 쓰는 작품" button', (await text('[data-easy-var-count-open]')) === '변수 쓰는 작품');
    await realClick('[data-easy-var-count-open]');
    ok('a real mouse click opens the window', !!(await until(() => page.$('[data-easy-var-count]'), 8000)));
    const note = await text('[data-easy-var-count-note]');
    ok('the window says what it does: it only reads, nothing goes out, bots in the archive are not counted', note.includes('읽기만 합니다') && note.includes('밖으로 나가는 것이 없습니다') && note.includes('보관함에 있는 봇은 세지 않습니다'), note.slice(0, 90));
    await sleep(800);
    ok('nothing is counted, and the server is not asked, before "세기" is pressed', !(await page.$('[data-easy-var-count-result]')) && (await text('[data-easy-var-count-start]')) === '세기' && asked === 0, `asked ${asked}`);

    // 1b. when the server cannot read the chats, nothing is counted and the reason is said
    serverDown = true;
    await realClick('[data-easy-var-count-start]');
    const failed = await until(() => text('[data-easy-var-count-failed]'), 10000);
    ok('when the server cannot answer, it says so and shows no count', failed.includes('세지 못했습니다') && failed.includes('채팅에 든 값을 읽는 중에 오류가 났습니다') && !(await page.$('[data-easy-var-count-result]')) && (await text('[data-easy-var-count-start]')) === '세기', failed);
    serverDown = false;

    // 2. the count
    watching = true;
    await realClick('[data-easy-var-count-start]');
    ok('a real mouse click on "세기" counts', !!(await until(() => page.$('[data-easy-var-count-result]'), 30000)));
    watching = false;
    const works = await text('[data-easy-var-count-works]');
    const live = await text('[data-easy-var-count-live]');
    const writes = await text('[data-easy-var-count-writes]');
    const none = await text('[data-easy-var-count-none]');
    const html = await text('[data-easy-var-count-html]');
    ok('11 bots in use (the bot in the trash is not counted): 2 with values in chats the app never opened, 2 that only write, 7 without variables (the bot with only 방주\'s own values among them) — 1 of those decorates with HTML',
        works === '11' && live === '2개' && writes === '2개' && none === '7개' && html === '1개', `${works} / ${live} / ${writes} / ${none} / ${html}`);
    const modules = await text('[data-easy-var-count-modules]');
    ok('the module that writes a variable is named with "(켜짐)", the other module is not; the app-wide default variables are counted', modules.includes('변수를 적는 모듈: 1개') && modules.includes('상태 모듈(켜짐)') && !modules.includes('그림 묶음') && modules.includes('앱 전체 기본 변수: 2개'), modules);
    ok('the button now says "다시 세기"', (await text('[data-easy-var-count-start]')) === '다시 세기');

    // 3. the list
    const rows = await page.$$eval('[data-easy-var-count-work]', items => items.map(item => ({ id: item.getAttribute('data-easy-var-count-work'), kind: item.getAttribute('data-kind'), line: item.querySelector('[data-easy-var-count-line]').innerText.trim(), names: (item.querySelector('[data-easy-var-count-names]') || { innerText: '' }).innerText.replace(/\s+/g, ' ').trim() })));
    ok('the list has the 4 bots with variables, the one with the most values first, then the bots that only write',
        rows.length === 4 && rows[0].id === castle && rows[1].id === town && rows[0].kind === 'live' && rows[1].kind === 'live' && rows[2].kind === 'writes' && rows[3].kind === 'writes'
        && rows.slice(2).map(row => row.id).sort().join() === [forest, tower].sort().join(), JSON.stringify(rows.map(row => [row.kind, row.line])));
    const rowOf = id => rows.find(row => row.id === id);
    ok('each line says what was found', rowOf(castle).line === '값이 든 변수 12개 · 값이 든 채팅 1/2개' && rowOf(town).line === '값이 든 변수 2개 · 값이 든 채팅 1/2개'
        && rowOf(forest).line === '적는 변수 2개 · 값이 든 채팅은 아직 없음' && rowOf(tower).line === 'Lua가 변수를 적음 · 값이 든 채팅은 아직 없음', JSON.stringify(rows.map(row => row.line)));
    ok('names are shown, never values: the first 8 names and "외 4개", the names a bot writes', rowOf(castle).names.startsWith('stat01, stat02') && rowOf(castle).names.includes('외 4개') && !rowOf(castle).names.includes('stat09')
        && rowOf(town).names === 'gold, day' && rowOf(forest).names === 'route, visits' && rowOf(tower).names === '' && !rows.some(row => row.names.includes('비밀값')), JSON.stringify(rows.map(row => row.names)));
    await realClick(`[data-easy-var-count-work="${castle}"] [data-easy-var-count-more]`);
    const allNames = await until(async () => { const said = await text(`[data-easy-var-count-work="${castle}"] [data-easy-var-count-names]`); return said.includes('stat12') ? said : ''; }, 5000);
    ok('"모두 보기" shows every name, and the button becomes "접기"', !!allNames && allNames.includes('stat09') && allNames.includes('접기'), String(allNames).slice(0, 120));

    // 4. the copy
    await page.bringToFront();
    await realClick('[data-easy-var-count-copy]');
    const copied = await until(() => text('[data-easy-var-count-copied]'), 5000);
    const shownText = await until(() => page.$eval('[data-easy-var-count-text]', item => item.value).catch(() => ''), 5000);
    const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(error => `unreadable: ${error}`);
    ok('"결과 복사" copies, and shows below exactly what it copied', copied.includes('복사했습니다') && !!shownText && (clip === shownText || clip.startsWith('unreadable')), `${copied.slice(0, 30)} / clipboard ${clip === shownText ? 'same' : clip.slice(0, 60)}`);
    ok('what is copied: the counts and the names', shownText.startsWith('방주 · 변수를 쓰는 작품 세기\n쓰는 작품 11개\n- 값이 들어 있는 작품: 2개\n- 값은 아직 없지만 변수를 적는 작품: 2개\n- 변수를 쓰지 않는 작품: 7개 (그 가운데 메시지를 HTML로 꾸미는 정규식이 있는 작품 1개)\n변수를 적는 모듈: 1개 — 상태 모듈(켜짐)\n앱 전체 기본 변수: 2개')
        && shownText.includes('1. 값이 든 성 — 값이 든 변수 12개 · 값이 든 채팅 1/2개: stat01, stat02') && shownText.includes('stat12') && shownText.includes('적기만 하는 숲 — 적는 변수 2개 · 값이 든 채팅은 아직 없음: route, visits'), shownText.slice(0, 160));
    ok('no value of a variable is in what was copied, nor the bot in the trash, nor 방주\'s own values', !shownText.includes('비밀값') && !shownText.includes('휴지통의 봇') && !shownText.includes('trash') && !shownText.includes('bangju_note') && !shownText.includes('노트만 켠 집'));
    // without the browser's clipboard (a NAS opened over plain http has none) it still copies
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); window.__copied = ''; document.addEventListener('copy', () => { window.__copied = String(document.getSelection()); }); });
    await realClick('[data-easy-var-count-copy]');
    await sleep(600);
    const oldWay = await page.evaluate(() => ({ note: document.querySelector('[data-easy-var-count-copied]').innerText, copied: window.__copied }));
    ok('without the browser\'s clipboard API (plain http) it copies the old way, or says to copy the text shown by hand', (oldWay.note.includes('복사했습니다') && oldWay.copied.startsWith('방주 · 변수를 쓰는 작품 세기')) || oldWay.note.includes('직접 골라 복사해 주세요'), `${oldWay.note.slice(0, 40)} / ${oldWay.copied.slice(0, 30)}`);

    // 5. it only read
    ok('nothing went to another place while it counted', outside.length === 0, outside.slice(0, 3).join(' '));
    await sleep(2500);
    const after = (await api.readDb()).db;
    ok('the bots are as they were on the server', kept(after) === kept(before));
    ok('and so are the values in the chats', JSON.stringify((await api.get('/api/bangju/chat-vars')).json?.characters) === varsBefore);
    ok('no page error', app.errors.length === 0, app.errors.join(' | '));
})().catch(error => { console.log('FAIL  the test itself broke  — ' + (error && error.stack || error)); process.exitCode = 1; })
    .finally(() => { if (opened) opened.close().catch(() => {}); });
