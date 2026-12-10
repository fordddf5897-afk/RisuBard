'use strict';
// 작은 그림을 줄이는 일꾼(cover-worker.cjs).
//  - 그림은 서버의 본 흐름 밖(일꾼)에서 줄인다. 결과는 예전과 같다.
//  - 화면을 나가서 끊긴 요청의 그림은 차례가 와도 만들지 않는다. 다시 청하면 만든다.
//  - 읽지 못하는 그림 하나가 일꾼을 못 쓰게 만들지 않는다.
//  - 일꾼을 쓸 수 없는 곳(꺼 둠, 띄우지 못함)에서는 서버가 직접 줄인다.
//   node t31.cjs <base> <data root>      서버는 BANGJU_COVER_PAUSE_MS=150 으로 띄운다(그림마다 줄이기 전에 쉰다: 끊을 틈을 만든다)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { client, hex } = require('./h.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const { PREVIEW_SIDE } = require('../../server/node/bangju/cover-routes.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const covers = path.join(root, 'bangju', 'covers');
const cached = () => (fs.existsSync(covers) ? fs.readdirSync(covers).filter(name => name.endsWith('.webp')) : []);
const small = name => `/api/bangju/cover/${hex(name)}?side=${PREVIEW_SIDE}`;

(async () => {
    const vips = await Vips();
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const sizeOf = buffer => { const image = vips.Image.newFromBuffer(buffer); try { return { width: image.width, height: image.height }; } finally { image.delete(); } };
    const expected = buffer => { const image = vips.Image.thumbnailBuffer(buffer, PREVIEW_SIDE, { height: PREVIEW_SIDE, size: 'down' }); try { return Buffer.from(image.writeToBuffer('.webp', { Q: 78 })); } finally { image.delete(); } };

    const api = await client(base).login();
    const first = picture(900, 1200);
    await api.writeKey('assets/worker-first.png', first);
    for (let index = 0; index < 8; index += 1) await api.writeKey(`assets/worker-many-${index}.png`, picture(600, 600));
    await api.writeKey('assets/worker-broken.png', Buffer.from('89504e470d0a1a0a' + '00'.repeat(64), 'hex'));
    await api.writeKey('assets/worker-after.png', picture(500, 700));

    // 1. made in the worker, and the same bytes as shrinking it here
    const made = await api.image(small('assets/worker-first.png'));
    const size = made.status === 200 ? sizeOf(made.buffer) : { width: 0, height: 0 };
    ok('a small picture is made by the worker, outside the server\'s own flow', made.status === 200 && made.made === 'worker', `status ${made.status}, made "${made.made}"`);
    ok('the worker\'s picture is the same as the one the server made itself before', made.status === 200 && made.buffer.equals(expected(first)) && Math.max(size.width, size.height) === PREVIEW_SIDE, `${size.width}x${size.height}, ${made.bytes} bytes`);
    const again = await api.image(small('assets/worker-first.png'));
    ok('the second request is answered from the kept file (nothing is made again)', again.status === 200 && again.made === '' && again.buffer.equals(made.buffer), `made "${again.made}"`);

    // 2. requests that were cut off (the screen was left) are not made
    const before = cached().length;
    const controllers = [];
    const cut = Array.from({ length: 8 }, (_, index) => {
        const controller = new AbortController();
        controllers.push(controller);
        return fetch(`${base}${small(`assets/worker-many-${index}.png`)}`, { headers: { cookie: api.sessionCookie() }, signal: controller.signal }).then(r => r.status, () => 'cut');
    });
    await sleep(60);                       // the server has them; the first is still in its pause
    for (const controller of controllers) controller.abort();
    const outcomes = await Promise.all(cut);
    await sleep(8 * 150 + 800);            // every turn has come and gone
    const afterCut = cached().length;
    ok('pictures whose requests were cut off are not made', outcomes.every(value => value === 'cut') && afterCut === before, `${outcomes.join(',')}; kept files ${before} -> ${afterCut}`);
    const light = await api.get('/api/bangju/archive');
    ok('the server answers other requests after the cut-off ones', light.status === 200, `status ${light.status}`);
    const asked = await api.image(small('assets/worker-many-3.png'));
    ok('a cut-off picture is made when it is asked for again', asked.status === 200 && asked.made === 'worker' && cached().length === before + 1, `status ${asked.status}, made "${asked.made}", kept files ${cached().length}`);

    // 3. one waits, one leaves: the picture both asked for is still made for the one who waits
    const leaving = new AbortController();
    const left = fetch(`${base}${small('assets/worker-many-5.png')}`, { headers: { cookie: api.sessionCookie() }, signal: leaving.signal }).then(r => r.status, () => 'cut');
    const staying = api.image(small('assets/worker-many-5.png'));
    await sleep(40);
    leaving.abort();
    const [leftOutcome, stayed] = await Promise.all([left, staying]);
    ok('a picture two screens asked for is made when one of them leaves', leftOutcome === 'cut' && stayed.status === 200 && stayed.bytes > 0, `left: ${leftOutcome}, stayed: ${stayed.status}`);

    // 4. a picture that cannot be read: 404 (the screen shows the original), and the worker goes on
    const broken = await api.image(small('assets/worker-broken.png'));
    const after = await api.image(small('assets/worker-after.png'));
    ok('a picture that cannot be read is refused and the next one is still made by the worker', broken.status === 404 && after.status === 200 && after.made === 'worker', `broken ${broken.status}, next ${after.status} made "${after.made}"`);

    // 5. while pictures are made the server answers at once (measured, shown for the record)
    for (let index = 0; index < 4; index += 1) await api.writeKey(`assets/worker-big-${index}.png`, picture(2400, 2400));
    const making = Promise.all(Array.from({ length: 4 }, (_, index) => api.image(small(`assets/worker-big-${index}.png`))));
    let slowest = 0, count = 0;
    const until = Date.now() + 1500;
    while (Date.now() < until) { const start = Date.now(); await api.get('/api/bangju/archive'); slowest = Math.max(slowest, Date.now() - start); count += 1; await sleep(15); }
    const big = await making;
    ok('big pictures are made while other requests go on being answered', big.every(item => item.status === 200 && item.made === 'worker') && count > 5, `${count} other requests answered meanwhile, slowest ${slowest}ms`);

    // 6. where the worker cannot be used, the server shrinks the picture itself (the old way): tried here without a server
    const routesFile = require.resolve('../../server/node/bangju/cover-routes.cjs');
    const tryHere = async env => {
        const saved = {};
        for (const [name, value] of Object.entries(env)) { saved[name] = process.env[name]; process.env[name] = value; }
        delete process.env.BANGJU_COVER_PAUSE_MS;
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-cover-here-'));
        let handler = null;
        const warnings = [];
        delete require.cache[routesFile];
        require(routesFile).registerBangjuCoverRoutes({ get: (...args) => { handler = args[args.length - 1]; } }, {
            sessionAuth: null, kv: { get: () => first, updatedAt: () => 12345 }, vips: async () => vips, dataRoot: folder, logger: { warn: (...args) => warnings.push(args.join(' ')) },
        });
        const ask = () => new Promise(resolve => {
            const out = { status: 200, headers: {}, body: null };
            const res = {
                writableEnded: false, on() {},
                status(code) { out.status = code; return res; },
                set(name, value) { if (typeof name === 'string') out.headers[name] = value; else Object.assign(out.headers, name); return res; },
                send(body) { out.body = body; res.writableEnded = true; resolve(out); }, end() { res.writableEnded = true; resolve(out); },
            };
            handler({ params: { hexKey: hex('assets/worker-first.png') }, query: { side: String(PREVIEW_SIDE) }, headers: {} }, res);
        });
        const one = await ask();
        for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
        fs.rmSync(folder, { recursive: true, force: true });
        return { one, warnings };
    };
    const off = await tryHere({ BANGJU_COVER_WORKER: 'off' });
    ok('with the worker switched off the server shrinks the picture itself, with the same result', off.one.status === 200 && off.one.headers['X-Bangju-Made'] === 'here' && Buffer.from(off.one.body).equals(expected(first)), `status ${off.one.status}, made "${off.one.headers['X-Bangju-Made']}"`);
    const cannot = await tryHere({ BANGJU_COVER_WORKER: '', BANGJU_COVER_WORKER_FILE: path.join(os.tmpdir(), 'no-such-cover-worker.cjs') });
    ok('where the worker cannot be started the server shrinks the picture itself and says so in its log', cannot.one.status === 200 && cannot.one.headers['X-Bangju-Made'] === 'here' && Buffer.from(cannot.one.body).equals(expected(first)) && cannot.warnings.some(line => line.includes('cover worker cannot be used')), `status ${cannot.one.status}, made "${cannot.one.headers['X-Bangju-Made']}", warnings ${cannot.warnings.length}`);
    process.exit(process.exitCode || 0);
})().catch(error => { console.log('TEST CRASHED', error); process.exit(1); });
