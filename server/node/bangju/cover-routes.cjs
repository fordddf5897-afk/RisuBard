'use strict';

// 방주: 작은 표지(E2). 간편 모드 홈의 카드는 표지 원본(수 MB짜리도 있다) 대신 작게 줄인 그림을 받는다.
// 서버가 처음 한 번만 줄여서 자료 폴더의 bangju/covers에 두고, 다음부터는 그 파일을 내준다.
// 원본 그림과 봇은 건드리지 않는다. bangju/covers는 지워도 다시 만들어지는 캐시다.
// 줄이지 못하는 그림(깨진 파일, 모르는 형식)은 404로 답하고, 화면은 원본을 받는 원래 길로 돌아간다.
//
//   GET /api/bangju/cover/<hex(assets/이름)>            작은 표지 (앱의 그림 요청과 같은 로그인 쿠키 필요)
//   GET /api/bangju/cover/<hex(assets/이름)>?side=256   더 작은 그림: 모듈·봇의 에셋 미리보기(목록과 격자)에 쓴다.
//                                                       그림이 수백 장인 묶음을 미리 볼 때 원본을 다 받지 않게 한다. 크게 볼 때는 앱이 원본을 받는다.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const COVER_SIDE = 640;                 // 긴 쪽 최대 픽셀. 폰의 카드(가로 170~200pt, 화면 배율 3)에 맞춘 크기
const PREVIEW_SIDE = 256;               // 에셋 미리보기의 작은 그림(목록의 64px 칸, 뷰어 격자의 칸)에 맞춘 크기
const SIDES = new Set([COVER_SIDE, PREVIEW_SIDE]);
const COVER_QUALITY = 78;
const COVER_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const SOURCE_LIMIT = 48 * 1024 * 1024;  // 이보다 큰 원본은 줄이려 들지 않는다(메모리 보호)
const LONG_CACHE = 'public, max-age=31536000, immutable';

function registerBangjuCoverRoutes(app, { sessionAuth, kv, vips, dataRoot, logger }) {
    const directory = path.join(dataRoot, 'bangju', 'covers');
    // 줄이는 일은 메모리를 쓴다. 카드가 한꺼번에 여러 장 보여도 한 번에 하나씩만 줄인다.
    let chain = Promise.resolve();
    const making = new Map();

    async function shrink(buffer, side) {
        const library = await vips();
        const image = library.Image.thumbnailBuffer(buffer, side, { height: side, size: 'down' });
        try { return Buffer.from(image.writeToBuffer('.webp', { Q: COVER_QUALITY })); }
        finally { image.delete(); }
    }

    function make(key, file, prefix, side) {
        const running = making.get(file);
        if (running) return running;
        const job = chain.catch(() => {}).then(async () => {
            // 줄이는 동안에는 서버가 다른 일을 못 한다. 그림 사이사이에 밀린 요청을 먼저 받게 한 박자 쉰다.
            await new Promise(resolve => setImmediate(resolve));
            if (fs.existsSync(file)) return fs.readFileSync(file);
            const source = kv.get(key);
            if (!source || !source.length || source.length > SOURCE_LIMIT) return null;
            const small = await shrink(Buffer.from(source), side);
            fs.mkdirSync(directory, { recursive: true });
            // 같은 그림의 같은 크기로 만든 예전 것(원본이 바뀌기 전 것)은 치운다. 다른 크기의 것은 그대로 둔다.
            for (const name of fs.readdirSync(directory)) {
                if (name.startsWith(`${prefix}${side}-`) && path.join(directory, name) !== file) fs.rmSync(path.join(directory, name), { force: true });
            }
            const temporary = `${file}.${process.pid}.tmp`;
            fs.writeFileSync(temporary, small);
            fs.renameSync(temporary, file);
            return small;
        });
        chain = job;
        making.set(file, job);
        job.catch(() => {}).finally(() => making.delete(file));
        return job;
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
            const asked = Number(req.query?.side);
            const side = SIDES.has(asked) ? asked : COVER_SIDE;
            const etag = `"cover-${side}-${updatedAt}"`;
            if (req.headers['if-none-match'] === etag) return res.status(304).set('Cache-Control', LONG_CACHE).end();

            const prefix = `${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}-`;
            const file = path.join(directory, `${prefix}${side}-${String(updatedAt).replace(/[^0-9a-zA-Z]/g, '')}.webp`);
            const small = fs.existsSync(file) ? fs.readFileSync(file) : await make(key, file, prefix, side);
            if (!small) return res.status(404).set('Cache-Control', 'no-store').end();
            res.set({ 'Content-Type': 'image/webp', 'Cache-Control': LONG_CACHE, ETag: etag, 'X-Content-Type-Options': 'nosniff' }).send(small);
        } catch (error) {
            // A picture that cannot be read as an image: the screen falls back to the original.
            logger?.warn?.('[Bangju cover] Could not make a small cover', error?.message || error);
            res.status(404).set('Cache-Control', 'no-store').end();
        }
    });
}

module.exports = { registerBangjuCoverRoutes, COVER_SIDE, PREVIEW_SIDE };
