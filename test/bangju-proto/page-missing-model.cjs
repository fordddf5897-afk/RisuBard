'use strict';
// 고른 모델이 플러그인이 주는 모델인데 그 모델이 없을 때(g41, src/ts/easyMode/missingModel.ts)를 실제 앱에서 본다.
// 전에는 대화 내용이 담긴 요청이 api.openai.com으로 가서 "API 키가 없다"는 답이 돌아왔다. 이제 아무 데도 보내지 않고 무엇이 없는지 말한다.
// 플러그인은 시험용 가짜다(실제 모델에는 아무것도 가지 않는다).
// 사용: node page-missing-model.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

const plugin = (late, enabled = true) => ({
    name: 'pm', displayName: '가짜 PM', arguments: {}, realArg: {}, version: '3.0', customLink: [], argMeta: {}, enabled, versionOfPlugin: '1.0.0', updateURL: '',
    script: `//@name pm\n//@display-name 가짜 PM\n//@api 3.0\n//@version 1.0.0\n(async () => { await new Promise(done => setTimeout(done, ${late})); for (const name of ['main', 'sub']) await risuai.addProvider('[PM] ' + name, async () => { console.log('PMCALL ' + name); return { success: true, content: name === 'main' ? '주 모델의 답이에요.' : 'NONE' } }, { model: { name: '[PM] ' + name, shortName: '[PM] ' + name, fullName: '[PM] ' + name } }) })();\n`,
});

(async () => {
    const patch = async ops => { const api = await client(base).login(); return (await api.patchDb(ops, serverHash((await api.readDb()).db))).status; };
    const outside = []; const asked = [];
    const app = await appPage(base, { onRequest: (request, url) => {
        if (request.method() !== 'POST' || !/\/proxy2$|openai\.com|\/api\/model-jobs$/.test(url)) return false;
        outside.push(decodeURIComponent(request.headers()['risu-url'] || url));
        request.respond({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { message: "You didn't provide an API key." } }) }).catch(() => {});
        return true;
    } });
    const { page } = app;
    page.on('console', message => { const got = /^PMCALL (\w+)/.exec(message.text()); if (got) asked.push(got[1]); });
    const openChat = async () => {
        await app.open();
        await app.openWork(await page.$eval('[data-easy-work-card]', item => item.getAttribute('data-easy-work-card')));
        await sleep(600);
        await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click());
        return until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000);
    };
    const send = async words => { await page.$eval('[data-easy-chat] textarea.text-input-area', box => box.focus()); await page.keyboard.type(words); await page.keyboard.press('Enter'); };
    // (the first use of a plugin's model asks for leave: yes)
    const words = async (pattern, ms = 40000) => until(async () => {
        await app.answer(/^(허용|3일 동안 허용|allow|yes|예|네)/);
        return page.evaluate(source => [...document.querySelectorAll('[data-sonner-toast], [role="alertdialog"], [role="dialog"]')].map(item => item.innerText.replace(/\s+/g, ' ')).find(line => new RegExp(source).test(line)) || '', pattern.source);
    }, ms);
    const replies = async count => until(async () => { await app.answer(/^(허용|3일 동안 허용|allow|yes|예|네)/); return (await page.$$eval('[data-easy-chat] .chattext', list => list.filter(item => item.innerText.includes('주 모델의 답이에요.')).length)) >= count; }, 30000);

    const status = await patch([
        { op: 'add', path: '/plugins', value: [plugin(9000)] }, { op: 'add', path: '/language', value: 'ko' }, { op: 'add', path: '/maxContext', value: 200000 }, { op: 'add', path: '/openAIKey', value: '' },
        { op: 'add', path: '/aiModel', value: 'pluginmodel:::[PM] main' }, { op: 'add', path: '/subModel', value: 'pluginmodel:::[PM] 없어진 모델' }, { op: 'add', path: '/risuBardAnalysisTurnInterval', value: 1 },
    ]);

    // ---- 앱을 연 직후: 플러그인이 9초 늦게 모델을 알린다
    ok('the app opens', status === 200 && Boolean(await openChat()));
    await send('첫 말');
    await sleep(1500);
    ok('right after the start the request waits for the plugin, and nothing goes elsewhere', asked.length === 0 && outside.length === 0, `${asked} / ${outside}`);
    ok('the plugin has told its models: the answer comes from it', await replies(1) && asked[0] === 'main' && outside.length === 0, `${asked} / ${outside}`);

    // ---- 보조 모델이 플러그인에 없다: 위키가 까닭을 말한다
    await send('둘째 말');
    const toast = await words(/정본 작업 실패/);
    ok('the wiki says that the sub model is not there, and which one', /보조 모델을 찾을 수 없습니다: \[PM\] 없어진 모델/.test(toast) && !/API key/.test(toast), toast.slice(0, 260));
    ok('the chat itself went on, and nothing was sent to OpenAI', await replies(2) && outside.length === 0 && !asked.includes('sub'), `${asked} / ${outside}`);

    // ---- 플러그인이 꺼져 있다: 메인 모델이 없다
    await app.shut();
    await sleep(3000);
    await patch([{ op: 'replace', path: '/plugins', value: [plugin(0, false)] }]);
    asked.length = 0;
    await openChat();
    await send('셋째 말');
    const alert = await words(/메인 모델을 찾을 수 없습니다/, 15000);
    ok('with the plugin off, the chat says that the main model is not there, at once', /\[PM\] main/.test(alert) && /플러그인을 켜거나/.test(alert), alert.slice(0, 260));
    ok('and nothing was sent anywhere', outside.length === 0 && asked.length === 0, `${asked} / ${outside}`);

    // ---- 다른 모델은 그대로: 키가 없는 OpenAI 모델을 고르면 전처럼 OpenAI에 묻는다
    await app.shut();
    await sleep(3000);
    await patch([{ op: 'replace', path: '/aiModel', value: 'reverse_proxy' }, { op: 'add', path: '/forceReplaceUrl', value: 'https://model.invalid/v1/chat/completions' }, { op: 'add', path: '/customProxyRequestModel', value: 'x' }, { op: 'add', path: '/proxyRequestModel', value: 'custom' }]);
    await openChat();
    await send('넷째 말');
    ok('any other model goes where it always went', await until(() => outside.length > 0, 20000), outside[0]);
    ok('no page errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
