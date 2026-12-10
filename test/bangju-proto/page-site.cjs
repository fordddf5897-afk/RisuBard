'use strict';
// 사이트 프롬으로 작품 만들기(묶음 D-1: K1 기반 표시, K2 붙여넣기로 만들기)를 실제 앱과 실제 브라우저로 본다.
// D-2: 그림 목록 항목, 무작위 문법 변환, 화면 표시 규칙. 실제 대화 화면에서 {img:번호}·<<이미지>> 코드가 그림으로,
// <<나레이션>>·<<이름>>이 표시 없이 나오는지, 저장된 글은 그대로인지를 본다.
// S8: 프리셋 노트. 편집 화면에서 노트를 적고, 대화 화면에서 켜고 끄고, 앱이 모델에 보내려는 요청을 시험 브라우저에서 가로채
// 켜진 노트의 내용만 매 응답 규칙 바로 뒤에 적은 그대로 붙는지, 다 끄면 규칙 한 글자도 안 달라지는지를 본다.
// 앱을 먼저 지어 둬야 한다(dist). 사용: node page-site.cjs <base> <root>   (seed2 자료 12개)
// 서버에 저장된 것은 디스크의 봇 파일에서 읽는다. API로 읽으면 그 순간 앱의 세션을 가져가서, 앱이 하려던 저장이 거절된다.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const zlib = require('node:zlib');
const puppeteer = require('puppeteer-core');
const { client, serverHash } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Every bot the server has written to disk.
function botsOnDisk() {
    const folder = path.join(root, 'characters');
    const bots = [];
    for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
        try { bots.push(JSON.parse(fs.readFileSync(path.join(folder, name, 'metadata.json'), 'utf8'))); } catch { /* being written, or not a bot folder */ }
    }
    return bots;
}
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(250); } }

