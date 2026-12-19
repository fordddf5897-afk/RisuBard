'use strict';

// 방주: 작은 표지(E2)와 에셋 미리보기의 작은 그림.
// 간편 모드 홈의 카드와, 모듈·봇의 에셋 미리보기는 원본(수 MB짜리도 있다) 대신 작게 줄인 그림을 받는다.
// 서버가 처음 한 번만 줄여서 자료 폴더의 bangju/covers에 두고, 다음부터는 그 파일을 내준다.
// 원본 그림과 봇은 건드리지 않는다. bangju/covers는 지워도 다시 만들어지는 캐시다.
//
//   GET  /api/bangju/cover/<hex(assets/이름)>            작은 표지(긴 쪽 640). 앱의 그림 요청과 같은 로그인 쿠키 필요
//   GET  /api/bangju/cover/<hex(assets/이름)>?side=256   에셋 미리보기의 작은 그림
//        아직 없는 그림이면 만들어질 때까지 이 요청이 기다린다(홈의 카드처럼 몇 장씩 청할 때 쓴다).
//   POST /api/bangju/cover/ask   { side, ticket, keys: [hex, …] }  →  { states: { hex: 'ready' | 'making' | 'failed' }, waiting, perPictureMs, where }
//        그림을 여러 장 한꺼번에 보여 주는 화면(에셋 목록, 그림 뷰어)이 쓴다. **기다리지 않고 바로 답한다.**
//        ready: 만들어져 있다(위의 GET으로 바로 받는다).  making: 줄을 세웠다(다시 물으면 된 것은 ready로 바뀐다).
//        failed: 줄일 수 없는 그림이다(화면은 원본을 보여 준다).
//        ticket은 묻는 화면의 표다. 같은 표로 다시 물으면 그 화면이 원하는 그림이 이번에 물은 것으로 바뀐다:
//        이번에 묻지 않은 그림(스크롤해서 지나간 것, 화면을 나가서 빈 목록으로 물은 것)은 아직 시작하지 않았으면 만들지 않는다.
//        한동안 묻지 않는 표(탭을 닫음)의 그림도 만들지 않는다.
//   GET  /api/bangju/cover-status    그림을 어디서 줄이는지(별도 프로그램 / 서버가 직접), 한 장에 걸리는 시간, 만들어 둔 장수 (로그인표 필요)
//
// 왜 POST로 묻는가: 브라우저는 한 서버에 요청을 6개까지만 같이 보낸다. 그림 요청 수백 개가 서버에서 차례를 기다리면
// 앱의 다른 요청(저장, 화면 전환)이 전부 그 뒤에 줄을 서고, 화면을 나가도 브라우저는 줄 세운 그림 요청을 거두지 않는다.
// 그래서 그림을 많이 보여 주는 화면은 그림 요청을 기다리게 하지 않고, 준비된 것만 받는다.
//
// 그림을 줄이는 일은 별도 프로그램(cover-maker.cjs)이 한다. 그동안 서버는 다른 요청에 바로 답한다. 한 번에 한 장씩 줄인다(메모리 보호).
// 별도 프로그램을 쓸 수 없는 곳(띄우지 못함, 준비되지 않음, 답이 없음)에서는 예전처럼 서버가 직접 줄인다(느려질 뿐 결과는 같다).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fork } = require('node:child_process');

const COVER_SIDE = 640;                 // 긴 쪽 최대 픽셀. 폰의 카드(가로 170~200pt, 화면 배율 3)에 맞춘 크기
const PREVIEW_SIDE = 256;               // 에셋 미리보기의 작은 그림(목록의 64px 칸, 뷰어 격자의 칸)에 맞춘 크기
const SIDES = new Set([COVER_SIDE, PREVIEW_SIDE]);
const COVER_QUALITY = 78;
const COVER_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const SOURCE_LIMIT = 48 * 1024 * 1024;  // 이보다 큰 원본은 줄이려 들지 않는다(메모리 보호)
const LONG_CACHE = 'public, max-age=31536000, immutable';
const ASK_LIMIT = 600;                  // 한 번에 물을 수 있는 그림 수
const FAILED_LIMIT = 5000;              // 줄일 수 없었던 그림을 이만큼까지 기억한다(서버가 켜져 있는 동안)
const MAKER_IDLE_MS = 30 * 1000;        // 일이 없으면 별도 프로그램을 닫아 메모리를 돌려준다
const SKIPPED = Symbol('skipped');      // 기다리던 화면이 모두 떠나서 만들지 않은 그림

