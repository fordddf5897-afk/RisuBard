'use strict';
// 목록·섬네일 내려받기(압축 파일 하나). 읽기만 하는지, 안에 무엇이 어떤 이름으로 들어 있는지.
//   - 그림/<이름 - Realm 아이디 - 커뮤 아이디>.jpg: 표지가 있는 봇(작게 줄인 그림). 줄일 수 없는 그림은 원본 그대로. 표지가 없는 봇은 같은 이름의 .txt
//   - 만든 사람이 없으면 "이름 - 추가한 날짜", 같은 이름이 겹치면 (2), 파일 이름에 못 쓰는 글자는 빠짐
//   - 목록.csv / 목록.xlsx / 목록.html: 한 줄에 봇 하나, 태그는 전부(목록이 앞의 8개만 갖고 있어도), 그림 파일 이름이 같이
//   - 고른 봇만, 쓰는 봇 목록도, 받는 동안 저장된 것은 하나도 안 바뀌는지
// 사용: BANGJU_ARCHIVE_SETTLE=now node t24.cjs <base> <root>   (seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const fflate = require('fflate');
const { client, serverHash } = require('./h.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(200); } };
// every file under a folder with its checksum: to see that a download changes nothing
function snapshot(folder) {
    const seen = {};
    const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else seen[path.relative(folder, full)] = crypto.createHash('sha1').update(fs.readFileSync(full)).digest('hex'); } };
    if (fs.existsSync(folder)) walk(folder);
    return seen;
}
(async () => {
    const vips = await Vips();
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const sizeOf = buffer => { const image = vips.Image.newFromBuffer(Buffer.from(buffer)); try { return { width: image.width, height: image.height }; } finally { image.delete(); } };
    const tab = await client(base).login();
    await tab.readDb(); // (as the app does: a page takes the list before it saves anything, and one that has not may not save)
    // seed2 gives every third bot a cover that is not a real picture. Bot 0003 and Bot 0006 get real ones; Bot 0009 keeps the unreadable one.
    await tab.writeKey('assets/bot3.png', picture(900, 1200));
    await tab.writeKey('assets/bot6.png', picture(640, 640));
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const many = Array.from({ length: 9 }, (_, n) => `태그${n + 1}`);
    await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0003')}/tags`, value: [...many, '끝 태그'] },
        { op: 'add', path: `/characters/${at('Bot 0003')}/extentions`, value: { bangjuMakers: { community: 'gil/dong', realm: 'kim:R' } } },
        { op: 'add', path: `/characters/${at('Bot 0006')}/extentions`, value: { bangjuMakers: { realm: 'kimR' } } },
        { op: 'add', path: `/characters/${at('Bot 0001')}/creation_date`, value: Date.UTC(2026, 2, 14, 3) },
        { op: 'replace', path: `/characters/${at('Bot 0002')}/name`, value: 'Bot 0001' },
        { op: 'add', path: `/characters/${at('Bot 0002')}/creation_date`, value: Date.UTC(2026, 2, 14, 3) },
        { op: 'add', path: `/characters/${at('Bot 0005')}/extentions`, value: { bangjuMakers: { community: '쓰는봇커뮤' } } },
    ], serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    // Bot 0003, Bot 0006 and Bot 0009 have a cover; Bot 0001, the bot renamed to "Bot 0001" and Bot 0004 have none
    const first = list.active.slice(0, 9).map(c => c.id);
    await tab.post('/api/bangju/archive/move', { ids: [first[0], first[1], first[2], first[3], first[5], first[8]], direction: 'archive' });
    list = (await tab.get('/api/bangju/archive')).json;
    await until(async () => { const got = (await tab.get('/api/bangju/archive/twins')).json; return got.pending === 0 ? got : null; });
    const download = async body => {
        const response = await fetch(`${base}/api/bangju/archive/catalog`, { method: 'POST', headers: tab.signed({ 'content-type': 'application/json' }), body: JSON.stringify(body) });
        const bytes = new Uint8Array(await response.arrayBuffer());
        return { status: response.status, type: response.headers.get('content-type'), name: response.headers.get('content-disposition'), files: response.status === 200 ? fflate.unzipSync(bytes) : {}, text: response.status === 200 ? '' : Buffer.from(bytes).toString() };
    };
    const before = { archive: snapshot(path.join(root, 'risubard/bangju-archive')), characters: snapshot(path.join(root, 'characters')), settings: snapshot(path.join(root, 'settings')) };
    const got = await download({ tab: 'archived' });
    const names = Object.keys(got.files).sort();
    ok('the download is one zip with a picture folder, three lists and a note', got.status === 200 && got.type === 'application/zip' && /attachment; filename="bangju-archived-\d{4}-\d\d-\d\d\.zip"/.test(got.name || '')
        && ['목록.csv', '목록.html', '목록.xlsx', '읽어 보세요.txt'].every(name => names.includes(name)) && names.filter(name => name.startsWith('그림/')).length === 6, `${got.status} ${got.name} / ${names.join(' | ')}`);
    const jpeg = got.files['그림/Bot 0003 - kim R - gil dong.jpg'];
    const small = jpeg ? sizeOf(jpeg) : {};
    ok('a bot with a cover gets a small JPEG named "이름 - Realm 아이디 - 커뮤 아이디"; characters a file name cannot hold are left out', names.includes('그림/Bot 0006 - kimR.jpg')
        && jpeg && jpeg[0] === 0xff && jpeg[1] === 0xd8 && small.height === 320 && small.width === 240 && jpeg.length < 60000, `${names.filter(name => name.endsWith('.jpg')).join(' | ')} ${small.width}x${small.height} ${jpeg?.length}`);
    const asIs = names.find(name => /^그림\/Bot 0009( - \d{4}-\d\d-\d\d)?\.png$/.test(name));
    ok('a cover that cannot be made small goes in as it is', Boolean(asIs) && Buffer.from(got.files[asIs]).subarray(0, 4).toString('hex') === '89504e47', String(asIs));
    ok('a bot without makers is named by the day it was added; the same name twice gets (2); no cover → a text file instead', names.includes('그림/Bot 0001 - 2026-03-14.txt') && names.includes('그림/Bot 0001 - 2026-03-14 (2).txt')
        && names.some(name => /^그림\/Bot 0004( - \d{4}-\d\d-\d\d)?\.txt$/.test(name)), names.filter(name => name.endsWith('.txt')).join(' | '));
    const note = fflate.strFromU8(got.files['그림/Bot 0001 - 2026-03-14.txt']);
    ok('the text file says who the bot is', note.includes('이름: Bot 0001') && note.includes('추가한 날짜: 2026-03-14') && note.includes('설명 앞부분:'), note.slice(0, 120).replace(/\s+/g, ' '));
    const lines = fflate.strFromU8(got.files['목록.csv']).split('\r\n').filter(Boolean);
    const row3 = lines.find(line => line.startsWith('"Bot 0003"')) || '';
    ok('the list has a line per bot with every tag (not only the first eight) and the picture\'s file name', lines.length === 7 && lines[0].startsWith('"이름","Realm 아이디","커뮤 아이디","카드의 제작자","폴더","태그","토큰(대략)"')
        && row3.includes('"kim:R","gil/dong"') && row3.includes('태그9, 끝 태그') && row3.includes('"Bot 0003 - kim R - gil dong.jpg"') && lines[0].includes('"추가한 날짜","수정 날짜"') && lines[0].includes('"보관한 날짜"'),
        `${lines.length} / ${lines[0].slice(0, 90)} / ${row3.slice(0, 200)}`);
    const sheet = fflate.strFromU8(fflate.unzipSync(got.files['목록.xlsx'])['xl/worksheets/sheet1.xml']);
    ok('the Excel file holds the same table', (sheet.match(/<row /g) || []).length === 7 && sheet.includes('Bot 0003 - kim R - gil dong.jpg') && sheet.includes('frozen'));
    const page = fflate.strFromU8(got.files['목록.html']);
    ok('the page for offline use carries the table and points at the pictures beside it', page.includes('"그림/Bot 0003 - kim R - gil dong.jpg"') && page.includes('"그림/Bot 0001 - 2026-03-14.txt"') && page.includes('id="find"') && !/https?:\/\//.test(page), String(page.length));
    const after = { archive: snapshot(path.join(root, 'risubard/bangju-archive')), characters: snapshot(path.join(root, 'characters')), settings: snapshot(path.join(root, 'settings')) };
    ok('nothing that is stored changed (the archive, the bots in use, the settings)', JSON.stringify(after) === JSON.stringify(before));

    const some = await download({ tab: 'archived', ids: [list.archived.find(c => c.name === 'Bot 0006').id] });
    ok('with ids only those bots are packed', Object.keys(some.files).filter(name => name.startsWith('그림/')).join() === '그림/Bot 0006 - kimR.jpg' && fflate.strFromU8(some.files['목록.csv']).split('\r\n').filter(Boolean).length === 2);
    const inUse = await download({ tab: 'active' });
    const useLines = fflate.strFromU8(inUse.files['목록.csv']).split('\r\n').filter(Boolean);
    ok('the bots in use can be downloaded the same way (no "보관한 날짜" column there)', inUse.status === 200 && /bangju-active-/.test(inUse.name) && useLines.length === list.active.length + 1 && !useLines[0].includes('보관한 날짜')
        && useLines.some(line => line.startsWith('"Bot 0005"') && line.includes('"쓰는봇커뮤"')) && Object.keys(inUse.files).some(name => name.startsWith('그림/Bot 0005 - 쓰는봇커뮤.')), `${inUse.status} ${useLines.length} / ${useLines[0].slice(0, 60)}`);
    const none = await download({ tab: 'archived', ids: ['no-such-bot'] });
    const signedOut = await fetch(`${base}/api/bangju/archive/catalog`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    ok('nothing to pack is refused, and so is a request without a login', none.status === 400 && signedOut.status >= 400 && signedOut.status < 500, `${none.status} ${signedOut.status}`);
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
