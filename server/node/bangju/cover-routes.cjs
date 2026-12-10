'use strict';

// 방주: 작은 표지(E2). 간편 모드 홈의 카드는 표지 원본(수 MB짜리도 있다) 대신 작게 줄인 그림을 받는다.
// 서버가 처음 한 번만 줄여서 자료 폴더의 bangju/covers에 두고, 다음부터는 그 파일을 내준다.
// 원본 그림과 봇은 건드리지 않는다. bangju/covers는 지워도 다시 만들어지는 캐시다.
// 줄이지 못하는 그림(깨진 파일, 모르는 형식)은 404로 답하고, 화면은 원본을 받는 원래 길로 돌아간다.
//
//   GET /api/bangju/cover/<hex(assets/이름)>            작은 표지 (앱의 그림 요청과 같은 로그인 쿠키 필요)
//   GET /api/bangju/cover/<hex(assets/이름)>?side=256   더 작은 그림: 모듈·봇의 에셋 미리보기(목록과 격자)에 쓴다.
//                                                       그림이 수백 장인 묶음을 미리 볼 때 원본을 다 받지 않게 한다. 크게 볼 때는 앱이 원본을 받는다.
//
// 그림을 줄이는 일은 따로 도는 일꾼(cover-worker.cjs)이 한다. 그동안 서버는 다른 요청에 바로 답한다.
// 일꾼을 띄울 수 없는 곳에서는 예전처럼 서버가 직접 줄인다(느려질 뿐 결과는 같다).
// 화면을 나가서 끊긴 요청의 그림은 차례가 와도 만들지 않는다.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Worker } = require('node:worker_threads');

const COVER_SIDE = 640;                 // 긴 쪽 최대 픽셀. 폰의 카드(가로 170~200pt, 화면 배율 3)에 맞춘 크기
const PREVIEW_SIDE = 256;               // 에셋 미리보기의 작은 그림(목록의 64px 칸, 뷰어 격자의 칸)에 맞춘 크기
const SIDES = new Set([COVER_SIDE, PREVIEW_SIDE]);
const COVER_QUALITY = 78;
const COVER_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const SOURCE_LIMIT = 48 * 1024 * 1024;  // 이보다 큰 원본은 줄이려 들지 않는다(메모리 보호)
const LONG_CACHE = 'public, max-age=31536000, immutable';
const WORKER_IDLE_MS = 30 * 1000;       // 일이 없으면 일꾼을 닫아 메모리를 돌려준다
const WORKER_FAIL_LIMIT = 3;            // 일꾼이 답 없이 이만큼 잇달아 죽으면 서버가 직접 줄이는 예전 방식으로 돌아간다
const SKIPPED = Symbol('skipped');      // 기다리던 화면이 모두 떠나서 만들지 않은 그림

