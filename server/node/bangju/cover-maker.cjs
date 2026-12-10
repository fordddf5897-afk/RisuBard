'use strict';

// 방주: 작은 그림을 줄이는 별도 프로그램(자식 프로세스). 서버(cover-routes.cjs)가 필요할 때 띄우고, 한동안 일이 없으면 닫는다.
// 서버 안에서 줄이면 그림 한 장을 줄이는 동안 서버가 다른 요청에 답하지 못한다. 그래서 따로 띄운다.
// 줄이는 방법은 서버가 직접 줄일 때와 글자 하나까지 같다(같은 wasm-vips, 같은 설정). 서버와 같은 방식으로 도는 Node 프로그램이라
// 서버에서 되는 곳이면 여기서도 된다.
//   받는 것: { id, source(원본 그림의 바이트), side, quality }      보내는 것: { id, small } 또는 { id, error }
//   처음에 그림 도구를 다 읽으면 { ready: true }를 보낸다(못 읽으면 { ready: false, error }).
// 원본 그림은 받은 바이트로만 읽는다. 파일을 쓰는 일은 서버가 한다.

const Vips = require('wasm-vips');

let library = null;

// 서버가 사라지면 같이 끝낸다.
process.on('disconnect', () => process.exit(0));

process.on('message', ({ id, source, side, quality }) => {
    try {
        const image = library.Image.thumbnailBuffer(source, side, { height: side, size: 'down' });
        let made;
        try { made = image.writeToBuffer('.webp', { Q: quality }); } finally { image.delete(); }
        process.send({ id, small: Buffer.from(made) });
    } catch (error) {
        process.send({ id, error: String(error?.message || error) });
    }
});

(async () => {
    try {
        library = await Vips();
        // 줄인 결과를 기억해 두지 않는다(같은 그림을 다시 줄일 일이 없고, 메모리만 차지한다).
        try { library.Cache.max(0); } catch { /* 이 판에 없으면 그대로 둔다 */ }
        process.send({ ready: true });
    } catch (error) {
        try { process.send({ ready: false, error: String(error?.message || error) }); } catch { /* 서버가 이미 없다 */ }
        process.exit(1);
    }
})();
