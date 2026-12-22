'use strict';
// RisuBard의 네 화면에서 "이 화면에 쓸 모델" 고르기(g37) — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
//
// 페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오의 번역 · 로어 분석은 RisuBard의 화면이고, 넷 다 "열려 있는 채팅의 주 모델"로만
// 보내게 되어 있었다(2026-12-19 사용자: 페르소나 초안 하나에도 가장 비싼 모델이 잡혔다).
// 이제 넷 다 AI 도우미 모델을 따르고, 화면마다 따로 고를 수 있다. 여기서 보는 것:
//   · 아무것도 고르지 않았으면 전과 똑같이 간다(주 모델, 답도 그대로) — 방주가 아무것도 바꾸지 않는다
//   · 화면에서 고르면 그 모델로 간다(프리셋 / 레거시 보조 / 레거시 주), 고른 것은 화면마다 따로 기억된다
//   · AI 도우미 기본값을 고르면 따로 고르지 않은 화면이 그것을 따른다. "전과 같이"를 고른 화면은 전처럼 간다
//   · 모델에 가는 글은 어느 모델을 고르든 같다
//   · 모델을 골랐을 때는 답에서 모델의 생각(<Thoughts>…)이 빠진다
//   · 골라 둔 프리셋이 지워지면 다른 모델로 보내지 않고, 보내지 않은 까닭을 화면이 말한다
// 실제 모델에는 아무것도 가지 않는다: 앱이 내보내는 요청을 브라우저에서 가로채 대신 답한다.
// 사용: node page-easy-places.cjs <base>   (seed2 자료 12개)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep, SUB_MODEL_OPS } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

