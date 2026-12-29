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
//   · (g36) 레거시 설정의 주 모델·보조 모델을 고를 수 있고 이름이 같이 보이는지, "레거시 모델 모드 고정"일 때도 고를 수 있는지
//   · (g36) 모델의 생각(<Thoughts>…</Thoughts>)이 답으로 들어가지 않는지, 생각만 온 답을 답으로 치지 않는지
//   · (g36) 연필 버튼: 받은 답을 넣기 전에 손으로 고치기, 넣어 둔 등장인물 고치기, 모듈의 소개글·설명 고치기(모델에는 아무것도 가지 않는지)
// 사용: node page-easy-botintro.cjs <base>   (seed2 자료 12개)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const LINE_PROMPT = ['아래는 캐릭터 챗봇의 설정 일부입니다. 이 챗봇이 어떤 작품인지 한국어로 한 문장(60자 이내)의 소개를 써 주세요.', '- 설정에 있는 것만 씁니다. 없는 내용을 지어내지 않습니다.', '- 누가 나오고 어떤 상황인지가 드러나게 씁니다.', '- 인사말, 머리말, 따옴표 없이 소개 한 문장만 출력합니다.'].join('\n');
const CAST_PROMPT = ['아래는 캐릭터 챗봇의 이름과 설정 자료입니다. 이 자료에서 등장인물(사람이나 인격이 있는 존재)만 골라 한국어로 정리해 주세요.', '- 자료에 있는 것만 적습니다. 없는 인물을 지어내지 않습니다.', '- 장소, 물건, 단체, 규칙, 세계관 설명처럼 인물이 아닌 것은 적지 않습니다.',
    '- 한 줄에 한 명씩 적습니다. 자료에 설명할 내용이 있으면 "이름: 한 줄 설명"으로, 이름밖에 없으면 이름만 적습니다.', '- 인물이면 빠짐없이 모두 적습니다. 사용자(주인공) 자신은 적지 않습니다.', '- 인사말, 머리말, 목록 기호 없이 그 줄들만 출력합니다.'].join('\n');

