'use strict';
// 간편 모드에서 다니기(g36) — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//
// 2026-12-19 사용자의 원본에서 난 일 세 가지를 본다.
//  1) 화면의 뒤로 버튼이 대화와 작품 화면만 오가고 홈으로 가지 못할 때가 있었다.
//     까닭: 틀이 "제가 쌓은 기록의 수"를 세었는데, 전체 설정에 다녀오면 틀이 새로 떠서 그 수를 0으로 알았다.
//     → 뒤로는 언제나 한 단계 위(대화 → 작품 화면 → 홈), 홈 버튼은 어디서든 홈. 전체 설정에 다녀온 뒤에도.
//  2) 시작 상황이 길면 두 줄만 보여서, 무슨 내용인지 알려면 대화를 새로 만들어야 했다.
//     → 펼치면 그 첫 메시지 전체를 글로 보여 준다. 펼치는 것은 고르는 것이 아니고, 대화를 만들지 않는다.
//  3) 대화 화면에서 "작품 설정"의 로어북 편집기를 열면 편집기가 그 창 뒤에 떠서 쓸 수 없었다.
//     → 편집기가 떠 있는 동안 창을 숨기고, 편집기를 닫으면 보던 탭 그대로 다시 나온다.
//       작품 화면에서 열면 편집기가 창 안에 그려지므로 그때는 숨기지 않는다.
//  4) 대화 메뉴의 세이브, 불러오기, 빠른 세이브, 메모리 위키가 정말 열리는지, 기존 화면의 화살표가 보이지 않는지.
//     RisuBard의 대화 화면에 둔 연결 줄이 하는 일이라, 새 버전을 합치다 그 줄이 빠지면 여기서 드러난다.
// 사용: node page-easy-nav.cjs <base>   (seed2 자료 12개)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

