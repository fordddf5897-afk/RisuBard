'use strict';
// 주소의 그림 받아 오기(look/fetch)가 큰 봇 카드에서 빨리 끝나는지(서버).
//   봇 카드(PNG)는 그림 뒤에 에셋과 카드 글이 붙어 수십 MB가 되기도 한다. 견주는 데는 그림과 카드 글만 있으면 된다.
//   - 큰 카드: 그림이 끝나는 곳까지만 받고 그만 받는지(가짜 사이트가 실제로 보낸 양으로 본다), 파일의 끝부분에서 카드 글만 따로 받아 붙이는지,
//     그렇게 돌려준 것이 그림 + 카드 글만 든 작은 PNG인지(에셋 없음), 그 그림과 글이 원래 것과 같은지
//   - 부분 받기를 안 하는 사이트: 그림만 돌려주고 그렇게 알리는지 / 크기를 안 알려 주는 사이트
//   - 작은 카드, 그냥 그림, 뒤에 붙은 것이 작은 큰 그림: 통째로 그대로
//   - 그림 자체가 25MB를 넘으면 거절
// 사용: BANGJU_ARCHIVE_SETTLE=now BANGJU_LOOK_FETCH_LOCAL=1 node t28.cjs <base> <root> [가짜 사이트 포트]
const crypto = require('node:crypto');
const { client } = require('./h.cjs');
const { pattern, withText, cardPng } = require('./pictures.cjs');
const { startPictureSite, pngChunks, pngText } = require('./picture-site.cjs');
const [base, , sitePort = '7994'] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const MB = 1024 * 1024;
// 압축되지 않는 글(에셋 흉내): base64 글자들
const filler = bytes => crypto.randomBytes(Math.ceil(bytes * 3 / 4)).toString('base64').slice(0, bytes);