function registerBangjuCoverRoutes(app, { sessionAuth, kv, vips, dataRoot, logger }) {
    const directory = path.join(dataRoot, 'bangju', 'covers');
    // 줄이는 일은 메모리를 쓴다. 카드가 한꺼번에 여러 장 보여도 한 번에 하나씩만 줄인다.
    let chain = Promise.resolve();
    const making = new Map();   // 파일 -> { job, wanted: Set<() => boolean> }
    // 시험용: 그림마다 줄이기 전에 이만큼 쉰다(끊긴 요청을 건너뛰는지 볼 때 쓴다).
    const pauseMs = Math.max(0, Number(process.env.BANGJU_COVER_PAUSE_MS) || 0);

    async function shrinkHere(buffer, side) {
        const library = await vips();
        const image = library.Image.thumbnailBuffer(buffer, side, { height: side, size: 'down' });
        try { return Buffer.from(image.writeToBuffer('.webp', { Q: COVER_QUALITY })); }
        finally { image.delete(); }
    }

    // 일꾼: 처음 쓸 때 띄우고, 한동안 일이 없으면 닫는다.
    let worker = null, idleTimer = null, nextId = 0, everAnswered = false, fails = 0;
    let workerOff = process.env.BANGJU_COVER_WORKER === 'off';
    const asked = new Map();    // id -> { resolve, reject }
    function workerDown(error) {
        const down = new Error(`cover worker stopped: ${error?.message || error}`);
        down.workerDown = true;
        for (const waiting of asked.values()) waiting.reject(down);
        asked.clear();
        worker = null;
    }
    function startWorker() {
        if (worker) return worker;
        // BANGJU_COVER_WORKER_FILE: 시험용(일꾼을 띄울 수 없는 곳을 흉내 낸다).
        const started = new Worker(process.env.BANGJU_COVER_WORKER_FILE || path.join(__dirname, 'cover-worker.cjs'));
        started.unref();
        started.on('message', ({ id, small, error }) => {
            const waiting = asked.get(id);
            if (!waiting) return;
            asked.delete(id);
            everAnswered = true;
            if (error) waiting.reject(new Error(error)); else waiting.resolve(Buffer.from(small.buffer, small.byteOffset, small.byteLength));
        });
        started.on('error', error => { if (worker === started) workerDown(error); });
        started.on('exit', code => { if (worker === started) workerDown(new Error(`exit ${code}`)); });
        worker = started;
        return worker;
    }
    function restWorker() {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
            if (!worker || asked.size) return;
            const resting = worker;
            worker = null;
            resting.terminate().catch(() => {});
        }, WORKER_IDLE_MS);
        idleTimer.unref?.();
    }
    function shrinkInWorker(buffer, side) {
        return new Promise((resolve, reject) => {
            let target;
            try { target = startWorker(); } catch (error) { const down = new Error(String(error?.message || error)); down.workerDown = true; return reject(down); }
            const id = ++nextId;
            asked.set(id, { resolve, reject });
            // 원본의 사본을 넘긴다(넘긴 뒤에는 이쪽에서 쓰지 않으므로 통째로 옮긴다).
            const source = new Uint8Array(buffer);
            target.postMessage({ id, source, side, quality: COVER_QUALITY }, [source.buffer]);
        });
    }
    // 돌려주는 것: { small, where }. where는 'worker'(일꾼) 또는 'here'(서버가 직접).
    async function shrink(buffer, side) {
        if (workerOff) return { small: await shrinkHere(buffer, side), where: 'here' };
        try {
            const small = await shrinkInWorker(buffer, side);
            fails = 0;
            restWorker();
            return { small, where: 'worker' };
        } catch (error) {
            if (!error.workerDown) { restWorker(); throw error; }   // 그림 자체를 읽지 못한 것: 화면이 원본으로 돌아간다
            fails += 1;
            if (!everAnswered || fails >= WORKER_FAIL_LIMIT) {
                // 일꾼을 쓸 수 없는 곳이다: 이 뒤로는 서버가 직접 줄인다.
                workerOff = true;
                logger?.warn?.('[Bangju cover] The cover worker cannot be used here; shrinking in the server itself from now on', error?.message || error);
                return { small: await shrinkHere(buffer, side), where: 'here' };
            }
            // 이 그림 하나가 일꾼을 멈춘 것으로 본다: 서버에서 다시 해 보지 않는다(서버까지 멈추지 않게).
            throw error;
        }
    }

    // wanted: 이 그림을 기다리는 화면이 아직 있는지 답하는 함수. 같은 그림을 여럿이 기다리면 하나라도 남아 있을 때 만든다.
    function make(key, file, prefix, side, wanted) {
        const running = making.get(file);
        if (running) { running.wanted.add(wanted); return running.job; }
        const entry = { job: null, wanted: new Set([wanted]) };
        entry.job = chain.catch(() => {}).then(async () => {
            // 그림 사이사이에 밀린 요청을 먼저 받게 한 박자 쉰다.
            await new Promise(resolve => setImmediate(resolve));
            if (pauseMs) await new Promise(resolve => setTimeout(resolve, pauseMs));
            if (fs.existsSync(file)) return { small: fs.readFileSync(file), where: 'file' };
            if (![...entry.wanted].some(still => still())) return SKIPPED;
            const source = kv.get(key);
            if (!source || !source.length || source.length > SOURCE_LIMIT) return null;
            const { small, where } = await shrink(Buffer.from(source), side);
            fs.mkdirSync(directory, { recursive: true });
            // 같은 그림의 같은 크기로 만든 예전 것(원본이 바뀌기 전 것)은 치운다. 다른 크기의 것은 그대로 둔다.
            for (const name of fs.readdirSync(directory)) {
                if (name.startsWith(`${prefix}${side}-`) && path.join(directory, name) !== file) fs.rmSync(path.join(directory, name), { force: true });
            }
            const temporary = `${file}.${process.pid}.tmp`;
            fs.writeFileSync(temporary, small);
            fs.renameSync(temporary, file);
            return { small, where };
        });
        chain = entry.job;
        making.set(file, entry);
        entry.job.catch(() => {}).finally(() => { if (making.get(file) === entry) making.delete(file); });
        return entry.job;
    }

    app.get('/api/bangju/cover/:hexKey', sessionAuth, async (req, res) => {
        try {
            const hexKey = String(req.params.hexKey || '');
            const key = /^(?:[0-9a-f]{2})+$/i.test(hexKey) ? Buffer.from(hexKey, 'hex').toString('utf-8') : '';
            const extension = key.split('.').pop()?.toLowerCase() || '';
            if (!key.startsWith('assets/') || key.includes('..') || !COVER_EXTS.has(extension)) return res.status(404).set('Cache-Control', 'no-store').end();
            const updatedAt = kv.updatedAt(key);
            if (updatedAt === null || updatedAt === undefined) return res.status(404).set('Cache-Control', 'no-store').end();

            // 크기는 정해 둔 둘 가운데 하나만 받는다. 모르는 값은 표지 크기로 본다(아무 크기나 만들어 디스크를 채우지 못하게).
            const sideAsked = Number(req.query?.side);
            const side = SIDES.has(sideAsked) ? sideAsked : COVER_SIDE;
            const etag = `"cover-${side}-${updatedAt}"`;
            if (req.headers['if-none-match'] === etag) return res.status(304).set('Cache-Control', LONG_CACHE).end();

            const prefix = `${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}-`;
            const file = path.join(directory, `${prefix}${side}-${String(updatedAt).replace(/[^0-9a-zA-Z]/g, '')}.webp`);
            if (fs.existsSync(file)) {
                return res.set({ 'Content-Type': 'image/webp', 'Cache-Control': LONG_CACHE, ETag: etag, 'X-Content-Type-Options': 'nosniff' }).send(fs.readFileSync(file));
            }
            // 화면을 나가면 브라우저가 요청을 끊는다. 그런 그림은 차례가 와도 만들지 않는다.
            let gone = false;
            res.on('close', () => { if (!res.writableEnded) gone = true; });
            let made = await make(key, file, prefix, side, () => !gone);
            // 막 건너뛰기로 한 일에 뒤늦게 붙은 경우: 아직 기다리고 있으면 한 번 더 맡긴다.
            if (made === SKIPPED && !gone) made = await make(key, file, prefix, side, () => !gone);
            if (gone || made === SKIPPED) return;
            if (!made) return res.status(404).set('Cache-Control', 'no-store').end();
            // X-Bangju-Made: 이 그림을 방금 어디서 줄였는지(worker: 일꾼, here: 서버가 직접, file: 이미 있던 것). 점검 스크립트가 본다.
            res.set({ 'Content-Type': 'image/webp', 'Cache-Control': LONG_CACHE, ETag: etag, 'X-Content-Type-Options': 'nosniff', 'X-Bangju-Made': made.where }).send(made.small);
        } catch (error) {
            // A picture that cannot be read as an image: the screen falls back to the original.
            logger?.warn?.('[Bangju cover] Could not make a small cover', error?.message || error);
            res.status(404).set('Cache-Control', 'no-store').end();
        }
    });
}

module.exports = { registerBangjuCoverRoutes, COVER_SIDE, PREVIEW_SIDE };
