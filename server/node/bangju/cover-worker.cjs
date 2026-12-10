'use strict';

// 방주: 작은 그림을 줄이는 일꾼. 서버의 본 흐름과 따로 돈다(worker thread).
// 그림 한 장을 줄이는 동안에도 서버가 저장, 화면 전환 같은 다른 요청에 바로 답하게 하려는 것이다.
// 받는 것: { id, source(Uint8Array), side, quality }   보내는 것: { id, small(Uint8Array) } 또는 { id, error }
// 원본 그림은 읽기만 한다. 파일을 쓰는 일은 서버 쪽(cover-routes.cjs)이 한다.

const { parentPort } = require('node:worker_threads');
const Vips = require('wasm-vips');

let library = null;

parentPort.on('message', async ({ id, source, side, quality }) => {
    try {
        if (!library) {
            library = await Vips();
            // 줄인 결과를 기억해 두지 않는다(같은 그림을 다시 줄일 일이 없고, 메모리만 차지한다).
            try { library.Cache.max(0); } catch { /* 이 판에 없으면 그대로 둔다 */ }
        }
        const image = library.Image.thumbnailBuffer(source, side, { height: side, size: 'down' });
        let made;
        try { made = image.writeToBuffer('.webp', { Q: quality }); } finally { image.delete(); }
        const small = new Uint8Array(made);
        parentPort.postMessage({ id, small }, [small.buffer]);
    } catch (error) {
        parentPort.postMessage({ id, error: String(error?.message || error) });
    }
});