const envMs = (name, fallback) => { const value = Number(process.env[name]); return Number.isFinite(value) && value > 0 ? value : fallback; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// 크기를 한 번에 물을 수 있는 에셋의 수(앱은 이보다 적게 나눠 묻는다)
const BYTES_ASK_LIMIT = 600;

function registerBangjuCoverRoutes(app, { sessionAuth, auth, kv, vips, dataRoot, logger }) {
    const directory = path.join(dataRoot, 'bangju', 'covers');
    // 시험용: 그림마다 줄이기 전에 이만큼 쉰다(느린 기계를 흉내 낸다).
    const pauseMs = Math.max(0, Number(process.env.BANGJU_COVER_PAUSE_MS) || 0);
    const MAKER_START_MS = envMs('BANGJU_COVER_MAKER_START_MS', 90 * 1000);   // 별도 프로그램이 준비될 때까지 기다리는 시간
    const MAKER_JOB_MS = envMs('BANGJU_COVER_MAKER_JOB_MS', 120 * 1000);     // 그림 한 장의 답을 기다리는 시간
    const TICKET_MS = envMs('BANGJU_COVER_TICKET_MS', 20 * 1000);            // 이만큼 묻지 않는 화면의 그림은 만들지 않는다

    // ---- 만들어 둔 파일: 처음 한 번 폴더를 읽고, 그 뒤로는 기억해 둔 이름으로 답한다(수백 장을 물을 때마다 디스크를 보지 않게).
    let known = null;
    const names = () => { if (!known) { try { known = new Set(fs.readdirSync(directory)); } catch { known = new Set(); } } return known; };
    const has = file => names().has(path.basename(file));

    // ---- 서버가 직접 줄이기(예전 방식)
    async function shrinkHere(buffer, side) {
        const library = await vips();
        const image = library.Image.thumbnailBuffer(buffer, side, { height: side, size: 'down' });
        try { return Buffer.from(image.writeToBuffer('.webp', { Q: COVER_QUALITY })); }
        finally { image.delete(); }
    }

    // ---- 별도 프로그램: 처음 쓸 때 띄우고, 한동안 일이 없으면 닫는다.
    let maker = null, makerReady = null, failStart = null, idleTimer = null, nextId = 0, lastWords = '';
    let makerOff = process.env.BANGJU_COVER_MAKER === 'off';
    let everMade = false;       // 별도 프로그램이 그림을 한 장이라도 만들어 냈는가
    const asked = new Map();    // id -> { resolve, reject, timer }
    const downError = reason => { const error = new Error(`cover maker: ${reason}`); error.makerDown = true; return error; };
    function makerDown(reason) {
        const error = downError(`${reason}${lastWords ? ` (${lastWords.trim().split('\n').pop().slice(0, 200)})` : ''}`);
        const stopped = maker;
        maker = null;
        makerReady = null;
        if (failStart) { const fail = failStart; failStart = null; fail(error); }
        for (const waiting of asked.values()) { clearTimeout(waiting.timer); waiting.reject(error); }
        asked.clear();
        if (stopped) { try { stopped.kill(); } catch { /* 이미 끝났다 */ } }
    }
    function startMaker() {
        if (maker) return makerReady;
        lastWords = '';
        // BANGJU_COVER_MAKER_FILE: 시험용(별도 프로그램을 쓸 수 없는 곳을 흉내 낸다).
        const child = fork(process.env.BANGJU_COVER_MAKER_FILE || path.join(__dirname, 'cover-maker.cjs'), [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
        maker = child;
        child.unref();
        child.channel?.unref?.();
        child.stderr?.unref?.();
        child.stderr?.on('data', chunk => { lastWords = (lastWords + String(chunk)).slice(-600); });
        makerReady = new Promise((resolve, reject) => {
            const timer = setTimeout(() => { if (child === maker) makerDown(`not ready in ${MAKER_START_MS}ms`); }, MAKER_START_MS);
            timer.unref?.();
            failStart = error => { clearTimeout(timer); reject(error); };
            child.on('message', message => {
                if (child !== maker || !message) return;
                if ('ready' in message) {
                    clearTimeout(timer);
                    if (message.ready) { failStart = null; resolve(); } else makerDown(`could not start: ${message.error || 'unknown'}`);
                    return;
                }
                const waiting = asked.get(message.id);
                if (!waiting) return;
                asked.delete(message.id);
                clearTimeout(waiting.timer);
                if (message.error) waiting.reject(new Error(message.error)); else waiting.resolve(Buffer.from(message.small));
            });
        });
        makerReady.catch(() => {});     // 기다리는 쪽이 따로 받는다
        child.on('error', error => { if (child === maker) makerDown(error?.message || error); });
        child.on('exit', code => { if (child === maker) makerDown(`exit ${code}`); });
        return makerReady;
    }
    function restMaker() {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            if (!maker || asked.size) return;
            const resting = maker;
            maker = null;
            makerReady = null;
            failStart = null;
            try { resting.kill(); } catch { /* 이미 끝났다 */ }
        }, MAKER_IDLE_MS);
        idleTimer.unref?.();
    }
    async function shrinkByMaker(buffer, side) {
        await startMaker();
        const child = maker;
        if (!child) throw downError('stopped');
        return new Promise((resolve, reject) => {
            const id = ++nextId;
            const timer = setTimeout(() => { if (asked.has(id) && child === maker) makerDown(`no answer in ${MAKER_JOB_MS}ms`); }, MAKER_JOB_MS);
            timer.unref?.();
            asked.set(id, { resolve, reject, timer });
            try { child.send({ id, source: buffer, side, quality: COVER_QUALITY }, error => { if (error && asked.has(id) && child === maker) makerDown(error?.message || error); }); }
            catch (error) { if (child === maker) makerDown(error?.message || error); }
        });
    }
    function giveUpOnMaker(error) {
        makerOff = true;
        logger?.warn?.('[Bangju cover] The separate picture maker cannot be used here; the server shrinks pictures itself from now on:', error?.message || error);
    }
    // 돌려주는 것: { small, where }. where는 'maker'(별도 프로그램) 또는 'here'(서버가 직접).
    async function shrink(buffer, side) {
        if (makerOff) return { small: await shrinkHere(buffer, side), where: 'here' };
        try {
            const small = await shrinkByMaker(buffer, side);
            everMade = true;
            restMaker();
            return { small, where: 'maker' };
        } catch (error) {
            restMaker();
            // 별도 프로그램이 전에는 잘 만들었다: 이 그림의 탓으로 본다(읽지 못하는 그림이거나, 이 그림이 프로그램을 멈췄다).
            // 서버가 다시 해 보지 않는다(서버까지 멈추지 않게). 프로그램은 다음 그림 때 다시 뜬다.
            if (everMade) throw error;
            // 아직 한 장도 만든 적이 없다.
            if (error.makerDown) {
                // 뜨지 못했거나, 준비되지 않았거나, 답이 없었다: 쓸 수 없는 곳이다.
                giveUpOnMaker(error);
                return { small: await shrinkHere(buffer, side), where: 'here' };
            }
            // "이 그림을 읽지 못한다"고 답했다. 그림 탓인지 프로그램 탓인지 서버가 한 번 직접 해 본다.
            const small = await shrinkHere(buffer, side);     // 그림 탓이면 여기서도 던진다
            giveUpOnMaker(error);
            return { small, where: 'here' };
        }
    }

    // ---- 줄 세우기: 한 번에 한 장. 아무도 기다리지 않는 그림은 차례가 와도 만들지 않는다.
    const jobs = new Map();         // 파일 -> { key, file, prefix, side, tickets: Set<표>, waiters: Set<{ still, resolve }> }
    const failed = new Map();       // 줄일 수 없었던 파일(이름에 원본의 고친 때가 들어 있어, 원본이 바뀌면 다시 해 본다)
    const tickets = new Map();      // 표 -> { files: Set<파일>, seenAt }
    const recent = [];              // 최근에 만든 그림들에 걸린 시간(ms)
    let running = false, ticketTimer = null;
    const wantedStill = job => job.tickets.size > 0 || [...job.waiters].some(waiter => waiter.still());
    const settle = (job, outcome) => { if (jobs.get(job.file) === job) jobs.delete(job.file); for (const waiter of job.waiters) waiter.resolve(outcome); job.waiters.clear(); };
    const average = () => (recent.length ? Math.round(recent.reduce((sum, value) => sum + value, 0) / recent.length) : 0);
    function rememberFailed(file) {
        failed.set(file, true);
        if (failed.size > FAILED_LIMIT) failed.delete(failed.keys().next().value);
    }
    function enqueue(target) {
        let job = jobs.get(target.file);
        if (!job) { job = { ...target, tickets: new Set(), waiters: new Set() }; jobs.set(target.file, job); }
        return job;
    }
    async function makeOne(job) {
        if (has(job.file) && fs.existsSync(job.file)) return { small: null, where: 'file' };
        const source = kv.get(job.key);
        if (!source || !source.length || source.length > SOURCE_LIMIT) { rememberFailed(job.file); return null; }
        const started = Date.now();
        const { small, where } = await shrink(Buffer.from(source), job.side);
        fs.mkdirSync(directory, { recursive: true });
        // 같은 그림의 같은 크기로 만든 예전 것(원본이 바뀌기 전 것)은 치운다. 다른 크기의 것은 그대로 둔다.
        for (const name of fs.readdirSync(directory)) {
            if (name.startsWith(`${job.prefix}${job.side}-`) && path.join(directory, name) !== job.file) { fs.rmSync(path.join(directory, name), { force: true }); names().delete(name); }
        }
        const temporary = `${job.file}.${process.pid}.tmp`;
        fs.writeFileSync(temporary, small);
        fs.renameSync(temporary, job.file);
        names().add(path.basename(job.file));
        recent.push(Date.now() - started);
        if (recent.length > 20) recent.shift();
        return { small, where };
    }
    async function run() {
        for (;;) {
            // 누군가 아직 기다리는 첫 그림. 아무도 기다리지 않는 그림은 줄에서 뺀다.
            let job = null;
            for (const candidate of [...jobs.values()]) {
                if (wantedStill(candidate)) { job = candidate; break; }
                settle(candidate, SKIPPED);
            }
            if (!job) return;
            // 그림 사이사이에 밀린 요청을 먼저 받게 한 박자 쉰다.
            await new Promise(resolve => setImmediate(resolve));
            if (pauseMs) await sleep(pauseMs);
            if (!wantedStill(job)) { settle(job, SKIPPED); continue; }
            let outcome = null;
            try { outcome = await makeOne(job); }
            catch (error) {
                // 줄일 수 없는 그림(깨진 파일, 모르는 형식): 기억해 두고, 화면은 원본을 보여 준다.
                rememberFailed(job.file);
                logger?.warn?.('[Bangju cover] Could not make a small picture', error?.message || error);
            }
            settle(job, outcome);
        }
    }
    function kick() {
        if (running) return;
        running = true;
        void run().catch(error => logger?.warn?.('[Bangju cover] The queue stopped', error?.message || error)).finally(() => {
            running = false;
            if ([...jobs.values()].some(wantedStill)) kick();
        });
    }
    function forgetTicket(ticket) {
        const mine = tickets.get(ticket);
        if (!mine) return;
        for (const file of mine.files) jobs.get(file)?.tickets.delete(ticket);
        tickets.delete(ticket);
    }
    // 한동안 묻지 않는 화면(탭을 닫았거나 연결이 끊김)의 그림은 만들지 않는다.
    function watchTickets() {
        if (ticketTimer) return;
        ticketTimer = setInterval(() => {
            const now = Date.now();
            for (const [ticket, mine] of tickets) if (now - mine.seenAt > TICKET_MS) forgetTicket(ticket);
            if (!tickets.size) { clearInterval(ticketTimer); ticketTimer = null; }
        }, Math.max(250, Math.round(TICKET_MS / 2)));
        ticketTimer.unref?.();
    }

    // 16진수 이름에서: 어느 그림의 어느 크기이고, 만들어 둘 파일이 무엇인지. 앱의 그림이 아니면 null.
    function targetOf(hexKey, side) {
        const key = /^(?:[0-9a-f]{2})+$/i.test(hexKey) ? Buffer.from(hexKey, 'hex').toString('utf-8') : '';
        const extension = key.split('.').pop()?.toLowerCase() || '';
        if (!key.startsWith('assets/') || key.includes('..') || !COVER_EXTS.has(extension)) return null;
        const updatedAt = kv.updatedAt(key);
        if (updatedAt === null || updatedAt === undefined) return null;
        const prefix = `${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}-`;
        return { key, side, prefix, etag: `"cover-${side}-${updatedAt}"`, file: path.join(directory, `${prefix}${side}-${String(updatedAt).replace(/[^0-9a-zA-Z]/g, '')}.webp`) };
    }

    app.post('/api/bangju/cover/ask', sessionAuth, (req, res) => {
        const body = req.body || {};
        const side = Number(body.side);
        const ticket = typeof body.ticket === 'string' ? body.ticket : '';
        const keys = body.keys;
        if (!SIDES.has(side) || !/^[A-Za-z0-9_-]{8,64}$/.test(ticket) || !Array.isArray(keys) || keys.length > ASK_LIMIT
            || keys.some(key => typeof key !== 'string' || !/^(?:[0-9a-f]{2}){1,600}$/i.test(key))) {
            return res.status(400).set('Cache-Control', 'no-store').json({ error: 'BANGJU_COVER_ASK', limit: ASK_LIMIT });
        }
        const before = tickets.get(ticket)?.files || new Set();
        const wanted = new Set();
        const states = {};
        for (const hexKey of new Set(keys)) {
            const target = targetOf(hexKey, side);
            if (!target) { states[hexKey] = 'failed'; continue; }
            if (has(target.file)) { states[hexKey] = 'ready'; continue; }
            if (failed.has(target.file)) { states[hexKey] = 'failed'; continue; }
            enqueue(target).tickets.add(ticket);
            wanted.add(target.file);
            states[hexKey] = 'making';
        }
        // 이 화면이 전에 물었고 이번에는 묻지 않은 그림은 놓아준다(아직 시작하지 않았으면 만들지 않는다).
        for (const file of before) if (!wanted.has(file)) jobs.get(file)?.tickets.delete(ticket);
        if (wanted.size) { tickets.set(ticket, { files: wanted, seenAt: Date.now() }); watchTickets(); }
        else tickets.delete(ticket);
        kick();
        res.set('Cache-Control', 'no-store').json({ states, waiting: wanted.size, perPictureMs: average(), where: makerOff ? 'here' : 'maker' });
    });

    // 에셋 여러 개의 크기 합(읽기만, 크기만 본다: 파일을 열지 않는다). 간편 모드의 카드 내보내기가 "JSON 한 파일로 만들 수 있는
    // 크기인지"를 미리 보는 데 쓴다(JSON은 에셋을 전부 글자로 바꿔 한 덩어리 글에 넣는데, 브라우저가 만들 수 있는 글의 길이에 한계가 있다).
    // 열쇠는 작은 그림을 물을 때와 같은 모양(에셋 이름의 hex)이고, 'assets/'로 시작하는 것만 센다. 없는 에셋은 0으로 치고 몇 개를 알았는지 같이 알려 준다.
    // 확장자별 합(byExt)도 같이 준다: 앱의 "그림 압축"은 png·jpg·gif·bmp만 줄이므로, 줄지 않는 것이 얼마인지 앱이 가릴 수 있게.
    app.post('/api/bangju/asset-bytes', sessionAuth, (req, res) => {
        const keys = (req.body || {}).keys;
        if (typeof kv.size !== 'function' || !Array.isArray(keys) || keys.length > BYTES_ASK_LIMIT
            || keys.some(key => typeof key !== 'string' || !/^(?:[0-9a-f]{2}){1,600}$/i.test(key))) {
            return res.status(400).set('Cache-Control', 'no-store').json({ error: 'BANGJU_ASSET_BYTES', limit: BYTES_ASK_LIMIT });
        }
        const asked = new Set(keys.map(key => key.toLowerCase()));
        let bytes = 0;
        let known = 0;
        const byExt = {};
        for (const hexKey of asked) {
            const key = Buffer.from(hexKey, 'hex').toString('utf8');
            if (!key.startsWith('assets/')) continue;
            let size = 0;
            try { size = Number(kv.size(key)) || 0; } catch { size = 0; }
            if (!(size > 0)) continue;
            bytes += size;
            known += 1;
            const dot = key.lastIndexOf('.');
            const ext = dot > key.lastIndexOf('/') ? key.slice(dot + 1).toLowerCase() : '';
            const group = /^[a-z0-9]{1,8}$/.test(ext) ? ext : '';
            byExt[group] = (byExt[group] || 0) + size;
        }
        res.set('Cache-Control', 'no-store').json({ bytes, known, asked: asked.size, byExt });
    });

    // 그림을 어디서 줄이는지. 물으면 별도 프로그램을 띄워 보고(그림은 만들지 않는다) 준비되는지 본다.
    // (방주 화면이 로그인표로 묻는다. 앱의 그림 요청과 달리 쿠키가 아니라 로그인표를 본다.)
    if (auth) app.get('/api/bangju/cover-status', async (req, res) => {
        if (!(await auth(req, res))) return;
        let makerState = 'off';
        if (!makerOff) {
            try {
                await Promise.race([startMaker(), sleep(8000).then(() => { throw new Error('still starting'); })]);
                makerState = 'ready';
                restMaker();
            } catch (error) {
                if (error?.makerDown) { giveUpOnMaker(error); makerState = 'off'; } else makerState = 'starting';
            }
        }
        res.set('Cache-Control', 'no-store').json({ maker: makerState, where: makerOff ? 'here' : 'maker', perPictureMs: average(), measured: recent.length, kept: names().size, waiting: jobs.size });
    });

    app.get('/api/bangju/cover/:hexKey', sessionAuth, async (req, res) => {
        try {
            // 크기는 정해 둔 둘 가운데 하나만 받는다. 모르는 값은 표지 크기로 본다(아무 크기나 만들어 디스크를 채우지 못하게).
            const sideAsked = Number(req.query?.side);
            const target = targetOf(String(req.params.hexKey || ''), SIDES.has(sideAsked) ? sideAsked : COVER_SIDE);
            if (!target) return res.status(404).set('Cache-Control', 'no-store').end();
            if (req.headers['if-none-match'] === target.etag) return res.status(304).set('Cache-Control', LONG_CACHE).end();
            const headers = { 'Content-Type': 'image/webp', 'Cache-Control': LONG_CACHE, ETag: target.etag, 'X-Content-Type-Options': 'nosniff' };
            if (has(target.file)) {
                try { return res.set(headers).send(fs.readFileSync(target.file)); }
                catch { names().delete(path.basename(target.file)); }      // 누가 지웠다: 다시 만든다
            }
            if (failed.has(target.file)) return res.status(404).set('Cache-Control', 'no-store').end();
            // 만들어질 때까지 기다린다. 화면을 나가서 요청이 끊기면, 차례가 와도 만들지 않는다.
            let gone = false;
            res.on('close', () => { if (!res.writableEnded) gone = true; });
            const wait = () => new Promise(resolve => { enqueue(target).waiters.add({ still: () => !gone, resolve }); kick(); });
            let made = await wait();
            // 막 건너뛰기로 한 일에 뒤늦게 붙은 경우: 아직 기다리고 있으면 한 번 더 맡긴다.
            if (made === SKIPPED && !gone) made = await wait();
            if (gone || made === SKIPPED) return;
            if (!made) return res.status(404).set('Cache-Control', 'no-store').end();
            // X-Bangju-Made: 이 그림을 방금 어디서 줄였는지(maker: 별도 프로그램, here: 서버가 직접, file: 그사이에 만들어진 것). 점검 스크립트가 본다.
            res.set({ ...headers, 'X-Bangju-Made': made.where }).send(made.small || fs.readFileSync(target.file));
        } catch (error) {
            logger?.warn?.('[Bangju cover] Could not answer a small picture', error?.message || error);
            if (!res.headersSent) res.status(404).set('Cache-Control', 'no-store').end();
        }
    });
}

module.exports = { registerBangjuCoverRoutes, COVER_SIDE, PREVIEW_SIDE, ASK_LIMIT, BYTES_ASK_LIMIT };
