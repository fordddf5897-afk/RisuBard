'use strict';
// 시험용 가짜 사이트: 그림과 봇 카드를 내준다. 누가 무엇을 얼마나 받아 갔는지 적어 둔다.
//   files: { '/길': { bytes, type?, cors?: true(다른 사이트의 화면이 읽어도 됨), range?: false(부분 받기를 안 함), to?: '/다른 길'(넘기기),
//                     wait?: (요청) => 밀리초(답을 늦춘다), refuse?: (요청) => true면 403, length?: false(크기를 안 알려 줌) } }
//   답은 64KB씩 조금씩 보낸다(받는 쪽이 중간에 그만 받는 것을 볼 수 있게). asked: [{ url, range, agent, sent, whole }]
const http = require('node:http');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function startPictureSite(port, files) {
    const asked = [];
    const server = http.createServer(async (req, res) => {
        const url = req.url;
        const file = files[url.split('?')[0]];
        const entry = { url, range: req.headers.range || '', agent: req.headers['user-agent'] || '', sent: 0, whole: file && file.bytes ? file.bytes.length : 0 };
        asked.push(entry);
        if (!file) { res.writeHead(404); res.end('no'); return; }
        if (file.wait) await sleep(file.wait(req));
        if (file.refuse && file.refuse(req)) { res.writeHead(403); res.end('no'); return; }
        if (file.to) { res.writeHead(302, { location: file.to }); res.end(); return; }
        const headers = { 'content-type': file.type || 'image/png' };
        if (file.cors) { headers['access-control-allow-origin'] = '*'; headers['access-control-expose-headers'] = 'content-length'; }
        let bytes = file.bytes;
        let status = 200;
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (range && file.range !== false) {
            const from = range[1] === '' ? Math.max(0, bytes.length - Number(range[2])) : Number(range[1]);
            const to = range[1] === '' || range[2] === '' ? bytes.length - 1 : Math.min(bytes.length - 1, Number(range[2]));
            headers['content-range'] = `bytes ${from}-${to}/${bytes.length}`;
            bytes = bytes.subarray(from, to + 1);
            status = 206;
        }
        if (file.length !== false) headers['content-length'] = String(bytes.length);
        res.writeHead(status, headers);
        let closed = false;
        res.on('close', () => { closed = true; });
        for (let at = 0; at < bytes.length && !closed; at += 65536) {
            const piece = bytes.subarray(at, at + 65536);
            if (!res.write(piece)) await new Promise(resolve => {
                const done = () => { res.off('drain', done); res.off('close', done); resolve(); };
                res.on('drain', done); res.on('close', done);
            });
            entry.sent += piece.length;
            await sleep(2);
        }
        if (!closed) res.end();
    });
    return new Promise(resolve => server.listen(Number(port), '127.0.0.1', () => resolve({
        asked,
        origin: `http://127.0.0.1:${port}`,
        close: () => new Promise(done => { server.closeAllConnections?.(); server.close(done); }),
    })));
}

// PNG의 조각들: [{ type, key(글 조각의 이름), length }]
function pngChunks(bytes) {
    const out = [];
    for (let at = 8; at + 12 <= bytes.length;) {
        const length = bytes.readUInt32BE(at);
        const type = bytes.toString('latin1', at + 4, at + 8);
        let key = '';
        if (type === 'tEXt') { const end = bytes.indexOf(0, at + 8); key = bytes.toString('latin1', at + 8, end); }
        out.push({ type, key, length, at });
        at += 12 + length;
    }
    return out;
}
// 글 조각 하나의 값
function pngText(bytes, key) {
    const chunk = pngChunks(bytes).find(one => one.type === 'tEXt' && one.key === key);
    return chunk ? bytes.toString('latin1', chunk.at + 8 + key.length + 1, chunk.at + 8 + chunk.length) : null;
}

module.exports = { startPictureSite, pngChunks, pngText };
