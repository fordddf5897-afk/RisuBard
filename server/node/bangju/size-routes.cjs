'use strict';

// 방주: "무엇이 큰가" 화면. 앱을 열 때마다 받는 저장 파일에서 어느 봇·모듈·프리셋이 큰지 보여 준다.
// 이 화면과 길(route)은 읽기만 한다. 아무것도 옮기거나 지우거나 고치지 않는다.
//
//   GET /bangju/size       화면
//   GET /api/bangju/size   잰 결과 (로그인 필요)

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { measureDatabase, asReceived } = require('./size.cjs');

const gzip = promisify(zlib.gzip);

function registerBangjuSizeRoutes(app, { auth, queue, repository, isBlocked, activeDatabase, encode, logger }) {
    const pagePath = path.join(__dirname, 'size-page.html');
    app.get('/bangju/size', (req, res) => {
        res.set('Cache-Control', 'no-store').type('html').send(fs.readFileSync(pagePath));
    });

    // 재는 일은 저장 파일 전체를 한 번 훑는다. 버튼을 여러 번 눌러도 한 번만 돌게, 도는 중이면 그 결과를 같이 기다린다.
    let running = null;

    async function measure() {
        // 서버가 앱에 마지막으로 내준 저장 파일을 메모리에 들고 있으면 그것을 잰다(디스크를 읽지 않는다).
        // 서버를 켠 뒤 아직 아무도 앱을 열지 않았으면 디스크에서 읽는데, 이때는 다른 저장 작업과 겹치지 않게 줄을 선다.
        let database = activeDatabase ? activeDatabase() : null;
        let source = 'memory';
        if (!database || !Array.isArray(database.characters)) {
            if (isBlocked && isBlocked()) return { busy: true };
            database = await queue(async () => repository.loadStartupDatabase());
            source = 'disk';
        }
        const measured = measureDatabase(database);
        // 실제로 오가는 크기: 앱이 받는 형식으로 적은 크기와, 전송할 때 압축된 크기.
        let sent = null;
        let compressed = null;
        try {
            const buffer = encode ? encode(asReceived(database)) : null;
            if (buffer) {
                sent = buffer.length;
                compressed = (await gzip(buffer)).length;
            }
        } catch (error) {
            logger?.warn?.('[Bangju size] Could not measure the encoded size', error?.message || error);
        }
        // 앱이 시작할 때 안 쓰는 그림을 스스로 지우는 설정(nodeOnlyAutoCleanAssets). 앱 화면에는 보여 주는 곳이 없어서 여기서 읽기만 해 알려 준다.
        const autoCleanAssets = database.nodeOnlyAutoCleanAssets === true;
        return { measuredAt: new Date().toISOString(), source, sent, compressed, autoCleanAssets, ...measured };
    }

    app.get('/api/bangju/size', async (req, res) => {
        if (!await auth(req, res)) return;
        try {
            running ??= measure().finally(() => { running = null; });
            const result = await running;
            if (result.busy) return res.status(409).set('Cache-Control', 'no-store').json({ error: '지금은 다른 저장 작업 중이라 크기를 계산할 수 없습니다. 잠시 뒤에 다시 눌러 주세요.' });
            res.set('Cache-Control', 'no-store').json(result);
        } catch (error) {
            logger?.error?.('[Bangju size] Measuring failed', error);
            res.status(500).set('Cache-Control', 'no-store').json({ error: '크기를 계산하는 중에 오류가 났습니다.' });
        }
    });
}

module.exports = { registerBangjuSizeRoutes };
