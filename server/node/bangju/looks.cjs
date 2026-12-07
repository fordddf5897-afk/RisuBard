'use strict';
// 방주: 그림 지문 — 표지가 같은(비슷한) 봇을 찾는 데 쓴다. 계산만 한다.
// 32x32로 줄인 그림(RGB, 3072바이트)에서 밝기만 본다. 가로 9칸 x 세로 8칸으로 평균을 내어 "오른쪽 칸보다 밝은가"를 64비트,
// 가로 8칸 x 세로 9칸으로 평균을 내어 "아래 칸보다 밝은가"를 64비트 적는다(모두 128비트).
// 같은 그림이면 크기나 압축, 파일 형식이 달라도 거의 같은 값이 나온다. 잘라 낸 그림이나 색만 비슷한 그림은 다르게 나온다.
const SIDE = 32;
const BYTES = SIDE * SIDE * 3;
const VERSION = 1;

function brightness(pixels) {
    const out = new Float64Array(SIDE * SIDE);
    for (let at = 0; at < SIDE * SIDE; at++) out[at] = 0.299 * pixels[at * 3] + 0.587 * pixels[at * 3 + 1] + 0.114 * pixels[at * 3 + 2];
    return out;
}
// the picture as columns x rows of averaged boxes
function boxes(light, columns, rows) {
    const out = new Float64Array(columns * rows);
    for (let row = 0; row < rows; row++) {
        const top = Math.floor(row * SIDE / rows);
        const bottom = Math.max(top + 1, Math.floor((row + 1) * SIDE / rows));
        for (let column = 0; column < columns; column++) {
            const left = Math.floor(column * SIDE / columns);
            const right = Math.max(left + 1, Math.floor((column + 1) * SIDE / columns));
            let sum = 0;
            for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) sum += light[y * SIDE + x];
            out[row * columns + column] = sum / ((bottom - top) * (right - left));
        }
    }
    return out;
}
// pixels: 32x32 RGB bytes -> 32 hex characters (128 bits)
function hashOf(pixels) {
    if (!pixels || pixels.length !== BYTES) throw new Error('A 32x32 RGB picture is needed');
    const light = brightness(pixels);
    const bits = [];
    const wide = boxes(light, 9, 8);
    for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) bits.push(wide[row * 9 + column] > wide[row * 9 + column + 1] ? 1 : 0);
    const tall = boxes(light, 8, 9);
    for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) bits.push(tall[row * 8 + column] > tall[(row + 1) * 8 + column] ? 1 : 0);
    let hex = '';
    for (let at = 0; at < bits.length; at += 4) hex += ((bits[at] << 3) | (bits[at + 1] << 2) | (bits[at + 2] << 1) | bits[at + 3]).toString(16);
    return hex;
}
const ONES = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
// how many of the 128 bits differ (0 = the same picture, about 64 = unrelated pictures)
function distance(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== 32 || b.length !== 32) return 128;
    let differ = 0;
    for (let at = 0; at < 32; at++) differ += ONES[parseInt(a[at], 16) ^ parseInt(b[at], 16)] ?? 4;
    return differ;
}

module.exports = { SIDE, BYTES, VERSION, hashOf, distance };