(async () => {
    const tab = await client(base).login();
    const picture = await pattern(1, 600, 800);
    const card = { spec: 'chara_card_v3', spec_version: '3.0', data: { name: '큰 카드', description: '에셋이 많이 든 카드의 글 '.repeat(400), first_mes: '안녕' } };
    const cardText = Buffer.from(JSON.stringify(card), 'utf8').toString('base64');
    // 앱이 내보내는 순서 그대로: 그림 → 에셋들 → 카드 글 → 끝
    let big = picture;
    for (let n = 1; n <= 3; n++) big = withText(big, `chara-ext-asset_:${n}`, filler(3 * MB));
    big = withText(big, 'ccv3', cardText);
    // 다른 프로그램이 쓰는 모양: chara와 ccv3가 둘 다 있는 것
    let both = picture;
    for (let n = 1; n <= 3; n++) both = withText(both, `chara-ext-asset_:${n}`, filler(3 * MB));
    both = withText(withText(both, 'chara', cardText), 'ccv3', cardText);
    // 에셋만 있고 카드 글은 끝부분(6MB)보다 앞에 있는 것: 글을 찾지 못해야 한다(틀린 것을 붙이면 안 된다)
    let far = withText(picture, 'ccv3', cardText);
    for (let n = 1; n <= 3; n++) far = withText(far, `chara-ext-asset_:${n}`, filler(3 * MB));
    // 카드 글이 긴 것(2MB): 끝부분 1MB에는 다 들어 있지 않고 6MB에는 들어 있다
    const longText = filler(2 * MB);
    let long = picture;
    for (let n = 1; n <= 3; n++) long = withText(long, `chara-ext-asset_:${n}`, filler(3 * MB));
    long = withText(long, 'ccv3', longText);
    // 카드가 아닌 그냥 큰 그림(6MB 넘음): 자를 것이 없다
    const plain = await (async () => {
        const Vips = require('../../node_modules/wasm-vips');
        const library = await Vips();
        const side = 1500;
        const image = library.Image.newFromMemory(crypto.randomBytes(side * side * 3), side, side, 3, 'uchar');
        try { return Buffer.from(image.writeToBuffer('.png', { compression: 0 })); } finally { image.delete(); }
    })();
    const small = cardPng(await pattern(2, 300, 300), card.data, 'chara');
    const jpg = await pattern(3, 400, 400, '.jpg');
    // 그림 자체가 아주 큰 것(잡음 그림은 압축되지 않는다)
    const noise = await (async () => {
        const Vips = require('../../node_modules/wasm-vips');
        const library = await Vips();
        const side = 3100;
        const image = library.Image.newFromMemory(crypto.randomBytes(side * side * 3), side, side, 3, 'uchar');
        try { return Buffer.from(image.writeToBuffer('.png', { compression: 0 })); } finally { image.delete(); }
    })();
    const site = await startPictureSite(sitePort, {
        '/big.png': { bytes: big },
        '/both.png': { bytes: both },
        '/far.png': { bytes: far },
        '/long.png': { bytes: long },
        '/plain.png': { bytes: plain },
        '/noted.png': { bytes: withText(plain, 'Software', 'a drawing program') },
        '/norange.png': { bytes: big, range: false },
        '/nolength.png': { bytes: big, length: false },
        '/small.png': { bytes: small },
        '/plain.jpg': { bytes: jpg, type: 'image/jpeg' },
        '/noise.png': { bytes: noise },
        '/moved.png': { to: '/big.png' },
    });
    const fetched = async name => {
        site.asked.length = 0;
        const started = Date.now();
        const r = await fetch(`${base}/api/bangju/archive/look/fetch`, { method: 'POST', headers: tab.signed({ 'content-type': 'application/json' }), body: JSON.stringify({ url: `${site.origin}/${name}` }) });
        const bytes = Buffer.from(await r.arrayBuffer());
        return { status: r.status, bytes, cut: r.headers.get('x-picture-cut'), text: r.headers.get('x-picture-text'), total: Number(r.headers.get('x-picture-total') || 0), took: Date.now() - started,
            error: r.ok ? '' : (() => { try { return JSON.parse(bytes.toString('utf8')).error; } catch { return ''; } })(), asked: site.asked.map(one => ({ ...one })) };
    };
    // the chunks that matter, in order (what the encoder puts before the picture data, such as pHYs, is left out; a run of IDAT counts once)
    const kinds = bytes => pngChunks(bytes).map(one => one.type === 'tEXt' ? `tEXt:${one.key}` : one.type).filter(one => /^(IHDR|IDAT|IEND|tEXt:.*)$/.test(one)).filter((one, at, all) => one !== 'IDAT' || all[at - 1] !== 'IDAT').join(' ');
    const pictureOf = bytes => { const chunks = pngChunks(bytes); const last = chunks.filter(one => one.type === 'IDAT').pop(); return bytes.subarray(0, last.at + 12 + last.length); };
    const samePicture = bytes => pictureOf(bytes).equals(pictureOf(picture));

    const one = await fetched('big.png');
    const first = one.asked[0] || {};
    const second = one.asked[1] || {};
    ok('a big card: the download stops once the picture is in (the site sent a small part of the file, not all of it)', one.status === 200 && big.length > 9 * MB && first.range === '' && first.sent < 2 * MB,
        `status ${one.status}, file ${(big.length / MB).toFixed(1)}MB, first request sent ${(first.sent / MB).toFixed(2)}MB`);
    ok('then only the end of the file is asked for (the last 1MB), to get the card text', one.asked.length === 2 && second.range === `bytes=-${MB}` && second.sent <= MB, `${one.asked.length} requests, range "${second.range}", sent ${(second.sent / MB).toFixed(2)}MB`);
    ok('what comes back is a small PNG with the picture and the card text and no assets, marked as cut, with the size of the whole file', one.cut === '1' && one.text === '1' && one.total === big.length
        && kinds(one.bytes) === 'IHDR IDAT tEXt:ccv3 IEND' && one.bytes.length < picture.length + cardText.length + 200, `${kinds(one.bytes)} / ${one.bytes.length} bytes of ${big.length} / cut ${one.cut} text ${one.text} total ${one.total}`);
    ok('the picture and the card text are the very ones in the file', samePicture(one.bytes) && pngText(one.bytes, 'ccv3') === cardText);

    const two = await fetched('both.png');
    ok('a card that has both "chara" and "ccv3" at its end: both are kept', two.status === 200 && kinds(two.bytes) === 'IHDR IDAT tEXt:ccv3 tEXt:chara IEND' && pngText(two.bytes, 'chara') === cardText && pngText(two.bytes, 'ccv3') === cardText, kinds(two.bytes));

    const three = await fetched('far.png');
    ok('card text that is not within the end part (1MB, then 6MB) is not found: the picture alone comes back, said so (nothing is made up)', three.status === 200 && three.cut === '1' && three.text === '0' && kinds(three.bytes) === 'IHDR IDAT IEND' && samePicture(three.bytes)
        && three.asked.map(a => a.range).join(' ') === ` bytes=-${MB} bytes=-${6 * MB}`, `${kinds(three.bytes)} / cut ${three.cut} text ${three.text} / ${three.asked.map(a => a.range).join(' ')}`);
    const long1 = await fetched('long.png');
    ok('a long card text (2MB): not whole in the last 1MB, so the last 6MB is asked for, and it is found', long1.status === 200 && long1.text === '1' && pngText(long1.bytes, 'ccv3') === longText
        && long1.asked.map(a => a.range).join(' ') === ` bytes=-${MB} bytes=-${6 * MB}`, `${kinds(long1.bytes)} / ${long1.asked.map(a => a.range).join(' ')}`);
    const plain1 = await fetched('plain.png');
    ok('a big picture that is no card (nothing after the picture) comes whole in one download, untouched', plain.length > 6 * MB && plain1.status === 200 && plain1.cut === null && plain1.bytes.equals(plain) && plain1.asked.length === 1,
        `${(plain.length / MB).toFixed(1)}MB, cut ${plain1.cut}, ${plain1.asked.length} request(s)`);

    const noted = await fetched('noted.png');
    ok('a big picture with only a little after it (a note, no assets) also comes whole in one download', noted.status === 200 && noted.cut === null && noted.asked.length === 1 && noted.bytes.length === plain.length + 12 + 'Software'.length + 1 + 'a drawing program'.length,
        `cut ${noted.cut}, ${noted.asked.length} request(s)`);
    const four = await fetched('norange.png');
    ok('a site that does not give parts of a file: the picture alone, and the second download is dropped at once', four.status === 200 && four.cut === '1' && four.text === '0' && kinds(four.bytes) === 'IHDR IDAT IEND'
        && four.asked.length === 2 && four.asked[1].sent < 2 * MB, `${kinds(four.bytes)} / second sent ${((four.asked[1] || {}).sent / MB).toFixed(2)}MB`);

    const five = await fetched('nolength.png');
    ok('a site that does not say how big the file is: still cut (once 2MB more than the picture has come)', five.status === 200 && five.cut === '1' && samePicture(five.bytes) && five.asked[0].sent < 4 * MB && five.total === 0,
        `first sent ${(five.asked[0].sent / MB).toFixed(2)}MB, cut ${five.cut}, text ${five.text}`);

    const six = await fetched('small.png');
    ok('a small card comes whole, untouched', six.status === 200 && six.cut === null && six.bytes.equals(small) && six.asked.length === 1);
    const seven = await fetched('plain.jpg');
    ok('a picture that is no PNG comes whole, untouched', seven.status === 200 && seven.cut === null && seven.bytes.equals(jpg));
    const eight = await fetched('moved.png');
    ok('a big card behind a redirect: the same', eight.status === 200 && eight.cut === '1' && eight.text === '1' && kinds(eight.bytes) === 'IHDR IDAT tEXt:ccv3 IEND', `${kinds(eight.bytes)} / ${eight.asked.map(a => a.url).join(' ')}`);
    const nine = await fetched('noise.png');
    ok('a picture that is itself more than 25MB is refused, and the download is dropped', noise.length > 25 * MB && nine.status === 413 && nine.error === 'BANGJU_LOOK_TOO_BIG', `${(noise.length / MB).toFixed(1)}MB → ${nine.status} ${nine.error}`);
    ok('none of this took long', [one, two, three, long1, plain1, four, five, six, seven, eight].every(got => got.took < 8000), [one, two, three, long1, plain1, four, five, six, seven, eight].map(got => got.took).join(' '));
    await site.close();
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
