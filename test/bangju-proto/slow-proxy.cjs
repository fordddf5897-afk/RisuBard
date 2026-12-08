'use strict';
// 시험용: 느린 선. 서버 앞에 서서 모든 요청을 그대로 넘기되, 저장 자료를 읽는 답(GET /api/read)만 천천히 내준다.
//   startSlowProxy(port, target, { bytesPerSecond }) → { origin, close(), slowed: 느리게 내준 답의 수 }
// 서버에는 압축하지 말고 달라고 해서(받는 양이 실제 크기와 같게), 조각을 조금씩 나눠 보낸다.
const http = require('node:http');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function startSlowProxy(port, target, { bytesPerSecond = 1024 * 1024 } = {}) {
    const to = new URL(target);
    const state = { slowed: 0 };
    // 서버로 낸 요청들: 브라우저 쪽이 끊기면 같이 끊는다(끝나지 않는 알림 연결이 남아 시험이 끝나지 않는 일이 없게).
    const open = new Set();
    const server = http.createServer((req, res) => {
        const slow = req.method === 'GET' && req.url.split('?')[0] === '/api/read';
        const headers = { ...req.headers, host: to.host };
        // 느리게 내줄 답은 압축 없이, 그리고 "바뀌지 않았다"는 짧은 답이 아니라 늘 통째로 받는다(브라우저가 지난번 것을 다시 쓰면
        // 받는 것이 없어서 볼 것이 없다: 실제로는 그 덕에 빨리 켜지는 것이고, 여기서는 받는 동안의 화면을 보려는 것이다).
        if (slow) { headers['accept-encoding'] = 'identity'; delete headers['if-none-match']; }
        const upstream = http.request({ hostname: to.hostname, port: to.port, path: req.url, method: req.method, headers }, async answer => {
            if (!slow) { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); return; }
            state.slowed += 1;
            const kept = { ...answer.headers };
            delete kept['content-length'];
            delete kept.etag;
            kept['cache-control'] = 'no-store';
            res.writeHead(answer.statusCode, kept);
            const piece = Math.max(1024, Math.floor(bytesPerSecond / 10));
            let closed = false;
            res.on('close', () => { closed = true; answer.destroy(); });
            for await (const chunk of answer) {
                for (let at = 0; at < chunk.length && !closed; at += piece) {
                    res.write(chunk.subarray(at, at + piece));
                    await sleep(100);
                }
                if (closed) break;
            }
            if (!closed) res.end();
        });
        open.add(upstream);
        upstream.on('close', () => open.delete(upstream));
        upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
        res.on('close', () => upstream.destroy());
        req.pipe(upstream);
    });
    return new Promise(resolve => server.listen(Number(port), '127.0.0.1', () => resolve({
        origin: `http://127.0.0.1:${port}`,
        get slowed() { return state.slowed; },
        close: () => new Promise(done => { for (const request of open) request.destroy(); server.closeAllConnections?.(); server.close(done); }),
    })));
}

module.exports = { startSlowProxy };
