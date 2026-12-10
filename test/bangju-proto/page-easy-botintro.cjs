'use strict';
// 챗봇(작품)의 AI 한 줄 소개·등장인물과 "항목 이름만 보내기" — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
// 보조 모델로 가는 요청은 시험 브라우저 안에서 가로챈다(실제 모델에는 아무것도 가지 않는다).
//   · 작품 화면의 "AI 소개"를 누르면 무엇이 보내지는지 적힌 칸이 열리는지
//   · 한 줄 소개: 보조 모델에 가는 글이 승인받은 지시문과 "작품 이름, 설명의 앞부분, 첫 메시지의 앞부분"뿐인지(로어북·제작자 노트·대화는 가지 않는지),
//     답을 먼저 보여 주기만 하는지, "한 줄 소개에 넣기"가 넣고, 이미 다른 소개가 있으면 먼저 묻는지
//   · 등장인물: 가는 글이 승인받은 지시문과 "작품 이름, 로어북 항목의 이름과 내용의 앞부분"뿐인지(설명·첫 메시지는 가지 않는지),
//     8명보다 많아도 다 받고, 넣으면 작품 화면에 8명까지 보이고 "더 보기"로 나머지가 펼쳐지는지, "등장인물 지우기"
//   · "항목 이름만 보내기": 켜면 로어북 항목의 내용이 가지 않는지, 모듈의 AI 소개글도 같은 설정을 쓰는지(내용의 앞부분이 가지 않는지)
//   · 로어북이 없는 작품: 설명의 앞부분을 대신 보낸다고 적히고, 이름만 보내기를 켜면 받기 버튼이 꺼지는지
//   · 모델이 실패하면 까닭을 보이고 아무것도 바꾸지 않는지
// 사용: node page-easy-botintro.cjs <base>   (seed2 자료 12개)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const LINE_PROMPT = ['아래는 캐릭터 챗봇의 설정 일부입니다. 이 챗봇이 어떤 작품인지 한국어로 한 문장(60자 이내)의 소개를 써 주세요.', '- 설정에 있는 것만 씁니다. 없는 내용을 지어내지 않습니다.', '- 누가 나오고 어떤 상황인지가 드러나게 씁니다.', '- 인사말, 머리말, 따옴표 없이 소개 한 문장만 출력합니다.'].join('\n');
const CAST_PROMPT = ['아래는 캐릭터 챗봇의 이름과 설정 자료입니다. 이 자료에서 등장인물(사람이나 인격이 있는 존재)만 골라 한국어로 정리해 주세요.', '- 자료에 있는 것만 적습니다. 없는 인물을 지어내지 않습니다.', '- 장소, 물건, 단체, 규칙, 세계관 설명처럼 인물이 아닌 것은 적지 않습니다.',
    '- 한 줄에 한 명씩 적습니다. 자료에 설명할 내용이 있으면 "이름: 한 줄 설명"으로, 이름밖에 없으면 이름만 적습니다.', '- 인물이면 빠짐없이 모두 적습니다. 사용자(주인공) 자신은 적지 않습니다.', '- 인사말, 머리말, 목록 기호 없이 그 줄들만 출력합니다.'].join('\n');

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const db = async () => (await api.readDb()).db;
    const lore = (comment, content) => ({ key: comment, comment, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 });
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const plainAt = read.db.characters.findIndex(c => c.name === 'Bot 0002');
    const chaId = read.db.characters[at].chaId;
    const plainId = read.db.characters[plainAt].chaId;
    const patched = await api.patchDb([
        ...SUB_MODEL_OPS,
        { op: 'replace', path: `/characters/${at}/name`, value: '달빛 여관' },
        { op: 'replace', path: `/characters/${at}/desc`, value: '설명 칸: 여관 주인 미라와 손님들의 이야기.' },
        { op: 'replace', path: `/characters/${at}/firstMessage`, value: '첫 메시지: "어서 오세요."' },
        { op: 'add', path: `/characters/${at}/creatorNotes`, value: '제작자 노트의 글' },
        { op: 'replace', path: `/characters/${at}/globalLore`, value: [lore('미라', '로어 내용: 여관 주인. 비밀이 많다.'), lore('검은 달', '로어 내용: 수상한 조직.'), lore('레온', '로어 내용: 단골 손님.')] },
        { op: 'replace', path: `/characters/${plainAt}/name`, value: '로어 없는 봇' },
        { op: 'replace', path: `/characters/${plainAt}/desc`, value: '혼자 나오는 봇의 설명' },
        { op: 'replace', path: `/characters/${plainAt}/globalLore`, value: [] },
        { op: 'add', path: '/modules', value: [{ name: '세계관 모듈', id: 'm-world', description: '', lorebook: [lore('숲', '모듈 내용: 깊은 숲'), lore('탑', '모듈 내용: 높은 탑')], regex: [], trigger: [] }] },
    ], serverHash(read.db));
    ok('a bot with lore, a bot without, a module and a sub model that points at the test are put in', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    const meta = async id => (await db()).characters.find(c => c.chaId === id)?.extentions?.risuEasy || {};

    const app = await appPage(base);
    const { page, net, press, text, asked, answerYes, answerNo, noQuestion, openPanel, openWork } = app;
    ok('the app opens', await app.open());
    const sentMessages = () => (net.sent[0] && net.sent[0].messages) || [];
    const sentText = () => JSON.stringify(net.sent[0] || {});

    // 1. the box and what it says will be sent
    ok('the work\'s page has "AI 소개"', !!(await openWork(chaId)));
    const closedAtFirst = !(await page.$('[data-easy-work-ai]'));
    await press('[data-easy-work-ai-open]');
    await until(() => page.$('[data-easy-work-ai]'), 5000);
    const sending = await text('[data-easy-work-ai-sending]');
    ok('"AI 소개" opens a box that says what goes to the model for each of the two', closedAtFirst && sending.includes('한 줄 소개: 작품 이름, 설명의 앞부분, 첫 메시지의 앞부분을 보냅니다(합쳐서 6,000자까지).')
        && sending.includes('등장인물: 작품 이름과 로어북 항목 3개의 이름과 각 항목 내용의 앞부분을 보냅니다.') && sending.includes('첫 메시지와 대화는 보내지 않습니다') && net.sent.length === 0, sending);

    // 2. the one-line introduction
    net.modelAnswer = '\n"여관 주인 미라와 수상한 손님들의 하룻밤 이야기."\n덧붙인 말';
    await press('[data-easy-work-ai-line]');
    const lineShown = await until(() => text('[data-easy-work-ai-text]'), 20000);
    const lineSent = sentMessages();
    ok('for the one-line introduction the model receives the approved text and the name, the beginning of the description and of the first message — nothing else', lineSent.length === 2 && lineSent[0].role === 'system' && lineSent[0].content === LINE_PROMPT
        && lineSent[1].role === 'user' && lineSent[1].content === '챗봇 이름: 달빛 여관\n설명의 앞부분:\n설명 칸: 여관 주인 미라와 손님들의 이야기.\n첫 메시지의 앞부분:\n첫 메시지: "어서 오세요."'
        && !sentText().includes('로어 내용') && !sentText().includes('제작자 노트의 글') && !sentText().includes('메시지 1:'), sentText().slice(0, 500));
    ok('the answer is shown (its first line, without quotes) and nothing is put in yet', lineShown === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.' && !(await meta(chaId)).subtitle, `${lineShown} / ${JSON.stringify(await meta(chaId))}`);
    await press('[data-easy-work-ai-use]');
    const lineKept = await until(async () => (await meta(chaId)).subtitle === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.', 20000);
    ok('"한 줄 소개에 넣기" puts it in the work\'s one-line introduction and saves it', lineKept === true && !(await page.$('[data-easy-work-ai-box]')) && (await page.evaluate(() => document.body.innerText.includes('여관 주인 미라와 수상한 손님들의 하룻밤 이야기.'))));
    net.sent = [];
    net.modelAnswer = '전혀 다른 새 소개';
    await press('[data-easy-work-ai-line]');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '전혀 다른 새 소개', 20000);
    await press('[data-easy-work-ai-use]');
    const replaceAsk = await asked();
    await answerNo();
    await noQuestion();
    await sleep(1200);
    ok('when the work already has another introduction it asks first, and "아니오" changes nothing', replaceAsk.includes('지금 한 줄 소개를 AI가 쓴 것으로 바꿉니다') && replaceAsk.includes('여관 주인 미라와') && (await meta(chaId)).subtitle === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.', replaceAsk.replace(/\s+/g, ' ').slice(0, 200));
    await press('[data-easy-work-ai-drop]');

    // 3. the cast: more than eight
    net.sent = [];
    net.modelAnswer = ['미라: 여관 주인. 비밀이 많다.', '- 레온', ...Array.from({ length: 10 }, (_, index) => `${index + 3}. 손님${index + 1}: 여관의 손님`)].join('\n');
    await press('[data-easy-work-ai-cast]');
    const people = await until(async () => { const list = await page.$$eval('[data-easy-work-ai-people] li', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim())); return list.length ? list : null; }, 20000);
    const castSent = sentMessages();
    ok('for the cast the model receives the approved text and the name with the list of lore entries (name and beginning of content) — not the description, not the first message', castSent.length === 2 && castSent[0].content === CAST_PROMPT
        && castSent[1].content === '챗봇 이름: 달빛 여관\n로어북 항목 3개:\n[미라] 로어 내용: 여관 주인. 비밀이 많다.\n[검은 달] 로어 내용: 수상한 조직.\n[레온] 로어 내용: 단골 손님.'
        && !sentText().includes('설명 칸') && !sentText().includes('첫 메시지:') && !sentText().includes('제작자 노트의 글'), sentText().slice(0, 600));
    ok('all twelve people of the answer are shown (no limit of eight), and nothing is put in yet', !!people && people.length === 12 && people[0] === '미라 — 여관 주인. 비밀이 많다.' && people[1] === '레온' && people[11] === '손님10 — 여관의 손님' && !(await meta(chaId)).cast, JSON.stringify(people));
    await press('[data-easy-work-ai-use]');
    const castKept = await until(async () => ((await meta(chaId)).cast || []).length === 12, 20000);
    const shownNow = await page.$$eval('[data-easy-work-cast-person]', items => items.length);
    const moreLabel = await text('[data-easy-work-cast-more]');
    await press('[data-easy-work-cast-more]');
    await sleep(300);
    const shownAll = await page.$$eval('[data-easy-work-cast-person]', items => items.length);
    ok('"등장인물에 넣기" keeps them with the work; the page shows eight and "더 보기" opens the rest', castKept === true && shownNow === 8 && moreLabel === '더 보기 (4명)' && shownAll === 12
        && JSON.stringify(((await meta(chaId)).cast || [])[1]) === JSON.stringify({ name: '레온', note: '' }), `${shownNow} ${moreLabel} ${shownAll}`);

    // 4. names only
    net.sent = [];
    await press('[data-easy-work-ai-names-only]');
    await sleep(300);
    const sendingNames = await text('[data-easy-work-ai-sending]');
    net.modelAnswer = '미라\n레온';
    await press('[data-easy-work-ai-cast]');
    await until(async () => (await page.$$eval('[data-easy-work-ai-people] li', items => items.length)) === 2, 20000);
    ok('with "항목 이름만 보내기" on, only the names of the lore entries go — none of their content', sendingNames.includes('등장인물: 작품 이름과 로어북 항목 3개의 이름만 보냅니다.') && sentMessages().length === 2 && sentMessages()[0].content === CAST_PROMPT
        && sentMessages()[1].content === '챗봇 이름: 달빛 여관\n로어북 항목 3개:\n[미라]\n[검은 달]\n[레온]' && !sentText().includes('로어 내용'), sentText().slice(0, 400));
    await press('[data-easy-work-ai-use]');
    const swapAsk = await asked();
    await answerYes();
    const swapped = await until(async () => ((await meta(chaId)).cast || []).length === 2, 20000);
    ok('putting a new cast over an old one asks first', swapAsk.includes('등장인물 12명을 새로 받은 2명으로 바꿉니다') && swapped === true, swapAsk.replace(/\s+/g, ' '));

    // the module's introduction uses the same setting
    await openPanel();
    await press('[data-easy-addons-tab="modules"]');
    await sleep(300);
    await press('[data-easy-module="m-world"] [data-easy-module-open]');
    await until(() => page.$('[data-easy-intro-names-only]'), 5000);
    const sharedOn = await page.$eval('[data-easy-intro-names-only]', item => item.checked);
    net.sent = [];
    net.modelAnswer = '숲과 탑이 나오는 세계관 모듈입니다.';
    await press('[data-easy-module-intro]');
    await until(() => text('[data-easy-module-intro-text]'), 20000);
    ok('the module\'s "AI 소개글" has the same switch, already on, and then sends the names of its entries without their content', sharedOn === true && sentMessages().length === 2
        && sentMessages()[1].content === '모듈 이름: 세계관 모듈\n정규식 0개, 트리거 0개\n로어북 항목 2개의 이름: 숲, 탑' && !sentText().includes('모듈 내용'), sentText().slice(0, 400));
    await press('[data-easy-module-intro-drop]');
    await press('[data-easy-intro-names-only]');
    await sleep(300);
    net.sent = [];
    await press('[data-easy-module-intro]');
    await until(() => text('[data-easy-module-intro-text]'), 20000);
    ok('switched off there, the module sends the beginning of its content again, and the work\'s page follows the switch', sentText().includes('모듈 내용: 깊은 숲') && (await page.$eval('[data-easy-work-ai-names-only]', item => item.checked)) === false
        && (await text('[data-easy-work-ai-sending]')).includes('각 항목 내용의 앞부분을 보냅니다'));
    await press('[data-easy-module-intro-drop]');

    // 5. the model fails: the reason is shown, nothing changes
    net.sent = [];
    net.modelFails = true;
    const before = JSON.stringify(await meta(chaId));
    await press('[data-easy-work-ai-line]');
    const failed = await until(() => text('[data-easy-work-ai-error]'), 20000);
    ok('when the model fails the reason is shown and nothing is changed', (failed || '').startsWith('한 줄 소개를 받지 못했습니다:') && !(await page.$('[data-easy-work-ai-use]')) && JSON.stringify(await meta(chaId)) === before, failed);
    net.modelFails = false;

    // 6. taking the cast away
    await press('[data-easy-work-cast-clear]');
    const clearAsk = await asked();
    await answerYes();
    const cleared = await until(async () => !(await meta(chaId)).cast, 20000);
    ok('"등장인물 지우기" asks first and takes only the cast away', clearAsk.includes('등장인물 2명을 지웁니다') && cleared === true && !(await page.$('[data-easy-work-cast]')) && (await meta(chaId)).subtitle === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.', clearAsk.replace(/\s+/g, ' '));

    // 7. a work without lore entries
    await noQuestion();
    await press('button[aria-label="뒤로"]');
    await until(() => page.$(`[data-easy-work-card="${plainId}"]`), 10000);
    await openWork(plainId);
    await press('[data-easy-work-ai-open]');
    await until(() => page.$('[data-easy-work-ai]'), 5000);
    const plainSending = await text('[data-easy-work-ai-sending]');
    net.sent = [];
    net.modelAnswer = '로어 없는 봇: 혼자 나온다';
    await press('[data-easy-work-ai-cast]');
    await until(async () => (await page.$$eval('[data-easy-work-ai-people] li', items => items.length)) === 1, 20000);
    ok('a work without lore entries sends the beginning of its description instead, and says so', plainSending.includes('등장인물: 작품 이름과 로어북이 없는 작품이라 설명의 앞부분을 보냅니다.') && sentMessages()[0].content === CAST_PROMPT
        && sentMessages()[1].content === '챗봇 이름: 로어 없는 봇\n설명의 앞부분:\n혼자 나오는 봇의 설명', sentText().slice(0, 300));
    await press('[data-easy-work-ai-drop]');
    await press('[data-easy-work-ai-names-only]');
    await sleep(300);
    const plainNames = await text('[data-easy-work-ai-sending]');
    ok('with names only there is nothing to send for such a work: the button is off and the box says why', plainNames.includes('로어북이 없는 작품이라 이름만으로는 찾을 수 없습니다') && (await page.$eval('[data-easy-work-ai-cast]', item => item.disabled)) === true
        && (await page.$eval('[data-easy-work-ai-line]', item => item.disabled)) === false, plainNames);

    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASH', error); console.log('TEST CRASHED'); process.exit(1); });