// A tiny real PNG of one colour, so each test picture is a different file.
function png(red, green, blue) {
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = buffer => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const head = Buffer.alloc(4); head.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(body)); return Buffer.concat([head, body, tail]); };
    const header = Buffer.alloc(13); header.writeUInt32BE(2, 0); header.writeUInt32BE(2, 4); header[8] = 8; header[9] = 2;
    const row = Buffer.from([0, red, green, blue, red, green, blue]);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.concat([row, row]))), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-site-'));
    const files = { smile: path.join(work, 'smile.png'), angry: path.join(work, 'angry.png'), hawa: path.join(work, 'hawa.png'), note: path.join(work, 'note.txt') };
    fs.writeFileSync(files.smile, png(250, 200, 10)); fs.writeFileSync(files.angry, png(200, 20, 20)); fs.writeFileSync(files.hawa, png(20, 60, 220)); fs.writeFileSync(files.note, 'not a picture');

    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 });
    // The four boxes of the home (폴더 · 태그 · 정렬 · 옵션) are folded at first; these tests press what is inside them,
    // so they run with every box unfolded ("all": a value the screen itself cannot choose). page-easy-home.cjs looks at the folded home.
    await page.evaluateOnNewDocument(() => {
        try {
            const key = 'risu-easy-mode:prefs:v1';
            const kept = JSON.parse(localStorage.getItem(key) || '{}');
            if (kept.homePanel !== 'all') localStorage.setItem(key, JSON.stringify({ ...kept, homePanel: 'all' }));
        } catch {}
    });
    async function open() {
        await page.goto(`${base}/?easy`, { waitUntil: 'domcontentloaded' });
        const end = Date.now() + 60000;
        while (Date.now() < end) {
            if (await page.$('[data-easy-home]')) return true;
            if (await page.$('#alert-input')) { await page.type('#alert-input', 'test1234'); await page.keyboard.press('Enter'); await sleep(600); }
            await sleep(300);
        }
        return false;
    }
    const press = selector => page.$eval(selector, item => item.click());
    // BANGJU_SHOTS=<folder> keeps pictures of the new screens, at desk and at phone width, for a look by eye.
    const shot = async name => {
        if (!process.env.BANGJU_SHOTS) return;
        await page.screenshot({ path: path.join(process.env.BANGJU_SHOTS, `${name}-desk.png`) });
        await page.setViewport({ width: 390, height: 800, deviceScaleFactor: 2 }); await sleep(400);
        await page.screenshot({ path: path.join(process.env.BANGJU_SHOTS, `${name}-phone.png`) });
        await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 }); await sleep(400);
    };
    const tab = async name => { await page.$eval(`[data-site-tab="${name}"]`, item => item.click()); await page.waitForSelector(`[data-site-tab="${name}"][aria-selected="true"]`, { timeout: 5000 }); await sleep(100); };
    const fill = async (selector, text, at = 0) => {
        const boxes = await page.$$(selector);
        if (!boxes[at]) throw new Error(`no field ${selector} #${at}; open tab: ${await page.$eval('[data-site-tab][aria-selected="true"]', item => item.textContent.trim()).catch(() => '?')}; dialogs: ${await page.$$eval('[role="alertdialog"], [role="dialog"]', list => list.map(item => (item.getAttribute('aria-label') || item.textContent.trim().slice(0, 40))).join(' | '))}`);
        // Focus and select by script (a mouse click can miss while the layout is still settling), then type like a person.
        await boxes[at].evaluate(box => { box.scrollIntoView({ block: 'center' }); box.focus(); if (box.select) box.select(); });
        await page.keyboard.type(text);
    };
    const field = name => `[data-site-field="${name}"]`;
    const pressButton = text => page.evaluate(wanted => { const button = [...document.querySelectorAll('button')].find(item => item.offsetParent !== null && item.textContent.trim().startsWith(wanted)); if (button) button.click(); return Boolean(button); }, text);
    const answerYes = () => until(() => page.evaluate(() => { const buttons = [...document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')].filter(button => /^(yes|예|네|확인|ok|confirm)$/i.test(button.textContent.trim())); if (buttons.length) buttons[0].click(); return buttons.length > 0; }), 8000);

    // S8: a model address that exists nowhere. The request the app builds for it is caught below, inside the test browser, and never leaves it.
    const setup = await client(base).login();
    const start = await setup.readDb();
    const modelSet = await setup.patchDb([
        { op: 'add', path: '/aiModel', value: 'reverse_proxy' }, { op: 'add', path: '/forceReplaceUrl', value: 'https://model.invalid/v1/chat/completions' },
        { op: 'add', path: '/proxyKey', value: 'test' }, { op: 'add', path: '/proxyRequestModel', value: 'custom' }, { op: 'add', path: '/customProxyRequestModel', value: 'test-model' },
        { op: 'add', path: '/useStreaming', value: false },
        // A prompt layout like a real preset has (the fake data has none): main prompt, description, lorebook, then the chat.
        { op: 'add', path: '/promptTemplate', value: [{ type: 'plain', text: '시험용 메인 프롬프트', role: 'system', type2: 'main' }, { type: 'description' }, { type: 'lorebook' }, { type: 'chat', rangeStart: 0, rangeEnd: 'end' }] },
    ], serverHash(start.db));
    ok('S8 setup: the test data points at a model address that is caught in the test browser', modelSet.status === 200, JSON.stringify(modelSet).slice(0, 200));

    ok('the app opens in easy mode', await open());
    const before = await page.$$eval('[data-easy-work-card]', list => list.length);
    ok('no existing work is marked as site-based', await page.$$eval('[data-easy-site-badge]', list => list.length) === 0 && before > 0, String(before));

    // 작품 추가 → 챗봇 사이트 프롬으로 만들기
    await press('[data-easy-add-work]');
    ok('작품 추가 offers the site-prompt way', await until(() => pressButton('챗봇 사이트 프롬으로 만들기'), 8000));
    await page.waitForSelector('[data-site-editor]', { timeout: 10000 });
    const tabs = await page.$$eval('[data-site-tab]', list => list.map(item => item.textContent.trim()).join(' | '));
    ok('the tabs follow 에덴챗, plus the 루나톡 rule box and the result', tabs === '작품 소개 | 상세 설정 | 캐릭터 설정 | 미디어 에셋 | 시작 상황 | 로어북 | 매 응답 규칙 | 프리셋 노트 | 변환 결과', tabs);

    // saving without a title is refused
    await press('[data-site-save]');
    await sleep(400);
    ok('a work without a title is not made', await answerYes() && await page.$('[data-site-editor]') !== null);

    await fill(field('title'), '에덴하임의 사서');
    await fill(field('subtitle'), '봉인된 서고');
    await fill(field('intro'), '도서관 이야기');
    await fill(field('genre'), '판타지');
    await fill(field('tags'), '도서관, 사서');
    await page.keyboard.press('Tab');
    await tab('world');
    await fill(field('world'), '왕도 지하에 서고가 있다.');
    await tab('characters');
    await fill(field('character-name'), '하와');
    await fill(field('character-detail'), '대사서. 조용하다.');
    await (await page.$('[data-site-character-image]')).uploadFile(files.hawa);
    await press('[data-site-add-character]');
    await fill(field('character-name'), '리노', 1);
    await fill(field('character-detail'), '견습 사서.', 1);

    // pictures: two through the picker, one dropped, one file that is not a picture
    await tab('assets');
    await (await page.$('[data-site-assets]')).uploadFile(files.smile, files.angry);
    await until(async () => (await page.$$('[data-site-asset]')).length === 2);
    await page.evaluate(async () => {
        const blob = await new Promise(resolve => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 3; canvas.getContext('2d').fillRect(0, 0, 3, 3); canvas.toBlob(resolve, 'image/png'); });
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], 'dropped.png', { type: 'image/png' }));
        transfer.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' }));
        document.querySelector('[data-site-drop]').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
    });
    await until(async () => (await page.$$('[data-site-asset]')).length === 3);
    const shown = await page.$$eval('[data-site-asset]', list => list.map(item => item.querySelector('[data-site-asset-number]').textContent.trim() + '=' + item.querySelector('[data-site-field="asset-code"]').value).join(' | '));
    ok('pictures get numbers in the order they arrive, picked or dropped; a non-picture is left out', shown === '1번 · smile.png=1 | 2번 · angry.png=2 | 3번 · dropped.png=3', shown);
    await pressButton('빈 설명을 파일 이름으로 채우기');
    await fill(field('asset-code'), 'smi02', 1);
    const described = await page.$$eval('[data-site-field="asset-description"]', list => list.map(item => item.value).join(','));
    ok('empty descriptions can be filled from the file names', described === 'smile,angry,dropped', described);

    await tab('starts');
    await fill(field('start-title'), '첫 만남');
    await fill(field('start-body'), '<<나레이션>> 문이 열렸다. {img:1}\n<<하와>> "왔어?" 주사위 {{random:1-6}}\n<<이미지>> smi02');
    await press('[data-site-add-start]');
    await fill(field('start-body'), '두 번째 시작', 1);
    await fill(field('start-extra'), '이 시작에서는 밤이다.', 1);
    await tab('lore');
    await press('[data-site-add-lore]');
    await fill(field('lore-name'), '서고');
    await fill(field('lore-content'), '봉인된 서고다.');
    await fill(field('lore-on'), '서고, 봉인');
    await fill(field('lore-off'), '꿈');
    await fill(field('lore-turns'), '5');
    await page.evaluate(() => { document.querySelector('[data-site-lore] details').open = true; });
    await fill(field('lore-order'), '2');
    await fill(field('lore-max'), '20');
    await page.keyboard.press('Tab');
    await tab('rule');
    await fill(field('rule'), '상태창을 매번 출력한다.');
    // S8: two notes (the second starts switched on and has no name), and a third left empty
    await tab('notes');
    await press('[data-site-add-note]');
    await fill(field('note-name'), '전투 길게');
    await fill(field('note-content'), '전투 장면은 길고 자세하게 쓴다.');
    await press('[data-site-add-note]');
    await fill(field('note-content'), '답은 세 문단을 넘기지 않는다.', 1);
    await page.$$eval(field('note-on'), list => list[1].click());
    await press('[data-site-add-note]');
    ok('S8: the notes tab holds the three notes', (await page.$$('[data-site-note]')).length === 3);
    await shot('notes-tab');

    // what will go into the bot is shown before saving
    await tab('result');
    const result = await page.evaluate(() => ({ first: document.querySelector('[data-site-result="first"]').textContent, scripts: [...document.querySelectorAll('[data-site-result="scripts"] li')].map(item => item.textContent.trim()).join(' | '), desc: document.querySelector('[data-site-result="desc"]').textContent, lore: [...document.querySelectorAll('[data-site-result="lore"]')].map(item => item.textContent), notes: document.querySelector('[data-site-notes]')?.textContent.replace(/\s+/g, ' ') || '', assets: document.querySelector('[data-site-result="assets"]').textContent }));
    ok('the result shows the description exactly as it will be stored', result.desc === '[세계관]\n왕도 지하에 서고가 있다.\n\n[등장인물: 하와]\n대사서. 조용하다.\n\n[등장인물: 리노]\n견습 사서.', JSON.stringify(result.desc));
    const PICTURES = '[그림]\n답에 그림을 넣을 때는 {{img::코드}} 라고 쓴다. 아래 목록에 있는 코드만 쓴다.\n1: smile\nsmi02: angry\n3: dropped';
    const FIRST = '<<나레이션>> 문이 열렸다. {img:1}\n<<하와>> "왔어?" 주사위 {{randint::1::6}}\n<<이미지>> smi02';
    ok('and the lorebook marks, the start-only prompt, the pictures and what could not be carried over', result.lore.join(' / ') === '@@exclude_keys 꿈\n@@scan_depth 5\n봉인된 서고다. / @@is_greeting 1\n이 시작에서는 밤이다. / ' + PICTURES
        && result.assets === '1, smi02, 3, 하와' && result.notes.includes('최대 턴(20)') && result.notes.includes('3개'), JSON.stringify(result));
    ok('D-2: the result shows the picture list as approved, the changed random syntax, and the display rules', result.lore[2] === PICTURES && result.first === FIRST && result.notes.includes('무작위 문법 1곳')
        && result.scripts === '그림 {img:번호} | 그림 <<이미지>> 코드 | 지문 표시 <<나레이션>> | 이름표 <<이름>>', JSON.stringify({ first: result.first, scripts: result.scripts, notes: result.notes }));

    const RULE = '상태창을 매번 출력한다.';
    const NOTE_A = '전투 장면은 길고 자세하게 쓴다.'; const NOTE_B = '답은 세 문단을 넘기지 않는다.';
    const shownNotes = await page.evaluate(() => ({ rule: document.querySelector('[data-site-result="rule"]').textContent, notes: [...document.querySelectorAll('[data-site-result="note"]')].map(item => item.textContent), stored: document.querySelector('[data-site-result="stored-notes"]').textContent, names: [...document.querySelectorAll('[data-site-result="note"]')].map(item => item.previousElementSibling.textContent.replace(/\s+/g, ' ').trim()) }));
    ok('S8: the result shows the rule as typed, the two notes as typed, and that the empty one is left out', shownNotes.rule === RULE && shownNotes.notes.join('|') === `${NOTE_A}|${NOTE_B}` && result.notes.includes('내용이 빈 프리셋 노트 1개')
        && shownNotes.names.join('|') === '전투 길게 · 새 채팅에서는 꺼 둠|노트 2 · 새 채팅에서 처음부터 켜 둠', JSON.stringify({ shownNotes, notes: result.notes }));
    ok('S8: and the value written to the bot, which is the rule followed by one switch block per note', new RegExp(`^${RULE}\\{\\{#when::keep::\\{\\{getvar::bangju_note_[A-Za-z0-9_-]+\\}\\}::is::1\\}\\}\\n${NOTE_A}\\{\\{/when\\}\\}\\{\\{#when::keep::\\{\\{getvar::bangju_note_[A-Za-z0-9_-]+\\}\\}::isnot::0\\}\\}\\n${NOTE_B}\\{\\{/when\\}\\}$`).test(shownNotes.stored), JSON.stringify(shownNotes.stored));

    await press('[data-site-save]');
    await page.waitForSelector('[data-easy-edit-site]', { timeout: 15000 });
    ok('making it opens the work page, marked as site-based, with a button to edit the site fields', await page.$('[data-easy-site-badge]') !== null && await page.$('[data-site-editor]') === null);

    // what the server holds, once the app has saved
    const stored = await until(() => botsOnDisk().find(c => c.name === '에덴하임의 사서' && c.desc), 30000);
    const site = stored?.extentions?.bangju?.site;
    const noteIds = (site?.notes || []).map(note => note.id);
    const STORED_RULE = `${RULE}{{#when::keep::{{getvar::bangju_note_${noteIds[0]}}}::is::1}}\n${NOTE_A}{{/when}}{{#when::keep::{{getvar::bangju_note_${noteIds[1]}}}::isnot::0}}\n${NOTE_B}{{/when}}`;
    ok('S8: the form keeps the three notes as typed, and the bot holds the rule followed by the two switch blocks', noteIds.length === 3 && site.notes[0].name === '전투 길게' && site.notes[0].on === false && site.notes[1].on === true && site.notes[1].content === NOTE_B && site.notes[2].content === ''
        && stored.depth_prompt.prompt === STORED_RULE && stored.depth_prompt.prompt === shownNotes.stored, JSON.stringify({ notes: site?.notes, rule: stored?.depth_prompt }));
    ok('the bot holds the converted fields', Boolean(stored) && stored.desc === result.desc && stored.firstMessage === FIRST && JSON.stringify(stored.alternateGreetings) === '["두 번째 시작"]'
        && stored.depth_prompt.depth === 0 && !stored.postHistoryInstructions && stored.creatorNotes === '도서관 이야기' && JSON.stringify(stored.tags) === '["판타지","도서관","사서"]', JSON.stringify({ desc: stored?.desc, tags: stored?.tags, rule: stored?.depth_prompt }));
    ok('its lorebook entries carry the marks and are tagged as made by the form', stored.globalLore.length === 3 && stored.globalLore[0].key === '서고,봉인' && stored.globalLore[0].insertorder === 998 && stored.globalLore[0].extentions?.bangju === true
        && stored.globalLore[1].alwaysActive === true && stored.globalLore[1].content.startsWith('@@is_greeting 1'), JSON.stringify(stored.globalLore.map(l => [l.key, l.insertorder, l.alwaysActive])));
    const rules = stored.customscript || [];
    ok('D-2: the picture list is an always-on lorebook entry, and the display rules are display-only scripts', stored.globalLore[2].comment === '그림 목록' && stored.globalLore[2].alwaysActive === true && stored.globalLore[2].content === PICTURES && stored.globalLore[2].extentions?.bangju === true
        && rules.length === 4 && rules.every(rule => rule.type === 'editdisplay' && rule.comment.startsWith('방주 · ') && rule.ableFlag === true), JSON.stringify({ list: stored.globalLore[2], rules: rules.map(rule => [rule.comment, rule.type]) }));
    ok('D-2: the form keeps the text as it was typed', site.starts[0].body === '<<나레이션>> 문이 열렸다. {img:1}\n<<하와>> "왔어?" 주사위 {{random:1-6}}\n<<이미지>> smi02', JSON.stringify(site.starts[0].body));
    const assets = stored.additionalAssets || [];
    ok('the pictures are the bot\'s own assets, under their codes and the character\'s name, and the cover is set', assets.map(a => a[0]).join() === '1,smi02,3,하와' && assets.every(a => /^assets\//.test(a[1]) && a[2] === 'png')
        && new Set(assets.map(a => a[1])).size === 4 && stored.image === assets[3][1], JSON.stringify(assets));
    ok('the site fields are kept as written, next to the easy-mode titles', stored.extentions.bangju.base === 'site' && site.title === '에덴하임의 사서' && site.world === '왕도 지하에 서고가 있다.' && site.lore[0].maxTurn === 20 && site.lore[0].order === 2
        && site.assets.length === 3 && site.starts[1].extra === '이 시작에서는 밤이다.' && stored.extentions.risuEasy.subtitle === '봉인된 서고' && JSON.stringify(stored.extentions.risuEasy.startTitles) === '["첫 만남",""]', JSON.stringify(stored.extentions).slice(0, 300));
    const others = botsOnDisk().filter(c => c.name !== '에덴하임의 사서');
    ok('no other bot was given the value', others.length === before && others.every(c => !c.extentions?.bangju));

    // D-2 on the real chat screen: the first message as the app draws it
    ok('a new chat starts from the work page', await pressButton('새로운 대화 시작') && !!(await until(() => page.$('[data-easy-chat] .chattext'), 15000)));
    const drawn = await until(async () => {
        const state = await page.evaluate(() => {
            const body = document.querySelector('[data-easy-chat] .chattext');
            const pictures = [...body.querySelectorAll('img')];
            return { text: body.innerText.replace(/\s+/g, ' ').trim(), pictures: pictures.length, loaded: pictures.filter(picture => picture.complete && picture.naturalWidth > 0).length, sources: new Set(pictures.map(picture => picture.src)).size, bold: [...body.querySelectorAll('strong')].map(item => item.textContent).join(',') };
        });
        return state.pictures === 2 && state.loaded === 2 && state;
    }, 15000);
    const seen = drawn || await page.evaluate(() => { const body = document.querySelector('[data-easy-chat] .chattext'); return { text: body.innerText, html: body.innerHTML.slice(0, 600) }; });
    ok('D-2: {img:번호} and <<이미지>> 코드 are drawn as the two pictures', !!drawn && drawn.sources === 2, JSON.stringify(seen));
    ok('D-2: the narration mark is gone, the name is a bold name, and the dice shows a number from 1 to 6', !!drawn && !drawn.text.includes('<<') && !drawn.text.includes('{img') && !drawn.text.includes('{{') && drawn.bold === '하와'
        && /^문이 열렸다\. 하와 ["“]왔어\?["”] 주사위 [1-6]$/.test(drawn.text), JSON.stringify(seen));
    const afterChat = botsOnDisk().find(c => c.name === '에덴하임의 사서');
    ok('D-2: drawing changed nothing in the stored bot', afterChat.firstMessage === FIRST, JSON.stringify(afterChat.firstMessage));

    // S8 on the real chat screen: the switches, and what the app sends to the model for each setting
    const sent = [];
    const onRequest = request => {
        const url = request.url();
        if (request.method() === 'POST' && /\/api\/model-jobs$/.test(url)) {
            // The app hands the request to the server here. Keep what it would send, and refuse, so it goes on to the direct path below.
            try { sent.push(JSON.parse(JSON.parse(request.postData()).body)); } catch (error) { sent.push({ unreadable: String(error) }); }
            return request.respond({ status: 404, contentType: 'application/json', body: '{}' });
        }
        if (/\/proxy2$/.test(url)) {
            if (request.method() === 'POST' && sent.length === 0) { try { sent.push(JSON.parse(request.postData())); } catch (error) { sent.push({ unreadable: String(error) }); } }
            return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '가짜 답' }, finish_reason: 'stop' }] }) });
        }
        return request.continue();
    };
    await page.setRequestInterception(true);
    page.on('request', onRequest);
    // Sends one line in the chat and returns the texts the app put into the request for the model.
    const say = async text => {
        sent.length = 0;
        const answers = await page.$$eval('[data-easy-chat] .chattext', list => list.length);
        await page.$eval('[data-easy-chat] textarea.text-input-area', box => { box.scrollIntoView({ block: 'center' }); box.focus(); });
        await page.keyboard.type(text);
        await page.keyboard.press('Enter');
        const got = await until(() => sent.length > 0, 20000);
        await until(async () => (await page.$$eval('[data-easy-chat] .chattext', list => list.length)) >= answers + 2, 15000);
        const body = sent[0] || {};
        if (process.env.BANGJU_SHOW_REQUEST) console.log(`REQUEST after "${text}"\n` + (body.messages || []).map((message, at) => `  ${at} ${message.role}: ${JSON.stringify(message.content).slice(0, 150)}`).join('\n'));
        return { got, roles: (body.messages || []).map(message => message.role), texts: (body.messages || []).map(message => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content))), raw: JSON.stringify(body).slice(0, 400) };
    };
    const ruleSent = texts => texts.filter(text => text.includes(RULE));
    const switches = () => page.$$eval('[data-easy-note]', list => list.map(item => `${item.querySelector('[data-easy-note-name]').textContent.trim()}=${item.querySelector('[role="switch"]').getAttribute('aria-checked')}`).join(' | '));
    const flip = at => page.$$eval('[data-easy-note] [role="switch"]', (list, index) => list[index].click(), at);
    const closeNotes = async () => { await page.keyboard.press('Escape'); await until(async () => !(await page.$('[data-easy-notes]')), 5000); };
    const badge = () => page.$eval('[data-easy-notes-count]', item => item.textContent.trim()).catch(() => '(none)');

    ok('S8: the chat screen has the notes button, showing one note switched on', await page.$('[data-easy-notes-open]') !== null && await badge() === '1', await badge());
    const first = await say('안녕');
    ok('S8: a new chat sends the rule followed by the note that starts on, exactly as typed, and not the other note', first.got && ruleSent(first.texts).length === 1 && ruleSent(first.texts)[0] === `${RULE}\n${NOTE_B}` && !first.texts.some(text => text.includes(NOTE_A))
        && !first.texts.some(text => text.includes('bangju_note') || text.includes('#when')), JSON.stringify({ rule: ruleSent(first.texts), raw: first.raw }));
    ok('S8: the rule is the last thing in the request', first.texts.length > 0 && first.texts[first.texts.length - 1] === `${RULE}\n${NOTE_B}`, JSON.stringify(first.texts.slice(-2)));

    await press('[data-easy-notes-open]');
    await page.waitForSelector('[data-easy-notes]', { timeout: 5000 });
    const atFirst = await switches();
    await shot('notes-sheet');
    await flip(0);
    await until(async () => (await switches()) === '전투 길게=true | 노트 2=true', 5000);
    ok('S8: the sheet lists the two notes with their switches, and a note can be switched on', atFirst === '전투 길게=false | 노트 2=true' && await switches() === '전투 길게=true | 노트 2=true' && await badge() === '2', `${atFirst} → ${await switches()} / ${await badge()}`);
    await closeNotes();
    await shot('chat-header');
    const both = await say('둘 다');
    ok('S8: with both on, both follow the rule in the order they were written', ruleSent(both.texts).length === 1 && ruleSent(both.texts)[0] === `${RULE}\n${NOTE_A}\n${NOTE_B}`, JSON.stringify(ruleSent(both.texts)));

    await press('[data-easy-notes-open]');
    await page.waitForSelector('[data-easy-notes]', { timeout: 5000 });
    await flip(0); await flip(1);
    await until(async () => (await switches()) === '전투 길게=false | 노트 2=false', 5000);
    await closeNotes();
    const none = await say('다 끔');
    ok('S8: with every note off, the rule goes out exactly as typed and nothing else of the notes does', ruleSent(none.texts).length === 1 && ruleSent(none.texts)[0] === RULE && none.texts[none.texts.length - 1] === RULE
        && !none.texts.some(text => text.includes(NOTE_A) || text.includes(NOTE_B)) && await badge() === '(none)', JSON.stringify({ rule: ruleSent(none.texts), last: none.texts.slice(-1), badge: await badge() }));
    const sameBefore = { a: first.texts.slice(0, 1), b: none.texts.slice(0, 1) };
    ok('S8: the notes change nothing else in the request (the first message of it is the same with and without them)', JSON.stringify(sameBefore.a) === JSON.stringify(sameBefore.b) && sameBefore.a.length === 1, JSON.stringify(sameBefore).slice(0, 300));
    page.off('request', onRequest);
    await page.setRequestInterception(false);
    const afterNotes = botsOnDisk().find(c => c.name === '에덴하임의 사서');
    ok('S8: switching notes changed nothing in the bot itself', afterNotes.depth_prompt.prompt === STORED_RULE && afterNotes.firstMessage === FIRST && JSON.stringify(afterNotes.extentions.bangju.site.notes) === JSON.stringify(site.notes));
    // the first note is left on, so that the reload below can show the chat remembers it
    await press('[data-easy-notes-open]');
    await page.waitForSelector('[data-easy-notes]', { timeout: 5000 });
    await flip(0);
    await until(async () => (await switches()) === '전투 길게=true | 노트 2=false', 5000);
    await closeNotes();
    // The chat's own values, as the server wrote them to disk.
    const chatStates = () => {
        const folder = path.join(root, 'characters', '에덴하임의 사서', 'chats');
        const found = [];
        for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
            try { const state = JSON.parse(fs.readFileSync(path.join(folder, name, 'metadata.json'), 'utf8')).scriptstate; if (state) found.push(JSON.stringify(state)); } catch { /* being written */ }
        }
        return found;
    };
    const wantedState = JSON.stringify({ [`$bangju_note_${noteIds[0]}`]: '1', [`$bangju_note_${noteIds[1]}`]: '0' });
    const savedState = await until(() => { const states = chatStates(); return states.length === 1 && states[0] === wantedState && states; }, 30000);
    ok('S8: the switches are saved in that chat only (one chat holds them, as on and off)', Boolean(savedState), JSON.stringify(chatStates()));

    // after a reload: the home marks it, and the site editor opens with what was written
    ok('the app opens again', await open());
    const marked = await page.$$eval('[data-easy-work-card]', list => list.filter(card => card.querySelector('[data-easy-site-badge]')).map(card => card.querySelector('p.font-semibold').textContent.trim()).join());
    ok('on the home only that work is marked', marked === '에덴하임의 사서', marked);
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-work-card]')].find(card => card.querySelector('[data-easy-site-badge]')).click());
    await page.waitForSelector('[data-easy-edit-site]', { timeout: 10000 });
    await press('[data-easy-edit-site]');
    await page.waitForSelector('[data-site-editor]', { timeout: 10000 });
    await tab('world');
    const again = { title: await (async () => { await tab('intro'); return page.$eval(field('title'), item => item.value); })(), world: await (async () => { await tab('world'); return page.$eval(field('world'), item => item.value); })(), pictures: await (async () => { await tab('assets'); return (await page.$$('[data-site-asset]')).length; })(), keys: await (async () => { await tab('lore'); return page.$eval(field('lore-on'), item => item.value); })() };
    ok('the site editor shows the same fields again', again.title === '에덴하임의 사서' && again.world === '왕도 지하에 서고가 있다.' && again.pictures === 3 && again.keys === '서고, 봉인', JSON.stringify(again));

    // an edit: one picture removed, the world changed (what is kept from elsewhere is checked in siteWork.test.ts)
    await tab('assets');
    await page.evaluate(() => document.querySelectorAll('[data-site-remove-asset]')[2].click());
    await tab('world');
    await fill(field('world'), '왕도 지하에 서고가 있다. 열쇠는 하나다.');
    await press('[data-site-save]');
    ok('saving an existing work asks first', await answerYes());
    await page.waitForSelector('[data-easy-edit-site]', { timeout: 15000 });
    const edited = await until(() => botsOnDisk().find(c => c.name === '에덴하임의 사서' && c.desc.includes('열쇠는 하나다')) || null, 30000);
    const last = edited || botsOnDisk().find(c => c.name === '에덴하임의 사서');
    ok('the edit replaces what the form made and removes the dropped picture from the bot', Boolean(edited) && edited.additionalAssets.map(a => a[0]).join() === '1,smi02,하와' && edited.globalLore.length === 3 && edited.extentions.bangju.site.assets.length === 2
        && edited.globalLore[2].content === PICTURES.replace('\n3: dropped', '') && edited.customscript.length === 4,
        JSON.stringify({ saved: Boolean(edited), desc: last?.desc?.slice(-30), assets: last?.additionalAssets?.map(a => a[0]), lore: last?.globalLore?.length, siteAssets: last?.extentions?.bangju?.site?.assets?.length, editorOpen: await page.$('[data-site-editor]') !== null, dialogs: await page.$$eval('[role="alertdialog"], [role="dialog"]', list => list.map(item => item.textContent.trim().slice(0, 60)).join(' | ')) }));

    // S8 after the reload above: the chat still knows which notes are on, and an edit of other fields kept the notes
    ok('S8: the edit of other fields kept the notes and the rule with its switch blocks', last.depth_prompt.prompt === STORED_RULE && JSON.stringify(last.extentions.bangju.site.notes) === JSON.stringify(site.notes), JSON.stringify(last.depth_prompt));
    ok('S8: the chat is continued from the work page', await pressButton('이어하기') && !!(await until(() => page.$('[data-easy-chat] .chattext'), 15000)));
    await until(() => page.$('[data-easy-notes-open]'), 10000);
    await press('[data-easy-notes-open]');
    await page.waitForSelector('[data-easy-notes]', { timeout: 5000 });
    ok('S8: after a reload the chat shows the switches as they were left', await switches() === '전투 길게=true | 노트 2=false' && await badge() === '1', `${await switches()} / ${await badge()}`);
    await closeNotes();

    // S8 without a rule: the notes are carried by one always-on lorebook entry at the same place, and an empty message is never sent
    await page.$eval('[data-easy-chat] button[aria-label="뒤로"]', item => item.click());
    await page.waitForSelector('[data-easy-edit-site]', { timeout: 10000 });
    await press('[data-easy-edit-site]');
    await page.waitForSelector('[data-site-editor]', { timeout: 10000 });
    await tab('rule');
    await page.$eval(field('rule'), box => { box.focus(); box.select(); });
    await page.keyboard.press('Backspace');
    await press('[data-site-save]');
    ok('S8: saving the work without a rule asks first', await answerYes());
    await page.waitForSelector('[data-easy-edit-site]', { timeout: 15000 });
    const NOTES_ENTRY = `@@depth 0\n{{#when::keep::{{getvar::bangju_note_${noteIds[0]}}}::is::1}}${NOTE_A}\n{{/when}}{{#when::keep::{{getvar::bangju_note_${noteIds[1]}}}::isnot::0}}${NOTE_B}\n{{/when}}`;
    const ruleless = await until(() => botsOnDisk().find(c => c.name === '에덴하임의 사서' && c.depth_prompt && c.depth_prompt.prompt === '') || null, 30000);
    const notesEntry = (ruleless?.globalLore || []).find(entry => entry.comment === '프리셋 노트');
    ok('S8: without a rule the bot holds no rule and one always-on entry with the switch blocks', Boolean(ruleless) && ruleless.globalLore.length === 4 && notesEntry?.alwaysActive === true && notesEntry.content === NOTES_ENTRY && notesEntry.extentions?.bangju === true,
        JSON.stringify({ rule: botsOnDisk().find(c => c.name === '에덴하임의 사서')?.depth_prompt, entry: notesEntry }));
    ok('S8: the same chat is continued', await pressButton('이어하기') && !!(await until(() => page.$('[data-easy-chat] .chattext'), 15000)));
    await page.setRequestInterception(true);
    page.on('request', onRequest);
    const alone = await say('규칙 없이');
    ok('S8: without a rule, the note that is on is the last thing in the request, as typed, in a message of its own', alone.got && alone.texts.length > 0 && alone.texts[alone.texts.length - 1] === NOTE_A && alone.roles[alone.roles.length - 1] === 'system' && alone.texts[alone.texts.length - 2] === '규칙 없이' && !alone.texts.some(text => text.includes(RULE) || text.includes(NOTE_B) || text.includes('bangju_note') || text.includes('#when') || text.includes('@@depth')),
        JSON.stringify({ last: alone.texts.slice(-2), raw: alone.raw.slice(0, 200) }));
    await press('[data-easy-notes-open]');
    await page.waitForSelector('[data-easy-notes]', { timeout: 5000 });
    await flip(0);
    await until(async () => (await switches()) === '전투 길게=false | 노트 2=false', 5000);
    await closeNotes();
    const nothing = await say('아무 노트도 없이');
    ok('S8: without a rule and with every note off, nothing of the notes is sent and no message is empty', nothing.got && nothing.texts.length > 0 && nothing.texts.every(text => text.trim() !== '') && !nothing.texts.some(text => text.includes(NOTE_A) || text.includes(NOTE_B) || text.includes('#when') || text.includes('@@depth'))
        && nothing.texts.length === alone.texts.length + 1 && nothing.texts[nothing.texts.length - 1] === '아무 노트도 없이', JSON.stringify({ count: [alone.texts.length, nothing.texts.length], last: nothing.texts.slice(-2) }));
    page.off('request', onRequest);
    await page.setRequestInterception(false);

    // K1 on the home: a chip shows only the site-based works
    ok('the app opens once more', await open());
    const all = await page.$$eval('[data-easy-work-card]', list => list.length);
    const chip = await page.$eval('[data-easy-site-only]', item => item.textContent.trim());
    await press('[data-easy-site-only]');
    await sleep(300);
    const only = await page.$$eval('[data-easy-work-card] p.font-semibold', list => list.map(item => item.textContent.trim()).join());
    await press('[data-easy-site-only]');
    await sleep(300);
    ok('the home has a chip that shows only site-based works', chip === '사이트 기반 1' && only === '에덴하임의 사서' && await page.$$eval('[data-easy-work-card]', list => list.length) === all && all === before + 1, `${chip} / ${only} / ${all}`);

    // K1 in the archive page: the same mark and a button to see only those (the bot is stored like any other)
    await page.goto(`${base}/bangju/archive`, { waitUntil: 'domcontentloaded' });
    // this browser has the app open and signed in: the archive page goes by the same sign-in cookie and does not ask for the password
    await page.waitForFunction(() => document.querySelectorAll('#list .row').length > 0, { timeout: 15000 });
    ok('in a browser where the app is signed in, the archive page opens without asking for the password', await page.$eval('#login', box => box.classList.contains('hidden')) && await page.$eval('#password', input => input.value === ''));
    const siteRows = await until(() => page.$$eval('#list .row', rows => rows.filter(row => row.querySelector('.tags .site')).map(row => row.querySelector('.name').textContent).join()), 15000);
    const button = await page.$eval('#siteOnly', item => (item.classList.contains('hidden') ? '(hidden)' : item.textContent));
    // (the button is among the options: 옵션 is unfolded first, the way a person does)
    await page.click('#menuTools');
    await page.click('#siteOnly');
    await sleep(300);
    const filtered = await page.$$eval('#list .row .name', rows => rows.map(row => row.textContent).join());
    await page.click('#menuTools');
    const folded = await page.$eval('#menuTools', item => item.textContent.replace(/\s+/g, ' ').trim());
    ok('the archive page marks it and can show only site-based bots; folded away, 옵션 still says that only those are shown', siteRows === '에덴하임의 사서' && button === '사이트 기반만 보기 (1개)' && filtered === '에덴하임의 사서'
        && folded === '옵션사이트 기반만 보는 중', `${siteRows} / ${button} / ${filtered} / ${folded}`);

    ok('the app ran without script errors', errors.length === 0, errors.slice(0, 3).join(' ; '));
    await browser.close();
    fs.rmSync(work, { recursive: true, force: true });
})().catch(e => { console.error('PAGE TEST FAILED', e); process.exit(1); });