// 앱의 모델 프리셋 하나(시험용 주소를 가리킨다). 레거시 주 모델은 'gpt-4o-mini', 레거시 보조 모델은 'test-model', 이 프리셋은 'preset-model'로 보낸다.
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
const SUB = '앱의 보조 모델 (레거시 설정) · Custom API';
const MAIN = '앱의 주 모델 (레거시 설정) · OpenAI GPT-4o Mini';
const AS_BEFORE = '전과 같이 (열려 있는 채팅의 주 모델)';
const choicesWith = first => `=${first} | p-helper=도우미 프리셋 | @legacy=${SUB} | @legacy-main=${MAIN} | @as-before=${AS_BEFORE}`;
const NOT_CHOSEN_LINE = '쓰는 모델: 전과 같이 열려 있는 채팅의 주 모델 — AI 도우미 모델을 아직 고르지 않았습니다.';
const PLACE_GONE = '이 화면에 골라 둔 모델을 지금은 쓸 수 없습니다(모델 프리셋이 지워졌거나 앱의 모델 모드 고정과 맞지 않습니다). 바로 위에서 다시 골라 주세요.';
const DEFAULT_GONE = 'AI 도우미 기본값으로 골라 둔 모델을 지금은 쓸 수 없습니다(모델 프리셋이 지워졌거나 앱의 모델 모드 고정과 맞지 않습니다). 바로 위에서 이 화면에 쓸 모델을 고르거나, 간편 모드 설정의 AI 도우미 모델을 다시 골라 주세요.';

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const lore = (comment, content) => ({ key: comment, comment, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 });
    const at = read.db.characters.findIndex(c => c.name === 'Bot 0001');
    const chaId = read.db.characters[at].chaId;
    const patched = await api.patchDb([
        ...SUB_MODEL_OPS,
        // the app's main model, set the old way, is another one than its sub model: a request then tells which of the two it used
        { op: 'add', path: '/aiModel', value: 'gpt4om' }, { op: 'add', path: '/openAIKey', value: 'test' },
        { op: 'replace', path: `/characters/${at}/name`, value: '달빛 여관' },
        { op: 'replace', path: `/characters/${at}/desc`, value: '설명 칸: 여관 주인 미라와 손님들의 이야기.' },
        { op: 'replace', path: `/characters/${at}/firstMessage`, value: '첫 메시지: "어서 오세요."' },
        { op: 'replace', path: `/characters/${at}/globalLore`, value: [lore('미라', '로어 내용: 여관 주인. 비밀이 많다.'), lore('검은 달', '로어 내용: 수상한 조직.')] },
        { op: 'add', path: '/modelPresets', value: [HELPER_PRESET] },
    ], serverHash(read.db));
    ok('a bot with two lore entries, a model preset, and a main model that differs from the sub model are put in', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);

    const app = await appPage(base, { width: 1400, height: 950 });
    const { page, net, press } = app;
    ok('the app opens', await app.open());
    const typeInto = (selector, value) => page.$eval(selector, (item, words) => { item.value = words; item.dispatchEvent(new Event('input', { bubbles: true })); }, value);
    const valueOf = selector => page.$eval(selector, item => item.value).catch(() => null);
    const menuItem = async words => { await press('[data-easy-chat-menu]'); await until(() => page.$('[data-easy-chat-menu-list]'), 5000); await sleep(250); return page.evaluate(wanted => { const item = [...document.querySelectorAll('[data-easy-chat-menu-list] button')].find(button => button.textContent.trim() === wanted); if (item) item.click(); return Boolean(item); }, words); };
    const toChat = async () => {
        await press(`[data-easy-work-card="${chaId}"]`);
        await until(() => page.$('[data-easy-detail]'), 10000);
        await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
        return until(() => page.$('[data-easy-chat] [data-easy-chat-menu]'), 20000);
    };
    // the picker of a screen: its choices, what is chosen, the line under it
    const picker = place => page.evaluate(which => {
        const box = document.querySelector(`[data-easy-helper-place="${which}"]`);
        if (!box) return null;
        const select = box.querySelector('[data-easy-helper-place-select]');
        const line = box.querySelector('[data-easy-helper-place-line]');
        return { choices: [...select.options].map(option => `${option.value}=${option.textContent.trim()}`).join(' | '), value: select.value, off: select.disabled, line: line.textContent.trim(), red: line.className.includes('text-draculared'), label: box.querySelector('label span').textContent.trim() };
    }, place);
    const pick = async (place, value) => { await page.select(`[data-easy-helper-place="${place}"] [data-easy-helper-place-select]`, value); await sleep(250); };
    const sent = () => net.sent.map(request => request.model).join(',');
    const messagesOf = index => JSON.stringify((net.sent[index] && net.sent[index].messages) || null);
    // one request of a screen: clear what was sent, press, wait for the request and for the screen to settle
    const send = async (selector, answer) => { net.sent = []; net.modelAnswer = answer; await press(selector); await until(() => net.sent.length > 0, 20000); await sleep(1200); };
    const closePersonaWindow = async () => { if (await page.$('.persona-manager .close-button')) await press('.persona-manager .close-button'); return until(async () => !(await page.$('.persona-manager')), 6000); };
    const closeDialogs = async gone => { for (let i = 0; i < 6 && await page.$(gone); i += 1) { await page.keyboard.press('Escape'); await sleep(500); } return !(await page.$(gone)); };

    ok('a chat is open', !!(await toChat()));

    // ================= 1. 페르소나 빌더 =================
    const openPersonaBuilder = async () => {
        if (!(await page.$('[data-persona-builder-open]'))) { await menuItem('페르소나'); await until(() => page.$('[data-persona-builder-open]'), 10000); }
        await press('[data-persona-builder-open]');
        return until(() => page.$('.persona-builder-dialog [data-easy-helper-place="persona"]'), 10000);
    };
    ok('the persona builder opens from the chat\'s menu, with a picker of the model in it', !!(await openPersonaBuilder()));
    const personaAtFirst = await picker('persona');
    ok('nothing chosen anywhere: the picker says that this screen goes on as before, to the main model of the open chat; its choices are the AI helper default, the app\'s presets, the two old-way models (with the model each means), and "전과 같이"',
        personaAtFirst.label === '이 화면에 쓸 모델' && personaAtFirst.value === '' && personaAtFirst.choices === choicesWith('AI 도우미 기본값 (아직 고르지 않음 → 전과 같이 주 모델)')
        && personaAtFirst.line === NOT_CHOSEN_LINE && !personaAtFirst.red && !personaAtFirst.off, JSON.stringify(personaAtFirst));
    const INSTRUCTION = '조용한 여행자 페르소나를 써 줘';
    await typeInto('[data-persona-builder-instruction]', INSTRUCTION);
    await send('[data-persona-builder-send]', '<Thoughts>모델의 생각</Thoughts>전과 같은 초안');
    const beforeModel = sent();
    const beforeMessages = messagesOf(0);
    const beforeDraft = await valueOf('[data-persona-builder-draft]');
    ok('with nothing chosen the request goes exactly where it went before 방주 — the main model — and the answer is put in as RisuBard always did (nothing taken out of it)',
        beforeModel === 'gpt-4o-mini' && beforeDraft === '<Thoughts>모델의 생각</Thoughts>전과 같은 초안' && beforeMessages.includes(INSTRUCTION), `${beforeModel} / ${beforeDraft} / ${beforeMessages.length}`);

    // a preset chosen on the screen
    await press('[data-persona-builder-reset]');
    await sleep(600);
    await pick('persona', 'p-helper');
    const personaPreset = await picker('persona');
    await typeInto('[data-persona-builder-instruction]', INSTRUCTION);
    await send('[data-persona-builder-send]', '<Thoughts>\n모델의 생각\n</Thoughts>\n\n고른 모델의 초안');
    const presetDraft = await valueOf('[data-persona-builder-draft]');
    ok('a preset chosen on the screen: the request goes to that preset\'s model, and the model\'s thoughts are left out of the draft', personaPreset.value === 'p-helper' && personaPreset.line === '쓰는 모델: 도우미 프리셋'
        && sent() === 'preset-model' && presetDraft === '고른 모델의 초안', `${JSON.stringify(personaPreset)} / ${sent()} / ${presetDraft}`);
    ok('what goes to the model is word for word what went before: only the model that receives it changed', messagesOf(0) === beforeMessages && beforeMessages.length > 200, `${messagesOf(0).length} vs ${beforeMessages.length}`);

    // the two old-way models
    await pick('persona', '@legacy-main');
    const personaMain = await picker('persona');
    await send('[data-persona-builder-send]', '주 모델의 초안');
    const mainModel = sent();
    await pick('persona', '@legacy');
    const personaSub = await picker('persona');
    await send('[data-persona-builder-send]', '보조 모델의 초안');
    ok('the old-way main model and the old-way sub model can be chosen: the request goes to each', personaMain.line === `쓰는 모델: ${MAIN}` && mainModel === 'gpt-4o-mini' && personaSub.line === `쓰는 모델: ${SUB}` && sent() === 'test-model'
        && (await valueOf('[data-persona-builder-draft]')) === '보조 모델의 초안', `${personaMain.line} → ${mainModel} / ${personaSub.line} → ${sent()}`);

    // remembered for this screen
    ok('the builder closes', await closeDialogs('.persona-builder-dialog'));
    await openPersonaBuilder();
    const personaAgain = await picker('persona');
    ok('the choice is kept for this screen: opened again, it is still the old-way sub model', personaAgain.value === '@legacy' && personaAgain.line === `쓰는 모델: ${SUB}`, JSON.stringify(personaAgain));
    await closeDialogs('.persona-builder-dialog');
    ok('the persona window closes', await closePersonaWindow());

    // ================= 2. 로어 빌더 =================
    const openLoreBuilder = async () => {
        await menuItem('로어북 · Grimoire');
        await until(() => page.$('[data-easy-sheet] [data-lorebook-workspace-open]'), 10000);
        await press('[data-easy-sheet] [data-lorebook-workspace-open]');
        await until(() => page.$('[data-lorebook-dock] [data-lorebook-row]'), 10000);
        await sleep(500);
        await page.evaluate(() => { const row = document.querySelector('[data-lorebook-dock] [data-lorebook-row]'); (row.querySelector('button') || row).click(); });
        await until(() => page.$('[data-lore-builder-open]'), 10000);
        await press('[data-lore-builder-open]');
        return until(() => page.$('[data-easy-helper-place="lore"]'), 10000);
    };
    const closeLoreBuilder = async () => {
        await closeDialogs('[data-easy-helper-place="lore"]');
        if (await page.$('[data-lorebook-dock-close]')) { await press('[data-lorebook-dock-close]'); await until(async () => !(await page.$('[data-lorebook-dock]')), 8000); }
        return closeDialogs('[data-easy-sheet]');
    };
    ok('the lore builder opens from an entry of the lorebook editor, with a picker of its own', !!(await openLoreBuilder()));
    const loreAtFirst = await picker('lore');
    ok('each screen has its own choice: the lore builder has none yet, whatever was chosen in the persona builder', loreAtFirst.value === '' && loreAtFirst.line === NOT_CHOSEN_LINE, JSON.stringify(loreAtFirst));
    const LORE_INSTRUCTION = '이 항목을 더 자세히 써 줘';
    await typeInto('[data-lore-builder-instruction]', LORE_INSTRUCTION);
    await send('[data-lore-builder-send]', '<Thoughts>생각</Thoughts>전과 같은 로어');
    const loreBeforeModel = sent();
    const loreBeforeMessages = messagesOf(0);
    const loreBeforeDraft = await valueOf('[data-lore-builder-draft]');
    ok('the lore builder with nothing chosen: as before, to the main model, the answer untouched', loreBeforeModel === 'gpt-4o-mini' && loreBeforeDraft === '<Thoughts>생각</Thoughts>전과 같은 로어' && loreBeforeMessages.includes(LORE_INSTRUCTION), `${loreBeforeModel} / ${loreBeforeDraft}`);
    ok('the lore builder closes', await closeLoreBuilder());

    // ================= 3. the AI helper default =================
    await press('[data-easy-chat] header [data-easy-go-home]');
    await until(() => page.$('button[aria-label="간편 모드 설정"]'), 10000);
    await press('button[aria-label="간편 모드 설정"]');
    const DEFAULT = '[data-easy-helper-model="default"]';
    await until(() => page.$(DEFAULT), 10000);
    const settingsWords = await page.$eval('[data-easy-helper-section] p', item => item.textContent.replace(/\s+/g, ' ').trim());
    await page.select(`${DEFAULT} [data-easy-helper-select]`, 'p-helper');
    await sleep(300);
    ok('the easy-mode settings say that these four screens follow the AI helper default too (and what they do when nothing is chosen); a preset is chosen as the default',
        settingsWords.includes('RisuBard의 페르소나 빌더 · 로어 빌더 · 첫 메시지 스튜디오의 번역 · 로어 분석도 이 기본값을 따르고, 그 화면마다 따로 고를 수 있어요') && settingsWords.includes('아무것도 고르지 않으면 전과 같이 채팅의 주 모델로 보내요')
        && (await page.$eval(`${DEFAULT} [data-easy-helper-line]`, item => item.textContent.trim())) === '쓰는 모델: 도우미 프리셋 (기본값)', settingsWords.slice(0, 200));
    await closeDialogs('[data-easy-sheet]');
    await toChat();

    await openLoreBuilder();
    const loreFollows = await picker('lore');
    await typeInto('[data-lore-builder-instruction]', LORE_INSTRUCTION);
    await send('[data-lore-builder-send]', '<Thoughts>생각</Thoughts>기본값 모델의 로어');
    ok('a screen with no choice of its own follows the AI helper default: the picker says which model that is, the request goes to it, and the thoughts are left out', loreFollows.value === ''
        && loreFollows.choices === choicesWith('AI 도우미 기본값: 도우미 프리셋') && loreFollows.line === '쓰는 모델: 도우미 프리셋 (AI 도우미 기본값)' && sent() === 'preset-model'
        && (await valueOf('[data-lore-builder-draft]')) === '기본값 모델의 로어', `${JSON.stringify(loreFollows)} / ${sent()} / ${await valueOf('[data-lore-builder-draft]')}`);
    ok('here too the text that goes to the model is the same as before', messagesOf(0) === loreBeforeMessages && loreBeforeMessages.length > 200, `${messagesOf(0).length} vs ${loreBeforeMessages.length}`);
    await press('[data-lore-builder-reset]');
    await sleep(500);
    await pick('lore', '@as-before');
    const loreAsBefore = await picker('lore');
    await typeInto('[data-lore-builder-instruction]', LORE_INSTRUCTION);
    await send('[data-lore-builder-send]', '<Thoughts>생각</Thoughts>다시 전과 같은 로어');
    ok('"전과 같이" on a screen: that screen goes on as before even though a default is set — the main model, the answer untouched', loreAsBefore.value === '@as-before' && loreAsBefore.line === '쓰는 모델: 전과 같이 열려 있는 채팅의 주 모델'
        && sent() === 'gpt-4o-mini' && (await valueOf('[data-lore-builder-draft]')) === '<Thoughts>생각</Thoughts>다시 전과 같은 로어' && messagesOf(0) === loreBeforeMessages, `${JSON.stringify(loreAsBefore)} / ${sent()} / ${await valueOf('[data-lore-builder-draft]')}`);
    await closeLoreBuilder();
    await openPersonaBuilder();
    const personaKeeps = await picker('persona');
    ok('a screen\'s own choice wins over the default: the persona builder still uses the old-way sub model', personaKeeps.value === '@legacy' && personaKeeps.line === `쓰는 모델: ${SUB}` && personaKeeps.choices === choicesWith('AI 도우미 기본값: 도우미 프리셋'), JSON.stringify(personaKeeps));
    await closeDialogs('.persona-builder-dialog');
    await closePersonaWindow();

    // ================= 4. 첫 메시지 스튜디오의 번역 =================
    await menuItem('작품 설정');
    await until(() => page.$('[data-easy-sheet] [data-easy-editor]'), 10000);
    await sleep(400);
    const studioOpened = await page.evaluate(() => { const button = [...document.querySelectorAll('[data-easy-sheet] button')].find(item => /Studio|스튜디오/.test(item.textContent)); if (button) button.click(); return Boolean(button); });
    await until(() => page.$('[data-studio-ai-translation-toggle]'), 10000);
    await press('[data-studio-ai-translation-toggle]');
    await until(() => page.$('[data-studio-ai-translation-panel] [data-easy-helper-place="firstMessage"]'), 8000);
    const studioAtFirst = await picker('firstMessage');
    // g38: in a narrow window the "UI 자동번역" button and the language box do not lie over each other, and the button's words stay on one line
    const viewBefore = page.viewport();
    const narrow = [];
    for (const width of [1600, 1400, 1300, 1160, 1000, 800, 420]) {
        await page.setViewport({ ...viewBefore, width });
        await sleep(250);
        narrow.push(await page.evaluate(wide => {
            const box = selector => { const item = document.querySelector(selector); if (!item) return null; const at = item.getBoundingClientRect(); return { left: at.left, right: at.right, top: at.top, bottom: at.bottom, width: at.width, height: at.height, item }; };
            const [bar, toggle, language, panel, go] = ['[data-studio-screen-toolbar]', '[data-studio-ai-translation-toggle]', '[data-studio-edit-language]', '[data-studio-ai-translation-panel]', '[data-studio-ai-translate]'].map(box);
            const lines = item => { const range = document.createRange(); range.selectNodeContents(item); return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size; };
            const inside = (part, whole) => part.left >= whole.left - 1 && part.right <= whole.right + 1;
            return { wide, apart: toggle.right <= language.left || language.right <= toggle.left, inside: inside(toggle, bar) && inside(language, bar) && inside(go, panel), oneLine: lines(toggle.item) === 1 && lines(go.item) === 1, language: Math.round(language.width) };
        }, width));
    }
    ok('the first message studio in narrow windows: the translation button and the language box are apart, and the button\'s words are on one line', narrow.every(item => item.apart && item.inside && item.oneLine && item.language >= 60)
        && (await page.$eval('[data-studio-edit-language]', item => item.getAttribute('aria-label') === '편집 언어' && !item.closest('label').textContent.includes('편집 언어'))), JSON.stringify(narrow));
    if (process.env.BANGJU_SHOT) { await page.setViewport({ ...viewBefore, width: 1160 }); await sleep(250); await page.screenshot({ path: process.env.BANGJU_SHOT }); }
    await page.setViewport(viewBefore);
    await sleep(250);
    // the phrases of the new project are in English: translate them into Japanese
    await page.select('[data-studio-ai-translation-panel] label select:not([data-studio-ai-target-language])', 'en');
    await page.select('[data-studio-ai-translation-panel] [data-studio-ai-target-language]', 'ja');
    await sleep(300);
    await send('[data-studio-ai-translate]', '번역이 아닌 답');
    const studioDefaultModel = sent();
    const studioMessages = messagesOf(0);
    await pick('firstMessage', '@as-before');
    await send('[data-studio-ai-translate]', '번역이 아닌 답');
    const studioBeforeModel = sent();
    const studioBeforeMessages = messagesOf(0);
    await pick('firstMessage', '@legacy');
    const studioSub = await picker('firstMessage');
    await send('[data-studio-ai-translate]', '번역이 아닌 답');
    ok('the first message studio\'s translation has the picker as well: it follows the default, goes on as before with "전과 같이", and goes to the model chosen there — the same text each time', studioOpened
        && studioAtFirst.value === '' && studioAtFirst.line === '쓰는 모델: 도우미 프리셋 (AI 도우미 기본값)' && studioDefaultModel === 'preset-model' && studioBeforeModel === 'gpt-4o-mini'
        && studioSub.line === `쓰는 모델: ${SUB}` && sent() === 'test-model' && studioMessages === studioBeforeMessages && messagesOf(0) === studioBeforeMessages && studioBeforeMessages.length > 100,
        `${studioOpened} / ${JSON.stringify(studioAtFirst)} / ${studioDefaultModel} ${studioBeforeModel} ${sent()} / ${studioMessages.length} ${studioBeforeMessages.length}`);
    await page.evaluate(() => { const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === '취소'); if (button) button.click(); });
    await sleep(800);
    for (let i = 0; i < 4 && await page.$('[data-studio-ai-translation-toggle]'); i += 1) { await page.keyboard.press('Escape'); await sleep(500); }
    const studioClosed = !(await page.$('[data-studio-ai-translation-toggle]'));

    // ================= 5. 로어 분석 =================
    if (!(await page.$('[data-easy-sheet] [data-easy-editor]'))) { await menuItem('작품 설정'); await until(() => page.$('[data-easy-sheet] [data-easy-editor]'), 10000); }
    await page.evaluate(() => [...document.querySelectorAll('[data-easy-sheet] [role="tab"]')].find(button => button.textContent.trim() === '로어북 · Grimoire').click());
    await until(() => page.$('[data-easy-sheet] [data-bard-lore-view="bard"]'), 10000);
    await press('[data-easy-sheet] [data-bard-lore-view="bard"]');
    await until(() => page.$('[data-bard-lore-analysis-open]'), 10000);
    await press('[data-bard-lore-analysis-open]');
    await until(() => page.$('[data-easy-helper-place="loreAnalysis"]'), 15000);
    await until(() => page.$('[data-bard-lore-analyze]'), 15000);
    const analysisAtFirst = await picker('loreAnalysis');
    await pick('loreAnalysis', '@legacy');
    const analysisSub = await picker('loreAnalysis');
    net.sent = [];
    net.modelAnswer = '분석이 아닌 답';
    await press('[data-bard-lore-analyze]');
    await until(() => net.sent.length > 0, 30000);
    await sleep(1500);
    const analysisModels = [...new Set(net.sent.map(request => request.model))].join(',');
    ok('the lore analysis has the picker too (it follows the default until something is chosen there), and its requests go to the model chosen there', studioClosed && analysisAtFirst.value === ''
        && analysisAtFirst.line === '쓰는 모델: 도우미 프리셋 (AI 도우미 기본값)' && analysisSub.line === `쓰는 모델: ${SUB}` && net.sent.length >= 1 && analysisModels === 'test-model',
        `${studioClosed} / ${JSON.stringify(analysisAtFirst)} / ${analysisSub.line} / ${net.sent.length} requests to ${analysisModels}`);
    if (await page.$('[data-bard-lore-analysis-cancel]')) { await press('[data-bard-lore-analysis-cancel]'); await sleep(800); }
    ok('nothing went wrong in the page so far', app.errors.length === 0, app.errors.join(' | '));

    // ================= 6. a chosen preset that is deleted =================
    // The persona builder gets the preset as its own choice, the lore builder keeps "전과 같이", the others follow the default (the same preset).
    await app.shut();
    await sleep(9000);
    const outside = await client(base).login();
    const now = await outside.readDb();
    ok('(the preset is still there, and nothing of it was changed by choosing)', JSON.stringify(now.db.modelPresets) === JSON.stringify([HELPER_PRESET]));
    ok('the app opens again', await app.open());
    await toChat();
    await openPersonaBuilder();
    const personaKept = await picker('persona');
    await pick('persona', 'p-helper');
    await closeDialogs('.persona-builder-dialog');
    await closePersonaWindow();
    ok('the choices are kept on this device: after the app is opened anew the persona builder still has its own', personaKept.value === '@legacy', JSON.stringify(personaKept));
    await app.shut();
    await sleep(9000);
    const outsideAgain = await client(base).login();
    const removed = await outsideAgain.patchDb([{ op: 'replace', path: '/modelPresets', value: [] }], serverHash((await outsideAgain.readDb()).db));
    ok('the preset is deleted from the app', removed.status === 200, `status ${removed.status} ${removed.text || ''}`);
    ok('the app opens again', await app.open());
    await toChat();
    await openPersonaBuilder();
    const personaGone = await picker('persona');
    await typeInto('[data-persona-builder-instruction]', INSTRUCTION);
    net.sent = [];
    await press('[data-persona-builder-send]');
    const personaError = await until(() => page.$eval('.persona-builder-dialog .error-message', item => item.textContent.trim()).catch(() => ''), 10000);
    await sleep(800);
    ok('the persona builder\'s chosen preset is gone: the picker shows that the kept choice cannot be used and says so in red; pressing send sends NOTHING (no other model is used in its place) and the screen shows why',
        personaGone.value === '__gone__' && personaGone.choices.startsWith('__gone__=(지금은 쓸 수 없는 모델) | =AI 도우미 기본값 (지금은 쓸 수 없음) | @legacy=') && personaGone.line === PLACE_GONE && personaGone.red
        && personaError === PLACE_GONE && net.sent.length === 0, `${JSON.stringify(personaGone)} / ${personaError} / sent ${net.sent.length}`);
    await pick('persona', '@legacy');
    await send('[data-persona-builder-send]', '다시 고른 모델의 초안');
    ok('choosing again on the spot puts it right', sent() === 'test-model' && (await valueOf('[data-persona-builder-draft]')) === '다시 고른 모델의 초안' && !(await page.$('.persona-builder-dialog .error-message')), `${sent()} / ${await valueOf('[data-persona-builder-draft]')}`);
    await closeDialogs('.persona-builder-dialog');
    await closePersonaWindow();
    await openLoreBuilder();
    const loreStill = await picker('lore');
    await typeInto('[data-lore-builder-instruction]', LORE_INSTRUCTION);
    await send('[data-lore-builder-send]', '여전히 전과 같은 로어');
    ok('a screen set to "전과 같이" is not touched by the default being gone: it goes on as before', loreStill.value === '@as-before' && loreStill.line === '쓰는 모델: 전과 같이 열려 있는 채팅의 주 모델' && !loreStill.red && sent() === 'gpt-4o-mini', `${JSON.stringify(loreStill)} / ${sent()}`);
    await pick('lore', '');
    const loreDefaultGone = await picker('lore');
    await press('[data-lore-builder-reset]');
    await sleep(400);
    await typeInto('[data-lore-builder-instruction]', LORE_INSTRUCTION);
    net.sent = [];
    await press('[data-lore-builder-send]');
    await sleep(2500);
    const loreError = await page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map(item => item.textContent.trim()).filter(words => words.startsWith('AI 도우미 기본값으로')).length);
    ok('a screen that follows the default, when the default\'s preset is gone: nothing is sent either, and it says that it is the default that has to be chosen again',
        loreDefaultGone.value === '' && loreDefaultGone.line === DEFAULT_GONE && loreDefaultGone.red && net.sent.length === 0 && loreError >= 1, `${JSON.stringify(loreDefaultGone)} / sent ${net.sent.length} / shown ${loreError}`);
    await pick('lore', '@as-before');
    await closeLoreBuilder();

    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.log('FAIL  the test itself broke — ' + (error && error.stack || error)); process.exit(1); });
