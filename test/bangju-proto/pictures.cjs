'use strict';
// 시험용 그림: 볼 때마다 같은 무늬를 만든다(seed가 다르면 다른 그림). 그리고 그림을 다루는 작은 도우미들.
const path = require('node:path');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
let ready = null;
const vips = () => (ready ??= Vips());

// a picture as raw RGB: smooth waves, a ramp and a disc whose place depends on the seed
function rawPattern(seed, width, height) {
    const data = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const u = x / width;
        const v = y / height;
        const disc = Math.hypot(u - (0.25 + 0.13 * seed) % 1, v - (0.7 - 0.11 * seed + 1) % 1) < 0.22;
        const at = (y * width + x) * 3;
        data[at] = Math.max(0, Math.min(255, Math.round(128 + 110 * Math.sin(u * Math.PI * (1.5 + seed)) * Math.cos(v * Math.PI * (2 + seed * 0.7)))));
        data[at + 1] = Math.max(0, Math.min(255, Math.round(128 + 100 * Math.sin((u * (1 + seed % 3) + v * 2) * Math.PI))));
        data[at + 2] = disc ? 235 : Math.round(30 + 170 * (seed % 2 ? v : 1 - u));
    }
    return data;
}
// encoded picture: format '.png' | '.jpg' | '.webp'; options are the encoder's (e.g. { Q: 50 })
async function pattern(seed, width, height, format = '.png', options = {}) {
    const library = await vips();
    const image = library.Image.newFromMemory(rawPattern(seed, width, height), width, height, 3, 'uchar');
    try { return Buffer.from(image.writeToBuffer(format, options)); } finally { image.delete(); }
}
// the picture squeezed to 32x32 RGB (what the page sends when a picture is dropped on it)
async function tiny(bytes) {
    const library = await vips();
    const image = library.Image.thumbnailBuffer(Buffer.from(bytes), 32, { height: 32, size: 'force' });
    const parts = [image];
    try {
        let flat = image;
        if (flat.hasAlpha()) { flat = flat.flatten({ background: [32, 35, 49] }); parts.push(flat); }
        const colour = flat.colourspace('srgb');
        parts.push(colour);
        const raw = colour.writeToMemory();
        const bands = colour.bands;
        const rgb = Buffer.alloc(32 * 32 * 3);
        for (let at = 0; at < 32 * 32; at++) { rgb[at * 3] = raw[at * bands]; rgb[at * 3 + 1] = raw[at * bands + 1]; rgb[at * 3 + 2] = raw[at * bands + 2]; }
        return rgb;
    } finally { for (const part of new Set(parts)) part.delete(); }
}
// a PNG with one more text chunk (a bot card keeps its card in a tEXt chunk named "chara" or "ccv3", as base64 of the JSON)
const CRC = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
const crc32 = bytes => { let c = 0xffffffff; for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function withText(png, key, text) {
    const body = Buffer.concat([Buffer.from(key, 'latin1'), Buffer.from([0]), Buffer.from(text, 'latin1')]);
    const chunk = Buffer.alloc(12 + body.length);
    chunk.writeUInt32BE(body.length, 0);
    chunk.write('tEXt', 4, 'latin1');
    body.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(Buffer.concat([Buffer.from('tEXt', 'latin1'), body])), 8 + body.length);
    return Buffer.concat([png.subarray(0, png.length - 12), chunk, png.subarray(png.length - 12)]);
}
const cardPng = (png, card, key = 'chara') => withText(png, key, Buffer.from(JSON.stringify(card), 'utf8').toString('base64'));

module.exports = { pattern, tiny, withText, cardPng };
