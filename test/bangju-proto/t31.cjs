'use strict';
// 작은 그림을 기다리지 않고 받기(cover-routes.cjs의 POST /api/bangju/cover/ask)와, 그림을 줄이는 별도 프로그램(cover-maker.cjs).
//  - 물으면 바로 답한다: ready(만들어져 있음) / making(줄을 세움) / failed(줄일 수 없음). 그림 요청이 서버에서 기다리지 않는다.
//  - 화면을 나가면(빈 목록으로 물음), 스크롤해서 지나가면(다른 목록으로 물음), 탭을 닫으면(한동안 묻지 않음) 그 그림은 만들지 않는다.
//  - 두 화면이 같은 그림을 원하면 하나가 떠나도 만든다.
//  - 그림은 서버 밖(별도 프로그램)에서 줄이고, 결과는 서버가 직접 줄일 때와 같다. 그동안 서버는 바로 답한다.
//  - 별도 프로그램을 쓸 수 없는 곳(꺼 둠, 띄우지 못함, 준비되지 않음, 답이 없음)에서는 서버가 직접 줄인다.
//  - 잘 돌던 별도 프로그램을 멈추게 한 그림은 서버가 다시 해 보지 않는다(그 그림만 원본으로 보인다). 프로그램은 다시 뜬다.
//   node t31.cjs <base> <data root>      서버는 BANGJU_COVER_PAUSE_MS=150 BANGJU_COVER_TICKET_MS=1500 으로 띄운다
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { client, hex } = require('./h.cjs');
const VIPS_PATH = path.join(__dirname, '../../node_modules/wasm-vips');
const Vips = require(VIPS_PATH);
const { PREVIEW_SIDE, COVER_SIDE, ASK_LIMIT } = require('../../server/node/bangju/cover-routes.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (probe, ms = 15000) => { const end = Date.now() + ms; for (;;) { const value = await probe(); if (value || Date.now() > end) return value; await sleep(100); } };
const covers = path.join(root, 'bangju', 'covers');
const cached = () => (fs.existsSync(covers) ? fs.readdirSync(covers).filter(name => name.endsWith('.webp')) : []);
const small = (name, side = PREVIEW_SIDE) => `/api/bangju/cover/${hex(name)}?side=${side}`;

(async () => {
    const vips = await Vips();
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const expected = (buffer, side = PREVIEW_SIDE) => { const image = vips.Image.thumbnailBuffer(buffer, side, { height: side, size: 'down' }); try { return Buffer.from(image.writeToBuffer('.webp', { Q: 78 })); } finally { image.delete(); } };

    const api = await client(base).login();
    await api.readDb(); // (as the app does: a page takes the list before it saves anything, and one that has not may not save)
    const ask = async (names, ticket, { side = PREVIEW_SIDE, cookie = api.sessionCookie(), raw = null } = {}) => {
        const started = Date.now();
        const response = await fetch(`${base}/api/bangju/cover/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(raw || { side, ticket, keys: names.map(name => hex(name)) }) });
        const json = await response.json().catch(() => null);
        return { status: response.status, json, ms: Date.now() - started, state: name => json?.states?.[hex(name)] };
    };
    const first = picture(900, 1200);
    await api.writeKey('assets/ask-first.png', first);
    const many = Array.from({ length: 20 }, (_, index) => `assets/ask-many-${index}.png`);
    for (const name of many) await api.writeKey(name, picture(300, 300));
    await api.writeKey('assets/ask-broken.png', Buffer.from('89504e470d0a1a0a' + '00'.repeat(64), 'hex'));
    await api.writeKey('assets/ask-sound.mp3', Buffer.from('ID3 not a picture'));
    for (let index = 0; index < 4; index += 1) await api.writeKey(`assets/ask-big-${index}.png`, picture(2400, 2400));
    const homePicture = picture(1000, 800);
    await api.writeKey('assets/ask-home.png', homePicture);

    // 1. asked: answered at once, made behind, then ready and served without waiting
    const asked = await ask(['assets/ask-first.png'], 'ticket-one-1');
    const ready = await until(async () => { const now = await ask(['assets/ask-first.png'], 'ticket-one-1'); return now.state('assets/ask-first.png') === 'ready' ? now : null; });
    const got = await api.image(small('assets/ask-first.png'));
    ok('asking for a picture that is not made yet is answered at once with "making"', asked.status === 200 && asked.state('assets/ask-first.png') === 'making' && asked.json.waiting === 1 && asked.ms < 140, `${asked.status} ${JSON.stringify(asked.json)} in ${asked.ms}ms`);
    ok('it is made behind by the separate maker, and then the answer is "ready" with nothing left waiting', !!ready && ready.json.waiting === 0 && ready.json.where === 'maker' && ready.json.perPictureMs > 0, JSON.stringify(ready?.json));
    ok('the ready picture is served at once from the kept file, and it is the same as the server shrinking it itself', got.status === 200 && got.made === '' && got.buffer.equals(expected(first)), `status ${got.status}, made "${got.made}", ${got.bytes} bytes`);

    // 2. what cannot be made
    const odd = await ask(['assets/ask-sound.mp3', 'assets/no-such.png', 'assets/ask-broken.png'], 'ticket-odd-1');
    const broken = await until(async () => { const now = await ask(['assets/ask-broken.png'], 'ticket-odd-1'); return now.state('assets/ask-broken.png') === 'failed' ? now : null; });
    const brokenGet = await api.image(small('assets/ask-broken.png'));
    ok('a file that is not a picture and a name the app does not have are "failed" at once; a broken picture is "failed" after one try, remembered, and refused without another try',
        odd.state('assets/ask-sound.mp3') === 'failed' && odd.state('assets/no-such.png') === 'failed' && odd.state('assets/ask-broken.png') === 'making' && !!broken && brokenGet.status === 404, `${JSON.stringify(odd.json?.states)} / ${broken?.state('assets/ask-broken.png')} / ${brokenGet.status}`);

    // 3. leaving the screen: asked, then asked for nothing
    let before = cached().length;
    const queued = await ask(many.slice(0, 8), 'ticket-leave-1');
    const left = await ask([], 'ticket-leave-1');
    await sleep(8 * 150 + 700);
    ok('after the screen leaves (asks for nothing), the pictures it had asked for are not made', queued.json.waiting === 8 && left.status === 200 && left.json.waiting === 0 && cached().length === before, `kept files ${before} -> ${cached().length}`);

    // 4. scrolling on: asked for one set, then for another with the same ticket
    before = cached().length;
    await ask(many.slice(0, 4), 'ticket-scroll-1');
    await ask(many.slice(4, 8), 'ticket-scroll-1');
    const scrolled = await until(async () => { const now = await ask(many.slice(4, 8), 'ticket-scroll-1'); return many.slice(4, 8).every(name => now.state(name) === 'ready') ? now : null; });
    await sleep(600);
    ok('after the screen scrolls on, the new pictures are made and the ones it passed are not', !!scrolled && cached().length === before + 4, `kept files ${before} -> ${cached().length}`);

    // 5. two screens want the same picture; one leaves
    before = cached().length;
    await ask([many[8]], 'ticket-two-aaa');
    await ask([many[8]], 'ticket-two-bbb');
    await ask([], 'ticket-two-aaa');
    const shared = await until(async () => (await ask([many[8]], 'ticket-two-bbb')).state(many[8]) === 'ready');
    ok('a picture two screens asked for is made when one of them leaves', shared === true && cached().length === before + 1);

    // 6. the tab is closed: it stops asking, and after a while its pictures are no longer made
    const closing = Array.from({ length: 30 }, (_, index) => `assets/ask-closing-${index}.png`);
    for (const name of closing) await api.writeKey(name, picture(200, 200));
    before = cached().length;
    await ask(closing, 'ticket-closed-1');
    await sleep(3600);                       // the ticket lives 1.5 seconds; thirty pictures would take more than five
    const madeMeanwhile = cached().length - before;
    await sleep(1200);
    ok('a screen that stops asking (the tab was closed) is forgotten after a while, and the rest of its pictures are not made', madeMeanwhile >= 1 && madeMeanwhile < 30 && cached().length - before === madeMeanwhile, `${madeMeanwhile} of 30 were made before it was forgotten`);

    // 7. what is refused
    const refused = [
        await ask([], 'ticket-bad-11', { raw: { side: 100, ticket: 'ticket-bad-11', keys: [] } }),
        await ask([], 'x', { raw: { side: PREVIEW_SIDE, ticket: 'short', keys: [] } }),
        await ask([], 'x', { raw: { side: PREVIEW_SIDE, ticket: 'ticket-bad-11', keys: 'all' } }),
        await ask([], 'x', { raw: { side: PREVIEW_SIDE, ticket: 'ticket-bad-11', keys: ['zz'] } }),
        await ask([], 'x', { raw: { side: PREVIEW_SIDE, ticket: 'ticket-bad-11', keys: Array.from({ length: ASK_LIMIT + 1 }, () => hex('assets/a.png')) } }),
    ];
    const stranger = await ask([many[0]], 'ticket-stranger', { cookie: '' });
    ok('a question with an unknown size, a bad ticket, no list, a bad name or too many names is refused, and so is one without the sign-in cookie', refused.every(answer => answer.status === 400 && answer.json?.error === 'BANGJU_COVER_ASK') && stranger.status === 401, `${refused.map(answer => answer.status).join()} / ${stranger.status}`);

    // 8. while big pictures are made, questions and other requests are answered at once
    await ask(Array.from({ length: 4 }, (_, index) => `assets/ask-big-${index}.png`), 'ticket-big-11');
    let slowestAsk = 0, slowestOther = 0, rounds = 0, bigReady = false;
    const until8 = Date.now() + 20000;
    while (Date.now() < until8 && !bigReady) {
        const now = await ask(Array.from({ length: 4 }, (_, index) => `assets/ask-big-${index}.png`), 'ticket-big-11');
        slowestAsk = Math.max(slowestAsk, now.ms);
        const start = Date.now(); await api.get('/api/bangju/archive'); slowestOther = Math.max(slowestOther, Date.now() - start);
        bigReady = Array.from({ length: 4 }, (_, index) => now.state(`assets/ask-big-${index}.png`)).every(state => state === 'ready');
        rounds += 1;
        await sleep(40);
    }
    ok('while big pictures are made, every question and every other request is answered at once', bigReady && rounds > 5 && slowestAsk < 400 && slowestOther < 400, `${rounds} rounds; slowest question ${slowestAsk}ms, slowest other request ${slowestOther}ms`);

    // 9. the old way still works for a screen that asks for a few pictures and waits (the home's covers)
    const home = await api.image(`/api/bangju/cover/${hex('assets/ask-home.png')}`);
    ok('a picture asked for directly is still made while the request waits (the home\'s covers), by the maker', home.status === 200 && home.made === 'maker' && home.buffer.equals(expected(homePicture, COVER_SIDE)), `status ${home.status}, made "${home.made}"`);
    before = cached().length;
    for (let index = 0; index < 6; index += 1) await api.writeKey(`assets/ask-cut-${index}.png`, picture(300, 300));
    const controllers = [];
    const cut = Array.from({ length: 6 }, (_, index) => { const controller = new AbortController(); controllers.push(controller); return fetch(`${base}${small(`assets/ask-cut-${index}.png`)}`, { headers: { cookie: api.sessionCookie() }, signal: controller.signal }).then(r => r.status, () => 'cut'); });
    await sleep(60);
    for (const controller of controllers) controller.abort();
    const outcomes = await Promise.all(cut);
    await sleep(6 * 150 + 700);
    ok('direct requests that were cut off are not made', outcomes.every(value => value === 'cut') && cached().length === before, `${outcomes.join(',')}; kept files ${before} -> ${cached().length}`);

    // 10. where the pictures are made, for the size page
    const status = await api.get('/api/bangju/cover-status');
    const statusStranger = await fetch(`${base}/api/bangju/cover-status`);
    ok('the status says the separate maker is ready, how long a picture takes and how many are kept; it needs the sign-in', status.status === 200 && status.json.maker === 'ready' && status.json.where === 'maker' && status.json.perPictureMs > 0
        && status.json.kept === cached().length && statusStranger.status !== 200, `${JSON.stringify(status.json)} / ${statusStranger.status}`);

    // 11. where the maker cannot be used, the server shrinks the picture itself (the old way): tried here without a server
    const routesFile = require.resolve('../../server/node/bangju/cover-routes.cjs');
    const fakes = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-fake-maker-'));
    const fake = (name, body) => { const file = path.join(fakes, name); fs.writeFileSync(file, `'use strict';\nprocess.on('disconnect', () => process.exit(0));\n${body}\n`); return file; };
    const never = fake('never-ready.cjs', 'setInterval(() => {}, 1000);');
    const mute = fake('mute.cjs', 'process.on("message", () => {});\nprocess.send({ ready: true });');
    const says = fake('says-no.cjs', 'process.send({ ready: false, error: "no picture tool here" });\nsetInterval(() => {}, 1000);');
    const crashes = fake('crashes.cjs', `const Vips = require(${JSON.stringify(VIPS_PATH)});\nlet library = null;\nprocess.on('message', ({ id, source, side, quality }) => {\n  if (source.length === Number(process.env.FAKE_CRASH_LENGTH)) process.exit(7);\n  try { const image = library.Image.thumbnailBuffer(source, side, { height: side, size: 'down' }); const made = image.writeToBuffer('.webp', { Q: quality }); image.delete(); process.send({ id, small: Buffer.from(made) }); }\n  catch (error) { process.send({ id, error: String(error) }); }\n});\n(async () => { library = await Vips(); process.send({ ready: true }); })();`);
    const second = picture(640, 480);
    const third = picture(480, 640);
    const sources = { 'assets/one.png': first, 'assets/two.png': second, 'assets/three.png': third };
    const tryHere = async (env, wanted) => {
        const saved = {};
        for (const name of ['BANGJU_COVER_MAKER', 'BANGJU_COVER_MAKER_FILE', 'BANGJU_COVER_MAKER_START_MS', 'BANGJU_COVER_MAKER_JOB_MS', 'BANGJU_COVER_PAUSE_MS', 'FAKE_CRASH_LENGTH']) { saved[name] = process.env[name]; delete process.env[name]; }
        Object.assign(process.env, env);
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-cover-here-'));
        const handlers = {};
        const warnings = [];
        delete require.cache[routesFile];
        const keep = (method) => (route, ...rest) => { handlers[`${method} ${route}`] = rest[rest.length - 1]; };
        require(routesFile).registerBangjuCoverRoutes({ get: keep('GET'), post: keep('POST') }, {
            sessionAuth: null, auth: async () => true, kv: { get: key => sources[key] || null, updatedAt: key => (sources[key] ? 12345 : null) }, vips: async () => vips, dataRoot: folder, logger: { warn: (...args) => warnings.push(args.join(' ')) },
        });
        const get = name => new Promise(resolve => {
            const out = { status: 200, headers: {}, body: null };
            const res = {
                writableEnded: false, headersSent: false, on() {},
                status(code) { out.status = code; return res; },
                set(name, value) { if (typeof name === 'string') out.headers[name] = value; else Object.assign(out.headers, name); return res; },
                send(body) { out.body = body; res.writableEnded = true; resolve(out); }, end() { res.writableEnded = true; resolve(out); },
            };
            handlers['GET /api/bangju/cover/:hexKey']({ params: { hexKey: hex(name) }, query: { side: String(PREVIEW_SIDE) }, headers: {} }, res);
        });
        const outs = [];
        const started = Date.now();
        for (const name of wanted) outs.push(await get(name));
        for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
        fs.rmSync(folder, { recursive: true, force: true });
        return { outs, warnings, ms: Date.now() - started };
    };
    const madeHere = (result, source) => result.outs[0].status === 200 && result.outs[0].headers['X-Bangju-Made'] === 'here' && Buffer.from(result.outs[0].body).equals(expected(source));
    const told = result => result.warnings.some(line => line.includes('separate picture maker cannot be used'));
    const off = await tryHere({ BANGJU_COVER_MAKER: 'off' }, ['assets/one.png']);
    ok('with the maker switched off the server shrinks the picture itself, with the same result', madeHere(off, first) && off.warnings.length === 0, `status ${off.outs[0].status}, made "${off.outs[0].headers['X-Bangju-Made']}"`);
    const cannot = await tryHere({ BANGJU_COVER_MAKER_FILE: path.join(fakes, 'no-such-maker.cjs') }, ['assets/one.png']);
    ok('where the maker cannot be started the server shrinks the picture itself and says so in its log', madeHere(cannot, first) && told(cannot), `status ${cannot.outs[0].status}, made "${cannot.outs[0].headers['X-Bangju-Made']}", warnings ${cannot.warnings.length}`);
    const slow = await tryHere({ BANGJU_COVER_MAKER_FILE: never, BANGJU_COVER_MAKER_START_MS: '500' }, ['assets/one.png']);
    ok('where the maker never gets ready the server stops waiting and shrinks the picture itself', madeHere(slow, first) && told(slow) && slow.ms < 5000, `${slow.ms}ms, made "${slow.outs[0].headers['X-Bangju-Made']}"`);
    const no = await tryHere({ BANGJU_COVER_MAKER_FILE: says }, ['assets/one.png']);
    ok('where the maker says it cannot start the server shrinks the picture itself', madeHere(no, first) && told(no), `made "${no.outs[0].headers['X-Bangju-Made']}"`);
    const silent = await tryHere({ BANGJU_COVER_MAKER_FILE: mute, BANGJU_COVER_MAKER_JOB_MS: '500' }, ['assets/one.png', 'assets/two.png']);
    ok('where the maker never answers the server stops waiting, shrinks the picture itself, and does not ask the maker again', madeHere(silent, first) && told(silent) && silent.outs[1].headers['X-Bangju-Made'] === 'here' && silent.ms < 5000, `${silent.ms}ms, "${silent.outs[0].headers['X-Bangju-Made']}" then "${silent.outs[1].headers['X-Bangju-Made']}"`);
    const crash = await tryHere({ BANGJU_COVER_MAKER_FILE: crashes, FAKE_CRASH_LENGTH: String(second.length) }, ['assets/one.png', 'assets/two.png', 'assets/three.png', 'assets/two.png']);
    ok('a picture that stops a maker that worked before is not tried by the server itself: it alone is refused (and remembered), and the maker starts again for the next',
        crash.outs[0].status === 200 && crash.outs[0].headers['X-Bangju-Made'] === 'maker' && crash.outs[1].status === 404 && crash.outs[2].status === 200 && crash.outs[2].headers['X-Bangju-Made'] === 'maker'
        && Buffer.from(crash.outs[2].body).equals(expected(third)) && crash.outs[3].status === 404 && !told(crash), crash.outs.map(out => `${out.status}/${out.headers['X-Bangju-Made'] || '-'}`).join(' '));
    fs.rmSync(fakes, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
})().catch(error => { console.log('TEST CRASHED', error); process.exit(1); });
