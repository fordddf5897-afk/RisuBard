'use strict';
// (도우미) 시험용 가짜 구글 번역. 진짜 구글에는 시험 환경에서 닿지 않는다.
//   /translate_a/single?...&q=<글>  →  [[["번역:<글>", "<글>"]], null, "en"]   (글에 "실패"가 들어 있으면 500)
// 받은 요청(글, 받는 언어)을 적어 둔다: 서버가 이름만 보내는지 볼 수 있게.
const http = require('node:http');
function startGoogleStub(port) {
    const seen = [];
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://stub');
        const text = url.searchParams.get('q') || '';
        seen.push({ path: url.pathname, q: text, tl: url.searchParams.get('tl'), sl: url.searchParams.get('sl') });
        if (url.pathname !== '/translate_a/single' || text.includes('실패')) { res.writeHead(500).end('no'); return; }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([[[`번역:${text}`, text, null, null, 1]], null, 'en']));
    });
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolve({ seen, close: () => new Promise(done => server.close(done)) }));
    });
}
module.exports = { startGoogleStub };
