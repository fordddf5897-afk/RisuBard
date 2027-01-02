'use strict';
// 실제 앱을 여는 화면 시험이 같이 쓰는 것: 브라우저를 열고, 간편 모드로 앱에 들어가고, 누르고, 묻는 창에 답하고,
// 보조 모델로 가는 요청을 시험 브라우저 안에서 가로챈다(실제 모델에는 아무것도 가지 않는다).
const puppeteer = require('puppeteer-core');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, ms = 20000) { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await sleep(200); } }

// 앱의 보조 모델을 가짜 주소로 돌리는 설정(저장 파일에 넣는다). 그 주소로 가는 요청은 아래에서 가로챈다.
const SUB_MODEL_OPS = [
    { op: 'add', path: '/aiModel', value: 'reverse_proxy' }, { op: 'add', path: '/subModel', value: 'reverse_proxy' },
    { op: 'add', path: '/forceReplaceUrl', value: 'https://model.invalid/v1/chat/completions' }, { op: 'add', path: '/proxyKey', value: 'test' },
    { op: 'add', path: '/proxyRequestModel', value: 'custom' }, { op: 'add', path: '/customProxyRequestModel', value: 'test-model' }, { op: 'add', path: '/useStreaming', value: false },
];

/**
 * onRequest(request, url): 시험이 따로 답하고 싶은 요청. 답했으면 true를 돌려준다.
 */
async function appPage(base, { width = 1280, height = 900, onRequest = null, chromeArgs = [], tabOf = null } = {}) {
    // chromeArgs: extra switches for the browser (a test that must open the app under another address passes a host rule here)
    // tabOf: another page's browser, to open a second tab beside it
    const browser = tabOf || await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', ...chromeArgs] });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error).slice(0, 200)));
    page.on('dialog', dialog => dialog.accept().catch(() => {}));
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    // net.sent: what the app would send to the model (kept, never sent on). net.modelAnswer: what the fake model answers.
    const net = { modelFails: false, modelAnswer: '', sent: [] };
    await page.setRequestInterception(true);
    page.on('request', request => {
        const url = request.url();
        try { if (onRequest && onRequest(request, url)) return; } catch { /* the request goes on as usual */ }
        // the app hands a model request to the server here: what it would send is kept, and it is refused so that the app goes on to the direct path below
        if (request.method() === 'POST' && /\/api\/model-jobs$/.test(url)) {
            try { net.sent.push(JSON.parse(JSON.parse(request.postData()).body)); } catch (error) { net.sent.push({ unreadable: String(error) }); }
            request.respond({ status: 404, contentType: 'application/json', body: '{}' }).catch(() => {});
            return;
        }
        if (/\/proxy2$/.test(url)) {
            if (request.method() === 'POST' && net.sent.length === 0) { try { net.sent.push(JSON.parse(request.postData())); } catch (error) { net.sent.push({ unreadable: String(error) }); } }
            if (net.modelFails) request.respond({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: '모델 서버가 고장났습니다' } }) }).catch(() => {});
            else request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: net.modelAnswer }, finish_reason: 'stop' }] }) }).catch(() => {});
            return;
        }
        request.continue().catch(() => {});
    });
    // into the app in easy mode (the password is typed when it is asked for)
    async function open(password = 'test1234') {
        await page.goto(`${base}/?easy`, { waitUntil: 'domcontentloaded' });
        const end = Date.now() + 90000;
        while (Date.now() < end) {
            if (await page.$('[data-easy-home]')) return true;
            if (await page.$('#alert-input')) { await page.type('#alert-input', password); await page.keyboard.press('Enter'); await sleep(600); }
            await sleep(300);
        }
        return false;
    }
    // the app is shut (so that the data can be changed from outside, like another program would)
    async function shut() { await page.goto('about:blank'); await sleep(1500); }
    const press = selector => page.$eval(selector, item => item.click());
    const text = selector => page.$eval(selector, item => item.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
    const DIALOG = '[role="alertdialog"], [role="dialog"]';
    const asked = () => until(() => page.evaluate(selector => { const box = document.querySelector(selector); return box ? box.innerText.trim() : ''; }, DIALOG), 8000);
    const answer = pattern => page.evaluate((selector, source) => [...document.querySelectorAll(selector)].flatMap(box => [...box.querySelectorAll('button')]).find(button => new RegExp(source, 'i').test(button.textContent.trim()))?.click(), DIALOG, pattern.source);
    const answerYes = () => answer(/^(yes|예|네)$/);
    const answerNo = () => answer(/^(no|아니오|아니요)$/);
    // a line of a "choose one" window, by its exact words
    const choose = words => page.evaluate((selector, wanted) => { const button = [...document.querySelectorAll(selector)].flatMap(box => [...box.querySelectorAll('button')]).find(item => item.textContent.trim() === wanted); if (button) button.click(); return Boolean(button); }, DIALOG, words);
    const noQuestion = () => until(async () => !(await page.$(DIALOG)), 6000);
    // the side panel with modules and plugins
    // (the panel may be there and still be putting its rows in: then it has no handle to press, and its name comes a moment later)
    const openPanel = async () => {
        if (await page.$('[data-easy-addons]')) return;
        const now = await until(async () => ((await page.$('[data-easy-addons]')) ? 'open' : (await page.$('[data-easy-addons-handle]')) ? 'shut' : ''), 10000);
        if (now !== 'open') { await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons]'), 6000); }
        await sleep(400);
    };
    // a work's page, by the bot's id
    const openWork = async chaId => { await press(`[data-easy-work-card="${chaId}"]`); return until(() => page.$('[data-easy-work-ai-open]'), 10000); };
    return { browser, page, errors, net, open, shut, press, text, asked, answer, answerYes, answerNo, choose, noQuestion, openPanel, openWork };
}

module.exports = { appPage, until, sleep, SUB_MODEL_OPS };