const FIRST = '<p>첫 문단입니다, {{user}}.</p><p>둘째 문단은 {{char}}의 말입니다.</p>{{setvar::mood::1}}' + '<p>' + '긴 이야기가 이어집니다. '.repeat(40).trim() + '</p><p>마지막 문단입니다.</p>';
const FIRST_PLAIN_START = '첫 문단입니다, ';
const SECOND = '둘째 시작 상황의 첫 줄.\n\n둘째 시작 상황의 끝 줄.';

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const lore = (comment, content) => ({ key: comment, comment, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 });
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const chaId = read.db.characters[at].chaId;
    const chatsBefore = (read.db.characters[at].chats || []).length;
    const patched = await api.patchDb([
        { op: 'replace', path: `/characters/${at}/name`, value: '달빛 여관' },
        { op: 'replace', path: `/characters/${at}/firstMessage`, value: FIRST },
        { op: 'add', path: `/characters/${at}/alternateGreetings`, value: [SECOND] },
        { op: 'replace', path: `/characters/${at}/globalLore`, value: [lore('미라', '여관 주인.'), lore('검은 달', '수상한 조직.')] },
    ], serverHash(read.db));
    ok('a bot with a long first message, a second start situation and two lore entries is put in', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);

    const app = await appPage(base);
    const { page, press } = app;
    ok('the app opens', await app.open());
    const where = () => page.evaluate(() => (document.querySelector('[data-easy-chat]') ? 'chat' : document.querySelector('[data-easy-detail]') ? 'detail' : document.querySelector('[data-easy-home]') ? 'home' : 'none'));
    const reach = (want, ms = 10000) => until(async () => (await where()) === want, ms);
    const state = () => page.evaluate(() => { const s = history.state || {}; return { page: s.risuEasy && s.risuEasy.page, below: (s.risuEasyTrail || []).map(entry => entry.page).join('>') }; });
    const openWork = async () => { await press(`[data-easy-work-card="${chaId}"]`); return reach('detail'); };
    const startNew = async () => { await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click()); return until(() => page.$('[data-easy-chat] [data-easy-chat-menu]'), 20000); };
    const backButton = scope => `${scope} header button[aria-label="뒤로"]`;
    const homeButton = scope => `${scope} header [data-easy-go-home]`;
    const menuItem = async words => { await press('[data-easy-chat-menu]'); await until(() => page.$('[data-easy-chat-menu-list]'), 5000); await sleep(250); return page.evaluate(wanted => { const item = [...document.querySelectorAll('[data-easy-chat-menu-list] button')].find(button => button.textContent.trim() === wanted); if (item) item.click(); return Boolean(item); }, words); };

    // ---- 1. the home button and the back button ----
    ok('a work\'s page opens from the home', await openWork());
    const detailTop = await page.evaluate(() => {
        const header = document.querySelector('[data-easy-detail] header');
        const box = selector => { const item = header.querySelector(selector); const rect = item ? item.getBoundingClientRect() : null; return rect ? { left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) } : null; };
        const home = header.querySelector('[data-easy-go-home]');
        return { back: box('button[aria-label="뒤로"]'), home: box('[data-easy-go-home]'), settings: box('[data-easy-work-settings]'), label: home && home.getAttribute('aria-label'), title: home && home.title, icon: home ? home.querySelectorAll('svg').length : 0 };
    });
    ok('the work\'s page has a home button right after the back button (a house, named for screen readers), before 작품 설정', !!detailTop.home && detailTop.label === '간편 모드 홈으로' && detailTop.title === '홈으로' && detailTop.icon === 1
        && detailTop.back.right <= detailTop.home.left && detailTop.home.left - detailTop.back.right <= 12 && detailTop.home.width >= 36, JSON.stringify(detailTop));
    const stateDetail = await state();
    await press(homeButton('[data-easy-detail]'));
    ok('the home button on the work\'s page leads to the home', await reach('home'), await where());
    const stateHome = await state();
    ok('it walks down to the home entry that was already in the browser\'s history (nothing is piled on top)', stateDetail.page === 'detail' && stateDetail.below === 'home' && stateHome.page === 'home' && stateHome.below === '', `${JSON.stringify(stateDetail)} → ${JSON.stringify(stateHome)}`);

    await openWork();
    ok('a new chat starts from the work\'s page', !!(await startNew()));
    const chatTop = await page.evaluate(() => {
        const header = document.querySelector('[data-easy-chat] header');
        const left = selector => { const item = header.querySelector(selector); return item ? Math.round(item.getBoundingClientRect().left) : null; };
        return { back: left('button[aria-label="뒤로"]'), home: left('[data-easy-go-home]'), menu: left('[data-easy-chat-menu]'), label: header.querySelector('[data-easy-go-home]')?.getAttribute('aria-label') };
    });
    ok('the chat has the home button too, right after the back button', chatTop.home !== null && chatTop.label === '간편 모드 홈으로' && chatTop.back < chatTop.home && chatTop.home - chatTop.back <= 60 && chatTop.home < chatTop.menu, JSON.stringify(chatTop));
    const stateChat = await state();
    await press(backButton('[data-easy-chat]'));
    const afterBack1 = (await reach('detail')) ? 'detail' : await where();
    await sleep(500);
    const stay1 = await where();
    await press(backButton('[data-easy-detail]'));
    const afterBack2 = (await reach('home')) ? 'home' : await where();
    await sleep(500);
    ok('the back button goes one level up each time: chat → the work\'s page → home', stateChat.page === 'chat' && stateChat.below === 'home>detail' && afterBack1 === 'detail' && stay1 === 'detail' && afterBack2 === 'home' && (await where()) === 'home', `${JSON.stringify(stateChat)} / ${afterBack1} ${stay1} ${afterBack2}`);

    // ---- 2. after "전체 설정" (the shell is made anew): this is where back used to go round between the chat and the work's page ----
    await openWork();
    await startNew();
    ok('"전체 설정" opens from the chat\'s menu', (await menuItem('전체 설정')) && !!(await until(() => page.$('[data-settings-close]'), 15000)));
    await sleep(500);
    await press('[data-settings-close]');
    ok('closing the settings comes back to the chat', await until(() => page.$('[data-easy-chat] [data-easy-chat-menu]'), 15000));
    await sleep(600);
    const seen = [];
    await press(backButton('[data-easy-chat]'));
    await reach('detail');
    await sleep(600);
    seen.push(await where());
    await press(backButton('[data-easy-detail]'));
    await reach('home');
    await sleep(900);
    seen.push(await where());
    ok('after coming back from the settings, back still goes chat → the work\'s page → home (it used to go back into the chat)', seen.join('>') === 'detail>home', seen.join('>'));
    await openWork();
    await startNew();
    await menuItem('전체 설정');
    await until(() => page.$('[data-settings-close]'), 15000);
    await sleep(400);
    await press('[data-settings-close]');
    await until(() => page.$('[data-easy-chat] [data-easy-chat-menu]'), 15000);
    await sleep(500);
    await press(homeButton('[data-easy-chat]'));
    const homeAfterSettings = await reach('home');
    await sleep(700);
    ok('and the home button leads to the home from there as well, and stays there', homeAfterSettings && (await where()) === 'home', await where());

    // ---- 3. the browser's own back and forward still work, and two quick presses are one step ----
    await openWork();
    await startNew();
    await page.goBack();
    const browserBack = (await reach('detail')) ? 'detail' : await where();
    await page.goForward();
    const browserForward = (await reach('chat')) ? 'chat' : await where();
    await sleep(400);
    await page.evaluate(selector => { const button = document.querySelector(selector); button.click(); button.click(); }, backButton('[data-easy-chat]'));
    await reach('detail');
    await sleep(1200);
    const afterDouble = await where();
    await press(homeButton('[data-easy-detail]'));
    await reach('home');
    ok('the browser\'s back and forward move between the same pages, and pressing back twice at once is one step, not two', browserBack === 'detail' && browserForward === 'chat' && afterDouble === 'detail' && (await where()) === 'home', `${browserBack} ${browserForward} ${afterDouble} ${await where()}`);
    ok('nothing went wrong in the page so far', app.errors.length === 0, app.errors.join(' | '));

    // ---- 4. start situations: read the whole first message without making a chat ----
    await openWork();
    const starts = () => page.evaluate(() => [...document.querySelectorAll('[data-easy-start]')].map(row => ({
        id: row.dataset.easyStart, checked: row.querySelector('[role="radio"]').getAttribute('aria-checked'), open: row.querySelector('[data-easy-start-open]').getAttribute('aria-expanded'),
        label: row.querySelector('[data-easy-start-open]').getAttribute('aria-label'), full: row.querySelector('[data-easy-start-full]') ? row.querySelector('[data-easy-start-full]').textContent : null,
        short: row.querySelector('.line-clamp-2') ? row.querySelector('.line-clamp-2').textContent.trim() : null,
    })));
    const closed = await starts();
    ok('each start situation has a button to read it whole; at first all are folded and show only the short line', closed.length === 2 && closed.every(row => row.open === 'false' && row.full === null && row.short && row.short.length <= 90) && closed[0].label === '시작 상황 1 전체 보기'
        && closed[0].short.startsWith(FIRST_PLAIN_START), JSON.stringify(closed).slice(0, 400));
    await press('[data-easy-start="-1"] [data-easy-start-open]');
    await sleep(300);
    const opened = await starts();
    const userName = opened[0].full ? opened[0].full.slice(FIRST_PLAIN_START.length, opened[0].full.indexOf('.')) : '';
    // (the script macro between the second and the third paragraph is taken out; the two paragraph breaks around it stay as an empty line)
    const wholeFirst = `첫 문단입니다, ${userName}.\n둘째 문단은 달빛 여관의 말입니다.\n\n${'긴 이야기가 이어집니다. '.repeat(40).trim()}\n마지막 문단입니다.`;
    ok('pressing it shows the whole first message in place as plain text: every paragraph, line breaks kept, names put in, tags and script macros left out', opened[0].open === 'true' && opened[0].full === wholeFirst && opened[0].full.length > 500
        && !/[<{]/.test(opened[0].full) && opened[0].label === '시작 상황 1 접기' && opened[0].short === null && opened[1].open === 'false', `${opened[0].open} ${String(opened[0].full).length} / ${String(opened[0].full).slice(0, 120)}`);
    ok('reading is not choosing: the chosen start situation is the one it was', opened.map(row => row.checked).join() === closed.map(row => row.checked).join(), `${closed.map(row => row.checked)} → ${opened.map(row => row.checked)}`);
    const boxFits = await page.evaluate(() => { const box = document.querySelector('[data-easy-start-full]'); const style = getComputedStyle(box); return { preWrap: style.whiteSpace, scrolls: style.overflowY, tall: Math.round(box.getBoundingClientRect().height), wide: box.scrollWidth <= box.clientWidth + 1 }; });
    ok('a long one stays in a box of its own that scrolls and does not push sideways', boxFits.preWrap === 'pre-wrap' && boxFits.scrolls === 'auto' && boxFits.tall <= 400 && boxFits.wide, JSON.stringify(boxFits));
    await press('[data-easy-start="0"] [data-easy-start-open]');
    await sleep(300);
    const second = await starts();
    ok('opening another folds the first; it shows that one\'s text', second[0].open === 'false' && second[0].full === null && second[1].open === 'true' && second[1].full === SECOND, JSON.stringify(second.map(row => [row.open, row.full && row.full.slice(0, 40)])));
    await press('[data-easy-start="0"] [data-easy-start-open]');
    await sleep(300);
    const folded = await starts();
    ok('pressing again folds it', folded.every(row => row.open === 'false' && row.full === null && row.short), JSON.stringify(folded.map(row => row.open)));

    // ---- 5. the lorebook editor and the "작품 설정" window ----
    // 5a. from the work's page: there is no chat column to put the editor on, so it is drawn inside the window. The window must stay.
    await press('[data-easy-detail] [data-easy-work-settings]');
    ok('작품 설정 opens from the work\'s page', await until(() => page.$('[data-easy-sheet] [data-easy-editor]'), 10000));
    const tab = words => page.evaluate(wanted => { const item = [...document.querySelectorAll('[data-easy-sheet] [role="tab"]')].find(button => button.textContent.trim() === wanted); if (item) item.click(); return Boolean(item); }, words);
    const tabNow = () => page.evaluate(() => document.querySelector('[data-easy-sheet] [role="tab"][aria-selected="true"]')?.textContent.trim() || '');
    await tab('로어북 · Grimoire');
    await until(() => page.$('[data-easy-sheet] [data-lorebook-workspace-open]'), 10000);
    await press('[data-easy-sheet] [data-lorebook-workspace-open]');
    const editorShown = () => page.evaluate(() => {
        const editor = document.querySelector('[data-lorebook-dock]');
        const sheet = document.querySelector('[data-easy-sheet]');
        if (!editor) return { editor: false, sheet: Boolean(sheet), sheetShown: sheet ? getComputedStyle(sheet).display !== 'none' : false };
        const rect = editor.getBoundingClientRect();
        const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 200));
        return { editor: true, inSheet: Boolean(sheet && sheet.contains(editor)), inChat: Boolean(editor.closest('[data-easy-chat]')), sheet: Boolean(sheet), sheetShown: sheet ? getComputedStyle(sheet).display !== 'none' : false,
            behind: sheet ? sheet.hasAttribute('data-easy-sheet-behind-editor') : false, onTop: Boolean(top && editor.contains(top)), wide: Math.round(rect.width), tall: Math.round(rect.height), rows: editor.querySelectorAll('[data-lorebook-row]').length };
    });
    await until(async () => (await editorShown()).editor, 10000);
    await sleep(500);
    const fromDetail = await editorShown();
    ok('from the work\'s page the editor is drawn inside the window, so the window stays (hiding it would hide the editor); the editor can be reached', fromDetail.editor && fromDetail.inSheet && fromDetail.sheetShown && !fromDetail.behind && fromDetail.onTop && fromDetail.rows === 2, JSON.stringify(fromDetail));
    await press('[data-lorebook-dock-close]');
    await until(async () => !(await editorShown()).editor, 8000);
    await press('[data-easy-sheet] header button[aria-label="닫기"]');
    await until(async () => !(await page.$('[data-easy-sheet]')), 8000);

    // 5b. from the chat: the editor goes over the chat column, and the window used to lie on top of it
    await startNew();
    ok('"로어북 · Grimoire" opens 작품 설정 on that tab from the chat\'s menu', (await menuItem('로어북 · Grimoire')) && !!(await until(() => page.$('[data-easy-sheet] [data-lorebook-workspace-open]'), 10000)) && (await tabNow()) === '로어북 · Grimoire', await tabNow());
    const before = await editorShown();
    await press('[data-easy-sheet] [data-lorebook-workspace-open]');
    await until(async () => (await editorShown()).editor, 10000);
    await sleep(500);
    const inChat = await editorShown();
    ok('in the chat the editor goes over the chat column and the 작품 설정 window gets out of its way: the editor is on top and can be used', !before.editor && before.sheetShown && inChat.editor && inChat.inChat && !inChat.inSheet && inChat.sheet && !inChat.sheetShown && inChat.behind
        && inChat.onTop && inChat.wide > 600 && inChat.tall > 400 && inChat.rows === 2, `${JSON.stringify(before)} → ${JSON.stringify(inChat)}`);
    // Escape belongs to the editor while it is open: the window (out of sight) must not be closed by it
    await page.evaluate(() => { const editor = document.querySelector('[data-lorebook-dock]'); editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    await until(async () => !(await editorShown()).editor, 8000);
    await sleep(400);
    const afterEscape = await editorShown();
    ok('Escape closes the editor only; the window comes back on the tab it was on', !afterEscape.editor && afterEscape.sheet && afterEscape.sheetShown && !afterEscape.behind && (await tabNow()) === '로어북 · Grimoire', `${JSON.stringify(afterEscape)} / ${await tabNow()}`);
    await press('[data-easy-sheet] [data-lorebook-workspace-open]');
    await until(async () => (await editorShown()).editor, 10000);
    await sleep(300);
    await press('[data-lorebook-dock-close]');
    await until(async () => !(await editorShown()).editor, 8000);
    await sleep(300);
    const afterClose = await editorShown();
    await page.keyboard.press('Escape');
    const sheetGone = await until(async () => !(await page.$('[data-easy-sheet]')), 8000);
    ok('the editor\'s own close button does the same, and then Escape closes the window as before', afterClose.sheetShown && !afterClose.behind && sheetGone && (await where()) === 'chat', `${JSON.stringify(afterClose)} / ${sheetGone} / ${await where()}`);

    // ---- 6. the chat's own menu, whose buttons work through a few lines in RisuBard's chat screen (they go missing silently when a new version is merged) ----
    // (the window opens on its tree at first; which of the two it was opened for shows in its list)
    const slots = () => page.evaluate(() => { const list = document.querySelector('[data-save-dialog-context]') && document.querySelector('[data-story-view="list"][aria-pressed="false"]'); if (list) list.click(); return document.querySelector('[data-save-mode-switcher] [data-save-mode][aria-pressed="true"]')?.getAttribute('data-save-mode') || ''; });
    const noSlots = async () => { await page.keyboard.press('Escape'); return until(async () => !(await page.$('[data-save-dialog-context]')), 6000); };
    await menuItem('세이브');
    const forSaving = await until(slots, 8000);
    await noSlots();
    await menuItem('불러오기');
    const forLoading = await until(slots, 8000);
    await noSlots();
    ok('"세이브" and "불러오기" open the app\'s save slots, each in its own mode', forSaving === 'save' && forLoading === 'load', `${forSaving} ${forLoading}`);
    await menuItem('빠른 세이브');
    const quick = await until(() => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast]')].map(item => item.innerText.trim()).find(text => /퀵세이브/.test(text)) || ''), 10000);
    const wiki = () => page.evaluate(() => document.querySelector('[data-memory-wiki-dock]')?.getAttribute('data-open') === 'true');
    const wikiBefore = await wiki();
    await menuItem('메모리 위키 (BardWiki)');
    const wikiShown = await until(wiki, 8000);
    ok('"메모리 위키 (BardWiki)" opens the memory wiki beside the chat', !wikiBefore && wikiShown === true, `${wikiBefore} → ${wikiShown}`);
    // the arrow that opens the classic sidebar has nothing to open here. (There are two: one while that sidebar is open, as RisuBard has it at first, one on a narrow screen.)
    const arrows = async width => { await page.setViewport({ width, height: 900, deviceScaleFactor: 1 }); await sleep(700); return page.evaluate(() => { const all = [...document.querySelectorAll('[data-easy-chat] button')].filter(button => button.querySelector('svg.lucide-arrow-right, svg.lucide-arrow-left') && !button.closest('header') && /\babsolute\b/.test(button.className) && /\bleft-0\b/.test(button.className)); return { which: all.map(button => (button.querySelector('svg.lucide-arrow-right') ? 'right' : 'left')).join(), shown: all.filter(button => getComputedStyle(button).display !== 'none').length }; }); };
    const narrow = await arrows(900), wide = await arrows(1280);
    ok('the classic sidebar\'s arrow is not to be seen in the chat, on a wide screen or a narrow one', wide.which === 'left' && narrow.which === 'right' && wide.shown + narrow.shown === 0, `${JSON.stringify(wide)} ${JSON.stringify(narrow)}`);

    // ---- nothing was made by looking ----
    await press(homeButton('[data-easy-chat]'));
    await reach('home');
    await sleep(9000);
    const after = (await api.readDb()).db.characters.find(c => c.chaId === chaId);
    // ("새로운 대화 시작" was pressed five times above, and each made a chat: that is what the button is for. Reading start situations made none.)
    ok('the chats that exist are the ones "새로운 대화 시작" made (reading start situations made none), and the bot\'s text is as it was', (after.chats || []).length === chatsBefore + 5 && after.firstMessage === FIRST && after.alternateGreetings[0] === SECOND && after.globalLore.length === 2,
        `chats ${chatsBefore} → ${(after.chats || []).length}`);
    // (what "빠른 세이브" left on the server is looked for here, when the server knows the new chats)
    const quickSlots = [];
    for (const chat of after.chats || []) { const list = await api.post('/api/risubard/memory/save-slot/list', { characterId: chaId, sourceChatId: chat.id }); quickSlots.push(...JSON.stringify(list.json || '').match(/__risubard_quick__[\w-]+/g) || []); }
    ok('"빠른 세이브" really saves: it says so, and the server has it, for that one chat', /저장/.test(quick) && new Set(quickSlots).size === 1, `${quick} / ${[...new Set(quickSlots)].length}`);
    ok('nothing went wrong in the page', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.log('FAIL  the test itself broke — ' + (error && error.stack || error)); process.exit(1); });