// 앱의 모델 프리셋 하나(시험용 주소를 가리킨다). 레거시 보조 모델은 'test-model', 이 프리셋은 'preset-model'이라는 이름으로 보낸다.
const HELPER_PRESET = {
    id: 'p-helper', name: '도우미 프리셋', createdAt: 100, updatedAt: 100,
    userValues: { apiKey: 'test', modelId: 'preset-model' },
    profileSnapshot: {
        profileId: 'test:standard', profileVersion: 1, providerBaseId: 'test', providerBaseVersion: 1, adapterKind: 'openai-compatible',
        auth: { kind: 'bearer', fields: ['apiKey'] }, endpoint: { kind: 'static', url: 'https://model.invalid/v1/chat/completions' }, modelId: 'preset-model',
        schema: [
            { key: 'apiKey', type: 'string', label: 'API Key', secret: true, mapsTo: { target: 'auth', path: 'apiKey' } },
            { key: 'modelId', type: 'string', label: 'Model ID', mapsTo: { target: 'body', path: 'model' } },
        ],
        uiSchema: { groups: [], fields: [] }, defaults: {}, headerTemplate: { 'Content-Type': 'application/json' }, capabilities: [],
    },
};
const NOT_CHOSEN = '쓰는 모델: 아직 고르지 않았습니다. 고르기 전에는 보내지 않습니다.';
// (g36) the two old-way choices say which model they mean now
const LEGACY_SUB = '앱의 보조 모델 (레거시 설정) · Custom API';
const LEGACY_MAIN = '앱의 주 모델 (레거시 설정) · OpenAI GPT-4o Mini';
const LEGACY_CHOICES = `@legacy=${LEGACY_SUB} | @legacy-main=${LEGACY_MAIN}`;
const ONLY_THOUGHTS = '모델이 생각만 보내고 답은 쓰지 않았습니다. 다시 받아 보세요(계속 그러면 다른 모델을 골라 보세요).';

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
        // (g36) the app's main model, set the old way, is another one than its sub model: a request then tells which of the two it used
        { op: 'add', path: '/aiModel', value: 'gpt4om' }, { op: 'add', path: '/openAIKey', value: 'test' },
        { op: 'replace', path: `/characters/${at}/name`, value: '달빛 여관' },
        { op: 'replace', path: `/characters/${at}/desc`, value: '설명 칸: 여관 주인 미라와 손님들의 이야기.' },
        { op: 'replace', path: `/characters/${at}/firstMessage`, value: '첫 메시지: "어서 오세요."' },
        { op: 'add', path: `/characters/${at}/creatorNotes`, value: '제작자 노트의 글' },
        { op: 'replace', path: `/characters/${at}/globalLore`, value: [lore('미라', '로어 내용: 여관 주인. 비밀이 많다.'), lore('검은 달', '로어 내용: 수상한 조직.'), lore('레온', '로어 내용: 단골 손님.')] },
        { op: 'replace', path: `/characters/${plainAt}/name`, value: '로어 없는 봇' },
        { op: 'replace', path: `/characters/${plainAt}/desc`, value: '혼자 나오는 봇의 설명' },
        { op: 'replace', path: `/characters/${plainAt}/globalLore`, value: [] },
        { op: 'add', path: '/modules', value: [{ name: '세계관 모듈', id: 'm-world', description: '', lorebook: [lore('숲', '모듈 내용: 깊은 숲'), lore('탑', '모듈 내용: 높은 탑')], regex: [], trigger: [] }] },
        // a model preset of the app (RisuBard's own kind of thing): it names another model, so that the test can tell which one a request used
        { op: 'add', path: '/modelPresets', value: [HELPER_PRESET] },
    ], serverHash(read.db));
    ok('a bot with lore, a bot without, a module and a sub model that points at the test are put in', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    const meta = async id => (await db()).characters.find(c => c.chaId === id)?.extentions?.risuEasy || {};

    const app = await appPage(base);
    const { page, net, press, text, asked, answerYes, answerNo, noQuestion, openPanel, openWork } = app;
    ok('the app opens', await app.open());
    const sentMessages = () => (net.sent[0] && net.sent[0].messages) || [];
    const sentText = () => JSON.stringify(net.sent[0] || {});
    // what to ask for is picked with a tab (that sends nothing); only "시작" sends
    const pickKind = async kind => { await press(`[data-easy-work-ai-pick="${kind}"]`); await sleep(150); };
    const startAi = () => press('[data-easy-work-ai-start]');
    const askFor = async kind => { await pickKind(kind); await startAi(); };
    // typing into a box, so that the app hears the change
    const typeInto = (selector, value) => page.$eval(selector, (item, words) => { item.value = words; item.dispatchEvent(new Event('input', { bubbles: true })); }, value);
    const valueOf = selector => page.$eval(selector, item => item.value).catch(() => null);
    const picked = () => page.$$eval('[data-easy-work-ai-pick]', items => items.filter(item => item.getAttribute('aria-selected') === 'true').map(item => item.dataset.easyWorkAiPick).join(','));

    // 1. the box and what it says will be sent
    ok('the work\'s page has "AI 소개"', !!(await openWork(chaId)));
    const closedAtFirst = !(await page.$('[data-easy-work-ai]'));
    await press('[data-easy-work-ai-open]');
    await until(() => page.$('[data-easy-work-ai]'), 5000);
    const pickedAtFirst = await picked();
    const sending = await text('[data-easy-work-ai-sending]');
    await pickKind('cast');
    const sendingCast = await text('[data-easy-work-ai-sending]');
    const pickedCast = await picked();
    await pickKind('line');
    await sleep(800);
    ok('"AI 소개" opens a box where what to ask for is picked with two tabs; each says what would go to the model, and picking sends nothing', closedAtFirst && pickedAtFirst === 'line' && pickedCast === 'cast' && (await picked()) === 'line'
        && sending === '보내는 것: 작품 이름, 설명의 앞부분, 첫 메시지의 앞부분(합쳐서 6,000자까지).'
        && sendingCast === '보내는 것: 작품 이름과 로어북 항목 3개의 이름과 각 항목 내용의 앞부분을 보냅니다. (합쳐서 6,000자까지. 첫 메시지와 대화는 보내지 않습니다.)'
        && net.sent.length === 0 && !(await page.$('[data-easy-work-ai-box]')), `${pickedAtFirst} ${pickedCast} / ${sending} / ${sendingCast} / sent ${net.sent.length}`);

    // 1b. which model: chosen by the user at the head of the box. Nothing chosen = nothing sent.
    const HERE = '[data-easy-work-ai] [data-easy-helper-model="here"]';
    const pick = (selector, value) => page.select(`${selector} [data-easy-helper-select]`, value);
    const choices = selector => page.$$eval(`${selector} [data-easy-helper-select] option`, items => items.map(item => `${item.value}=${item.textContent.trim()}`).join(' | '));
    const modelLine = selector => text(`${selector} [data-easy-helper-line]`);
    const disabledNow = () => page.$eval('[data-easy-work-ai-start]', item => String(item.disabled));
    const startNote = () => text('[data-easy-work-ai-start-note]');
    const first = await page.evaluate(() => {
        const box = document.querySelector('[data-easy-work-ai]');
        const controls = [...box.querySelectorAll('select, button, input')];
        return { firstIsPicker: controls[0]?.matches('[data-easy-helper-select]') === true, before: Boolean(box.querySelector('[data-easy-helper-select]').compareDocumentPosition(box.querySelector('[data-easy-work-ai-start]')) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    ok('the first thing in the box is the choice of the model, before the tabs and "시작": the app\'s model presets, and the app\'s own sub model and main model (set the old way), each with the name of the model it means now', first.firstIsPicker && first.before
        && (await choices(HERE)) === `=기본값 (아직 고르지 않음) | p-helper=도우미 프리셋 | ${LEGACY_CHOICES}`, `${JSON.stringify(first)} / ${await choices(HERE)}`);
    const noteUnchosen = await startNote();
    await askFor('line');
    await askFor('cast');
    await pickKind('line');
    await sleep(1500);
    ok('while no model is chosen it says so, "시작" cannot be pressed and nothing is sent (방주 does not pick a model by itself)', (await modelLine(HERE)) === NOT_CHOSEN && (await disabledNow()) === 'true'
        && noteUnchosen === '위에서 모델을 골라야 시작할 수 있습니다.' && net.sent.length === 0 && !(await page.$('[data-easy-work-ai-box]')), `${await modelLine(HERE)} / ${await disabledNow()} / ${noteUnchosen} / sent ${net.sent.length}`);
    await pick(HERE, 'p-helper');
    await until(async () => (await modelLine(HERE)) === '쓰는 모델: 도우미 프리셋', 5000);
    const noteChosen = await startNote();
    await sleep(800);
    ok('choosing a model sends nothing either: the note says that only "시작" asks', noteChosen === '시작을 눌러야 한 줄 소개를 부탁합니다. 위의 것들은 고르기만 합니다.' && (await disabledNow()) === 'false' && net.sent.length === 0, `${noteChosen} / sent ${net.sent.length}`);
    net.modelAnswer = '프리셋이 쓴 소개';
    await startAi();
    const byPreset = await until(() => text('[data-easy-work-ai-text]'), 20000);
    ok('with a model preset chosen the request goes to that preset\'s model — whatever model the chat that happens to be open is bound to', byPreset === '프리셋이 쓴 소개' && net.sent.length >= 1 && net.sent[0].model === 'preset-model'
        && (net.sent[0].messages || []).length === 2 && net.sent[0].messages[0].content === LINE_PROMPT, `${byPreset} / ${JSON.stringify(net.sent[0] || {}).slice(0, 300)}`);
    // not happy with the answer: another model is chosen at the head and "다시 받기" asks for the same thing again
    net.sent = [];
    await pick(HERE, '@legacy');
    await until(async () => (await modelLine(HERE)) === `쓰는 모델: ${LEGACY_SUB}`, 5000);
    await sleep(600);
    const sentByPicking = net.sent.length;
    net.modelAnswer = '보조 모델이 다시 쓴 소개';
    await press('[data-easy-work-ai-again]');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '보조 모델이 다시 쓴 소개', 20000);
    ok('the app\'s own sub model (set the old way) can be chosen as well; changing the model sends nothing, and "다시 받기" asks the newly chosen one for the same thing', sentByPicking === 0 && (await disabledNow()) === 'false'
        && net.sent.length >= 1 && net.sent[0].model === 'test-model' && net.sent[0].messages[0].content === LINE_PROMPT && (await text('[data-easy-work-ai-text]')) === '보조 모델이 다시 쓴 소개', `${sentByPicking} / ${JSON.stringify(net.sent[0] || {}).slice(0, 200)}`);
    // (g36) the app's own main model, set the old way, can be chosen as well: the request then goes to that one
    net.sent = [];
    await pick(HERE, '@legacy-main');
    await until(async () => (await modelLine(HERE)) === `쓰는 모델: ${LEGACY_MAIN}`, 5000);
    const lineMain = await modelLine(HERE);
    net.modelAnswer = '주 모델이 쓴 소개';
    await press('[data-easy-work-ai-again]');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '주 모델이 쓴 소개', 20000);
    ok('(g36) the app\'s main model (set the old way) can be chosen too, and then the request goes to the main model, with the same approved text', lineMain === `쓰는 모델: ${LEGACY_MAIN}` && net.sent.length >= 1 && net.sent[0].model === 'gpt-4o-mini'
        && (net.sent[0].messages || []).length === 2 && net.sent[0].messages[0].content === LINE_PROMPT && (await text('[data-easy-work-ai-text]')) === '주 모델이 쓴 소개', `${lineMain} / ${JSON.stringify(net.sent[0] || {}).slice(0, 300)}`);
    await pick(HERE, '@legacy');
    await until(async () => (await modelLine(HERE)) === `쓰는 모델: ${LEGACY_SUB}`, 5000);
    await press('[data-easy-work-ai-drop]');
    net.sent = [];

    // 2. the one-line introduction
    net.modelAnswer = '\n"여관 주인 미라와 수상한 손님들의 하룻밤 이야기."\n덧붙인 말';
    await askFor('line');
    const lineShown = await until(() => text('[data-easy-work-ai-text]'), 20000);
    const lineSent = sentMessages();
    ok('for the one-line introduction the model (here the app\'s own sub model) receives the approved text and the name, the beginning of the description and of the first message — nothing else', net.sent[0].model === 'test-model' && lineSent.length === 2 && lineSent[0].role === 'system' && lineSent[0].content === LINE_PROMPT
        && lineSent[1].role === 'user' && lineSent[1].content === '챗봇 이름: 달빛 여관\n설명의 앞부분:\n설명 칸: 여관 주인 미라와 손님들의 이야기.\n첫 메시지의 앞부분:\n첫 메시지: "어서 오세요."'
        && !sentText().includes('로어 내용') && !sentText().includes('제작자 노트의 글') && !sentText().includes('메시지 1:'), sentText().slice(0, 500));
    ok('the answer is shown (its first line, without quotes) and nothing is put in yet', lineShown === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.' && !(await meta(chaId)).subtitle, `${lineShown} / ${JSON.stringify(await meta(chaId))}`);
    await press('[data-easy-work-ai-use]');
    const lineKept = await until(async () => (await meta(chaId)).subtitle === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.', 20000);
    ok('"한 줄 소개에 넣기" puts it in the work\'s one-line introduction and saves it', lineKept === true && !(await page.$('[data-easy-work-ai-box]')) && (await page.evaluate(() => document.body.innerText.includes('여관 주인 미라와 수상한 손님들의 하룻밤 이야기.'))));
    net.sent = [];
    net.modelAnswer = '전혀 다른 새 소개';
    await askFor('line');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '전혀 다른 새 소개', 20000);
    await press('[data-easy-work-ai-use]');
    const replaceAsk = await asked();
    await answerNo();
    await noQuestion();
    await sleep(1200);
    ok('when the work already has another introduction it asks first, and "아니오" changes nothing', replaceAsk.includes('지금 한 줄 소개를 AI가 쓴 것으로 바꿉니다') && replaceAsk.includes('여관 주인 미라와') && (await meta(chaId)).subtitle === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.', replaceAsk.replace(/\s+/g, ' ').slice(0, 200));
    await press('[data-easy-work-ai-drop]');

    // 2b. (g36) the model's thoughts are not the answer. (2026-12-19, the user's own app: the one-line introduction came out as "<Thoughts>".)
    net.sent = [];
    net.modelAnswer = '<Thoughts>\n사용자가 한 줄 소개를 원한다.\n여관 이야기로 보인다.\n</Thoughts>\n\n생각을 뺀 진짜 소개.';
    await askFor('line');
    const withoutThoughts = await until(() => text('[data-easy-work-ai-text]'), 20000);
    ok('(g36) an answer that begins with the model\'s thoughts (<Thoughts>…</Thoughts>) is shown without them', withoutThoughts === '생각을 뺀 진짜 소개.', withoutThoughts);
    net.modelAnswer = '<Thoughts>\n생각만 하다가 끝난 답';
    await press('[data-easy-work-ai-again]');
    const onlyThoughts = await until(() => text('[data-easy-work-ai-error]'), 20000);
    ok('(g36) thoughts with no answer after them are not taken for an answer: it says so and nothing can be put in', onlyThoughts === `한 줄 소개를 받지 못했습니다: ${ONLY_THOUGHTS}` && !(await page.$('[data-easy-work-ai-use]')) && !(await page.$('[data-easy-work-ai-text]')), onlyThoughts);

    // 2c. (g36) the answer can be corrected by hand before it is put in (the pencil button). What is typed goes to no model.
    net.modelAnswer = '고치기 전의 소개';
    await press('[data-easy-work-ai-again]');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '고치기 전의 소개', 20000);
    net.sent = [];
    const pencilWords = await text('[data-easy-work-ai-edit]');
    await press('[data-easy-work-ai-edit]');
    await until(() => page.$('[data-easy-work-ai-edit-box]'), 5000);
    const editAtFirst = { value: await valueOf('[data-easy-work-ai-edit-box]'), useHidden: !(await page.$('[data-easy-work-ai-use]')) };
    await typeInto('[data-easy-work-ai-edit-box]', '버릴 글');
    await press('[data-easy-work-ai-edit-cancel]');
    await sleep(200);
    const afterCancel = await text('[data-easy-work-ai-text]');
    await press('[data-easy-work-ai-edit]');
    await until(() => page.$('[data-easy-work-ai-edit-box]'), 5000);
    await typeInto('[data-easy-work-ai-edit-box]', '   ');
    await press('[data-easy-work-ai-edit-keep]');
    await sleep(200);
    const emptyNote = await text('[data-easy-work-ai-edit-note]');
    await typeInto('[data-easy-work-ai-edit-box]', '"손으로 고친 소개"\n둘째 줄은 버려진다');
    await press('[data-easy-work-ai-edit-keep]');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '손으로 고친 소개', 5000);
    ok('(g36) "고치기" (a pencil) turns the answer into a box to type in; "취소" leaves the answer as it was, an empty box is refused, and "고친 대로 두기" shows the corrected line', pencilWords === '고치기' && editAtFirst.value === '고치기 전의 소개' && editAtFirst.useHidden
        && afterCancel === '고치기 전의 소개' && emptyNote === '글이 비어 있습니다. 한 줄을 적어 주세요.' && (await text('[data-easy-work-ai-text]')) === '손으로 고친 소개', `${pencilWords} / ${JSON.stringify(editAtFirst)} / ${afterCancel} / ${emptyNote} / ${await text('[data-easy-work-ai-text]')}`);
    ok('(g36) correcting by hand sends nothing to a model and puts nothing in yet', net.sent.length === 0 && (await meta(chaId)).subtitle === '여관 주인 미라와 수상한 손님들의 하룻밤 이야기.', `sent ${net.sent.length} / ${(await meta(chaId)).subtitle}`);
    await press('[data-easy-work-ai-use]');
    const editedAsk = await asked();
    await answerYes();
    const editedKept = await until(async () => (await meta(chaId)).subtitle === '손으로 고친 소개', 20000);
    ok('(g36) "한 줄 소개에 넣기" then puts in the corrected line (asking first, because another introduction was there)', editedAsk.includes('지금 한 줄 소개를 AI가 쓴 것으로 바꿉니다') && editedKept === true, `${editedAsk.replace(/\s+/g, ' ').slice(0, 120)} / ${(await meta(chaId)).subtitle}`);
    await noQuestion();

    // 3. the cast: more than eight
    net.sent = [];
    // (g36) the answer begins with thoughts whose lines look like people: they must not be taken for the cast
    net.modelAnswer = ['<Thoughts>', '- 생각 속 인물: 진짜가 아님', '검토: 목록을 만든다', '</Thoughts>', '', '미라: 여관 주인. 비밀이 많다.', '- 레온', ...Array.from({ length: 10 }, (_, index) => `${index + 3}. 손님${index + 1}: 여관의 손님`)].join('\n');
    await askFor('cast');
    const people = await until(async () => { const list = await page.$$eval('[data-easy-work-ai-people] li', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim())); return list.length ? list : null; }, 20000);
    const castSent = sentMessages();
    ok('for the cast the model receives the approved text and the name with the list of lore entries (name and beginning of content) — not the description, not the first message', castSent.length === 2 && castSent[0].content === CAST_PROMPT
        && castSent[1].content === '챗봇 이름: 달빛 여관\n로어북 항목 3개:\n[미라] 로어 내용: 여관 주인. 비밀이 많다.\n[검은 달] 로어 내용: 수상한 조직.\n[레온] 로어 내용: 단골 손님.'
        && !sentText().includes('설명 칸') && !sentText().includes('첫 메시지:') && !sentText().includes('제작자 노트의 글'), sentText().slice(0, 600));
    ok('all twelve people of the answer are shown (no limit of eight; the lines of the model\'s thoughts are not among them), and nothing is put in yet', !!people && people.length === 12 && !people.some(person => person.includes('생각 속') || person.includes('검토')) && people[0] === '미라 — 여관 주인. 비밀이 많다.' && people[1] === '레온' && people[11] === '손님10 — 여관의 손님' && !(await meta(chaId)).cast, JSON.stringify(people));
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
    await askFor('cast');
    await until(async () => (await page.$$eval('[data-easy-work-ai-people] li', items => items.length)) === 2, 20000);
    ok('with "항목 이름만 보내기" on, only the names of the lore entries go — none of their content', sendingNames.includes('보내는 것: 작품 이름과 로어북 항목 3개의 이름만 보냅니다.') && sentMessages().length === 2 && sentMessages()[0].content === CAST_PROMPT
        && sentMessages()[1].content === '챗봇 이름: 달빛 여관\n로어북 항목 3개:\n[미라]\n[검은 달]\n[레온]' && !sentText().includes('로어 내용'), sentText().slice(0, 400));
    await press('[data-easy-work-ai-use]');
    const swapAsk = await asked();
    await answerYes();
    const swapped = await until(async () => ((await meta(chaId)).cast || []).length === 2, 20000);
    ok('putting a new cast over an old one asks first', swapAsk.includes('등장인물 12명을 새로 받은 2명으로 바꿉니다') && swapped === true, swapAsk.replace(/\s+/g, ' '));

    // 4b. (g36) the cast that is kept can be corrected by hand (the pencil beside "등장인물"), and so can an answer before it is put in
    net.sent = [];
    const castPencil = await page.$eval('[data-easy-work-cast-edit]', item => ({ label: item.getAttribute('aria-label'), icon: item.querySelectorAll('svg').length }));
    await press('[data-easy-work-cast-edit]');
    await until(() => page.$('[data-easy-work-cast-edit-box]'), 5000);
    const castBox = await valueOf('[data-easy-work-cast-edit-box]');
    await typeInto('[data-easy-work-cast-edit-box]', '버릴 사람: 취소할 것');
    await press('[data-easy-work-cast-edit-cancel]');
    await sleep(300);
    const castAfterCancel = JSON.stringify((await meta(chaId)).cast);
    await press('[data-easy-work-cast-edit]');
    await until(() => page.$('[data-easy-work-cast-edit-box]'), 5000);
    await typeInto('[data-easy-work-cast-edit-box]', '  \n\n');
    await press('[data-easy-work-cast-edit-save]');
    await sleep(300);
    const castEmptyNote = await text('[data-easy-work-cast-edit-note]');
    await typeInto('[data-easy-work-cast-edit-box]', '미라: 여관 주인\n레온\n\n- 새 인물: 손으로 넣음\n미라: 두 번 적음');
    await press('[data-easy-work-cast-edit-save]');
    const castEdited = await until(async () => ((await meta(chaId)).cast || []).length === 3, 20000);
    const castShown = await page.$$eval('[data-easy-work-cast-person]', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim()));
    ok('(g36) the pencil beside "등장인물" opens the kept cast as lines to type in ("이름: 설명"); "취소" changes nothing, an empty box is refused (with the way to clear it), and "저장" keeps what was typed', castPencil.label === '등장인물 고치기' && castPencil.icon === 1
        && castBox === '미라\n레온' && castAfterCancel === JSON.stringify([{ name: '미라', note: '' }, { name: '레온', note: '' }])
        && castEmptyNote === '한 명도 적혀 있지 않습니다. 모두 지우려면 "취소"를 누른 뒤 "등장인물 지우기"를 쓰세요.' && castEdited === true
        && JSON.stringify((await meta(chaId)).cast) === JSON.stringify([{ name: '미라', note: '여관 주인' }, { name: '레온', note: '' }, { name: '새 인물', note: '손으로 넣음' }])
        && castShown.join(' | ') === '미라 — 여관 주인 | 레온 | 새 인물 — 손으로 넣음' && !(await page.$('[data-easy-work-cast-edit-box]')), `${JSON.stringify(castPencil)} / ${castBox} / ${castAfterCancel} / ${castEmptyNote} / ${JSON.stringify((await meta(chaId)).cast)} / ${castShown.join(' | ')}`);
    net.modelAnswer = '가: 하나\n나: 둘';
    await askFor('cast');
    await until(async () => (await page.$$eval('[data-easy-work-ai-people] li', items => items.length)) === 2, 20000);
    const sentForCast = net.sent.length;
    net.sent = [];
    await press('[data-easy-work-ai-edit]');
    await until(() => page.$('[data-easy-work-ai-edit-box]'), 5000);
    const answerBox = await valueOf('[data-easy-work-ai-edit-box]');
    await typeInto('[data-easy-work-ai-edit-box]', '가: 하나 고침\n다');
    await press('[data-easy-work-ai-edit-keep]');
    await until(async () => (await page.$$eval('[data-easy-work-ai-people] li', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim()).join(' | '))) === '가 — 하나 고침 | 다', 5000);
    ok('(g36) a cast the model wrote can be corrected the same way before it is put in; correcting sends nothing and keeps nothing', sentForCast >= 1 && answerBox === '가: 하나\n나: 둘'
        && (await page.$$eval('[data-easy-work-ai-people] li', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim()).join(' | '))) === '가 — 하나 고침 | 다' && net.sent.length === 0 && ((await meta(chaId)).cast || []).length === 3, `${answerBox} / sent ${net.sent.length} / kept ${((await meta(chaId)).cast || []).length}`);
    await press('[data-easy-work-ai-drop]');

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
    await until(() => page.$('[data-easy-module-intro-box]'), 6000);
    await sleep(1200);
    const moduleReady = { sent: net.sent.length, sending: await text('[data-easy-module-intro-sending]'), note: await text('[data-easy-module-intro-start-note]'), start: await page.$eval('[data-easy-module-intro-start]', item => item.disabled), answer: Boolean(await page.$('[data-easy-module-intro-text]')) };
    ok('the module\'s "AI 소개글" only opens its box: it says what would go and that "시작" must be pressed, and nothing is sent', moduleReady.sent === 0 && moduleReady.start === false && moduleReady.answer === false
        && moduleReady.sending === '보내는 것: 모듈 이름, 로어북 항목의 이름들, 정규식과 트리거의 개수. ("항목 이름만 보내기"가 켜져 있어 항목의 내용은 보내지 않습니다.)'
        && moduleReady.note === '시작을 눌러야 소개글을 부탁합니다. 답은 먼저 보여 드리고, 넣겠다고 하실 때만 설명 칸에 넣습니다.', JSON.stringify(moduleReady));
    await press('[data-easy-module-intro-start]');
    await until(() => text('[data-easy-module-intro-text]'), 20000);
    ok('the module\'s box has the same switch, already on, and "시작" then sends the names of its entries without their content', sharedOn === true && sentMessages().length === 2
        && sentMessages()[1].content === '모듈 이름: 세계관 모듈\n정규식 0개, 트리거 0개\n로어북 항목 2개의 이름: 숲, 탑' && !sentText().includes('모듈 내용'), sentText().slice(0, 400));
    await press('[data-easy-module-intro-drop]');
    await press('[data-easy-intro-names-only]');
    await sleep(300);
    net.sent = [];
    await press('[data-easy-module-intro]');
    await until(() => page.$('[data-easy-module-intro-start]'), 6000);
    const sendingContent = await text('[data-easy-module-intro-sending]');
    await press('[data-easy-module-intro-start]');
    await until(() => text('[data-easy-module-intro-text]'), 20000);
    ok('with the switch off the box says that the beginning of the content goes too', sendingContent === '보내는 것: 모듈 이름, 로어북 항목의 이름들과 내용의 앞부분(합쳐서 6,000자까지), 정규식과 트리거의 개수.', sendingContent);
    ok('switched off there, the module sends the beginning of its content again, and the work\'s page follows the switch', sentText().includes('모듈 내용: 깊은 숲') && (await page.$eval('[data-easy-work-ai-names-only]', item => item.checked)) === false
        && (await text('[data-easy-work-ai-sending]')).includes('각 항목 내용의 앞부분을 보냅니다'));
    // the module's box has the same choice of model at its head, and "다시 받기" asks again with the model chosen there
    const MODULE_HERE = '[data-easy-module-intro-box] [data-easy-helper-model="here"]';
    const moduleFirst = await page.evaluate(() => { const box = document.querySelector('[data-easy-module-intro-box]'); const control = box.querySelector('select, button, input'); return control?.matches('[data-easy-helper-select]') === true ? control.value : 'not first'; });
    await pick(MODULE_HERE, 'p-helper');
    await until(async () => (await modelLine(MODULE_HERE)) === '쓰는 모델: 도우미 프리셋', 5000);
    net.sent = [];
    net.modelAnswer = '프리셋이 쓴 모듈 소개';
    await press('[data-easy-module-intro-again]');
    await until(async () => (await text('[data-easy-module-intro-text]')) === '프리셋이 쓴 모듈 소개', 20000);
    ok('the module\'s box begins with the same choice of model (what was chosen on the work\'s page is still chosen), and after another model is chosen "다시 받기" asks that one', moduleFirst === '@legacy'
        && net.sent.length >= 1 && net.sent[0].model === 'preset-model' && (await db()).modules.find(item => item.id === 'm-world').description === '', `${moduleFirst} / ${JSON.stringify(net.sent[0] || {}).slice(0, 200)}`);
    await pick(MODULE_HERE, '@legacy');
    await until(async () => (await modelLine(MODULE_HERE)) === `쓰는 모델: ${LEGACY_SUB}`, 5000);
    // (g36) the model's thoughts are left out of a module's introduction too
    net.modelAnswer = '<Thoughts>모듈을 살펴본다.</Thoughts>\n생각을 뺀 모듈 소개';
    await press('[data-easy-module-intro-again]');
    await until(async () => (await text('[data-easy-module-intro-text]')) === '생각을 뺀 모듈 소개', 20000);
    const moduleNoThoughts = await text('[data-easy-module-intro-text]');
    // (g36) the answer is corrected by hand before it is put in; then the description itself is corrected in place
    net.sent = [];
    await press('[data-easy-module-intro-edit]');
    await until(() => page.$('[data-easy-module-intro-edit-box]'), 5000);
    const introBox = await valueOf('[data-easy-module-intro-edit-box]');
    await typeInto('[data-easy-module-intro-edit-box]', '손으로 고친 모듈 소개\n둘째 줄도 남는다');
    await press('[data-easy-module-intro-edit-keep]');
    await until(async () => (await page.$eval('[data-easy-module-intro-text]', item => item.textContent).catch(() => '')) === '손으로 고친 모듈 소개\n둘째 줄도 남는다', 5000);
    const moduleBeforeUse = (await db()).modules.find(item => item.id === 'm-world').description;
    await press('[data-easy-module-intro-use]');
    const moduleUsed = await until(async () => (await db()).modules.find(item => item.id === 'm-world').description === '손으로 고친 모듈 소개\n둘째 줄도 남는다', 20000);
    ok('(g36) the module\'s introduction comes without the model\'s thoughts, "고치기" lets it be corrected by hand before it is put in, and "설명 칸에 넣기" puts in the corrected text', moduleNoThoughts === '생각을 뺀 모듈 소개' && introBox === '생각을 뺀 모듈 소개'
        && moduleBeforeUse === '' && moduleUsed === true && net.sent.length === 0, `${moduleNoThoughts} / ${introBox} / ${JSON.stringify(moduleBeforeUse)} / ${moduleUsed} / sent ${net.sent.length}`);
    // (the opened part of a module's row is drawn right under the row, not inside it; only one is open at a time)
    const DESCRIPTION = '[data-easy-module-more]';
    const descriptionPencil = await page.$eval(`${DESCRIPTION} [data-easy-module-description-edit]`, item => item.getAttribute('aria-label'));
    await press(`${DESCRIPTION} [data-easy-module-description-edit]`);
    await until(() => page.$(`${DESCRIPTION} [data-easy-module-description-box]`), 5000);
    const descriptionBox = await valueOf(`${DESCRIPTION} [data-easy-module-description-box]`);
    await typeInto(`${DESCRIPTION} [data-easy-module-description-box]`, '버릴 설명');
    await press(`${DESCRIPTION} [data-easy-module-description-cancel]`);
    await sleep(300);
    const descriptionAfterCancel = await page.$eval(`${DESCRIPTION} [data-easy-module-description]`, item => item.textContent);
    await press(`${DESCRIPTION} [data-easy-module-description-edit]`);
    await until(() => page.$(`${DESCRIPTION} [data-easy-module-description-box]`), 5000);
    await typeInto(`${DESCRIPTION} [data-easy-module-description-box]`, '  설명을 직접 고쳤다  ');
    await press(`${DESCRIPTION} [data-easy-module-description-save]`);
    const descriptionSaved = await until(async () => (await db()).modules.find(item => item.id === 'm-world').description === '설명을 직접 고쳤다', 20000);
    const moduleAfter = (await db()).modules.find(item => item.id === 'm-world');
    ok('(g36) a module\'s description has a pencil of its own: it opens the description to type in, "취소" changes nothing, "저장" keeps the new text — and nothing else of the module changes, nothing goes to a model', descriptionPencil === '세계관 모듈 설명 고치기'
        && descriptionBox === '손으로 고친 모듈 소개\n둘째 줄도 남는다' && descriptionAfterCancel === '손으로 고친 모듈 소개\n둘째 줄도 남는다' && descriptionSaved === true
        && moduleAfter.lorebook.length === 2 && moduleAfter.lorebook[0].content === '모듈 내용: 깊은 숲' && moduleAfter.name === '세계관 모듈' && net.sent.length === 0
        && (await page.$eval(`${DESCRIPTION} [data-easy-module-description]`, item => item.textContent)) === '설명을 직접 고쳤다', `${descriptionPencil} / ${descriptionBox} / ${descriptionAfterCancel} / ${descriptionSaved} / ${moduleAfter.description} / sent ${net.sent.length}`);

    // 5. the model fails: the reason is shown, nothing changes
    net.sent = [];
    net.modelFails = true;
    const before = JSON.stringify(await meta(chaId));
    await askFor('line');
    const failed = await until(() => text('[data-easy-work-ai-error]'), 20000);
    ok('when the model fails the reason is shown and nothing is changed', (failed || '').startsWith('한 줄 소개를 받지 못했습니다:') && !(await page.$('[data-easy-work-ai-use]')) && JSON.stringify(await meta(chaId)) === before, failed);
    net.modelFails = false;

    // 6. taking the cast away
    await press('[data-easy-work-cast-clear]');
    const clearAsk = await asked();
    await answerYes();
    const cleared = await until(async () => !(await meta(chaId)).cast, 20000);
    ok('"등장인물 지우기" asks first and takes only the cast away', clearAsk.includes('등장인물 3명을 지웁니다') && cleared === true && !(await page.$('[data-easy-work-cast]')) && (await meta(chaId)).subtitle === '손으로 고친 소개', clearAsk.replace(/\s+/g, ' '));

    // 7. a work without lore entries
    await noQuestion();
    await press('button[aria-label="뒤로"]');
    await until(() => page.$(`[data-easy-work-card="${plainId}"]`), 10000);
    await openWork(plainId);
    await press('[data-easy-work-ai-open]');
    await until(() => page.$('[data-easy-work-ai]'), 5000);
    await pickKind('cast');
    const plainSendingCast = await text('[data-easy-work-ai-sending]');
    net.sent = [];
    net.modelAnswer = '로어 없는 봇: 혼자 나온다';
    await startAi();
    await until(async () => (await page.$$eval('[data-easy-work-ai-people] li', items => items.length)) === 1, 20000);
    ok('a work without lore entries sends the beginning of its description instead, and says so', plainSendingCast.includes('보내는 것: 작품 이름과 로어북이 없는 작품이라 설명의 앞부분을 보냅니다.') && sentMessages()[0].content === CAST_PROMPT
        && sentMessages()[1].content === '챗봇 이름: 로어 없는 봇\n설명의 앞부분:\n혼자 나오는 봇의 설명', sentText().slice(0, 300));
    await press('[data-easy-work-ai-drop]');
    await press('[data-easy-work-ai-names-only]');
    await sleep(300);
    const plainNames = await text('[data-easy-work-ai-sending]');
    const offForCast = `${await disabledNow()} / ${await startNote()}`;
    await pickKind('line');
    ok('with names only there is nothing to send for the cast of such a work: "시작" is off and says why; for the one-line introduction it is on', plainNames.includes('로어북이 없는 작품이라 이름만으로는 찾을 수 없습니다')
        && offForCast === 'true / 보낼 것이 없어 시작할 수 없습니다(이유는 바로 위 줄에 있습니다).' && (await disabledNow()) === 'false', `${plainNames} / ${offForCast}`);

    // 8. the default: chosen in the easy-mode settings, kept on this device; what was chosen on the spot is forgotten when the app is opened anew
    await press('button[aria-label="뒤로"]');
    await until(() => page.$('button[aria-label="간편 모드 설정"]'), 10000);
    await press('button[aria-label="간편 모드 설정"]');
    const DEFAULT = '[data-easy-helper-section] [data-easy-helper-model="default"]';
    await until(() => page.$(DEFAULT), 10000);
    const defaultAtFirst = `${await choices(DEFAULT)} / ${await modelLine(DEFAULT)}`;
    await pick(DEFAULT, 'p-helper');
    await until(async () => (await modelLine(DEFAULT)) === '쓰는 모델: 도우미 프리셋 (기본값)', 5000);
    ok('the easy-mode settings have "AI 도우미 모델": no default at first (what was chosen on the spot is not a default), and one can be chosen', defaultAtFirst === `=고르지 않음 | p-helper=도우미 프리셋 | ${LEGACY_CHOICES} / ${NOT_CHOSEN}`
        && (await text('[data-easy-helper-section]')).includes('API 키와 모델 프리셋 자체는 바꾸지 않아요'), `${defaultAtFirst} / ${(await text('[data-easy-helper-section]')).slice(0, 200)}`);
    ok('the app opens again', await app.open());
    await openWork(plainId);
    await press('[data-easy-work-ai-open]');
    await until(() => page.$('[data-easy-work-ai]'), 5000);
    const afterReopen = `${await choices(HERE)} / ${await modelLine(HERE)} / ${await page.$eval(`${HERE} [data-easy-helper-select]`, item => item.value)} / ${await disabledNow()}`;
    net.sent = [];
    net.modelAnswer = '기본 모델이 쓴 소개';
    await askFor('line');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '기본 모델이 쓴 소개', 20000);
    ok('opened anew, the default is kept and used: the box says "기본값: …" and the request goes to that model', afterReopen === `=기본값: 도우미 프리셋 | p-helper=도우미 프리셋 | ${LEGACY_CHOICES} / 쓰는 모델: 도우미 프리셋 (기본값) /  / false`
        && net.sent.length >= 1 && net.sent[0].model === 'preset-model', `${afterReopen} / ${JSON.stringify(net.sent[0] || {}).slice(0, 160)}`);
    await press('[data-easy-work-ai-drop]');

    // 9. (g36) the app fixed to the old way ("레거시 모델 모드 고정", the user's own setting): presets are not used at all.
    //    Before, nothing could be chosen then. Now the two old-way models can be: the sub model (as before, when nothing is chosen) or the main model.
    await app.shut();
    // (the app took the session over when it opened; the data is changed from outside with a login of its own)
    await sleep(8000);
    const outside = await client(base).login();
    const locked = await outside.patchDb([{ op: 'add', path: '/nodeOnlyModelModeLock', value: 'legacy' }], serverHash((await outside.readDb()).db));
    ok('the app is fixed to the old way of setting models', locked.status === 200, `status ${locked.status} ${locked.text || ''}`);
    ok('the app opens again', await app.open());
    await openWork(plainId);
    await press('[data-easy-work-ai-open]');
    await until(() => page.$('[data-easy-work-ai]'), 5000);
    const LOCK_LINE = `쓰는 모델: ${LEGACY_SUB} — 앱이 "레거시 모델 모드 고정"이라 모델 프리셋을 쓰지 않습니다.`;
    const lockedAtFirst = { choices: await choices(HERE), line: await modelLine(HERE), note: await text(`${HERE} [data-easy-helper-locked]`), value: await page.$eval(`${HERE} [data-easy-helper-select]`, item => item.value), start: await disabledNow() };
    ok('(g36) fixed to the old way, the picker is still there: no presets in it, the two old-way models are; the preset kept as the default is not used and it says where requests go', lockedAtFirst.choices === `=기본값: ${LEGACY_SUB} | ${LEGACY_CHOICES}`
        && lockedAtFirst.line === LOCK_LINE && lockedAtFirst.value === '' && lockedAtFirst.start === 'false'
        && lockedAtFirst.note === '앱이 "레거시 모델 모드 고정"이라 모델 프리셋은 고를 수 없습니다. 레거시 설정의 주 모델과 보조 모델 중에서 고릅니다.', JSON.stringify(lockedAtFirst));
    net.sent = [];
    net.modelAnswer = '고정 상태에서 보조 모델이 쓴 소개';
    await askFor('line');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '고정 상태에서 보조 모델이 쓴 소개', 20000);
    const lockedSub = net.sent[0] && net.sent[0].model;
    net.sent = [];
    await pick(HERE, '@legacy-main');
    await until(async () => (await modelLine(HERE)) === `쓰는 모델: ${LEGACY_MAIN}`, 5000);
    const lockedMainLine = await modelLine(HERE);
    net.modelAnswer = '고정 상태에서 주 모델이 쓴 소개';
    await press('[data-easy-work-ai-again]');
    await until(async () => (await text('[data-easy-work-ai-text]')) === '고정 상태에서 주 모델이 쓴 소개', 20000);
    ok('(g36) with nothing chosen the request goes to the old-way sub model as before; with the main model chosen it goes to the main model', lockedSub === 'test-model' && lockedMainLine === `쓰는 모델: ${LEGACY_MAIN}`
        && net.sent.length >= 1 && net.sent[0].model === 'gpt-4o-mini' && net.sent[0].messages[0].content === LINE_PROMPT, `${lockedSub} / ${lockedMainLine} / ${JSON.stringify(net.sent[0] || {}).slice(0, 200)}`);
    await press('[data-easy-work-ai-drop]');
    await press('button[aria-label="뒤로"]');
    await until(() => page.$('button[aria-label="간편 모드 설정"]'), 10000);
    await press('button[aria-label="간편 모드 설정"]');
    await until(() => page.$(DEFAULT), 10000);
    const lockedDefault = { choices: await choices(DEFAULT), line: await modelLine(DEFAULT), value: await page.$eval(`${DEFAULT} [data-easy-helper-select]`, item => item.value) };
    await pick(DEFAULT, '@legacy-main');
    await until(async () => (await modelLine(DEFAULT)) === `쓰는 모델: ${LEGACY_MAIN} (기본값)`, 5000);
    ok('(g36) the default can be chosen in the easy-mode settings as well while fixed to the old way (it was only a line of text before)', lockedDefault.choices === `=고르지 않음 (앱의 보조 모델 (레거시 설정)로 보냄) | ${LEGACY_CHOICES}`
        && lockedDefault.line === LOCK_LINE && lockedDefault.value === '' && (await modelLine(DEFAULT)) === `쓰는 모델: ${LEGACY_MAIN} (기본값)`, `${JSON.stringify(lockedDefault)} / ${await modelLine(DEFAULT)}`);

    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASH', error); console.log('TEST CRASHED'); process.exit(1); });
