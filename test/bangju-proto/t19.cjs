'use strict';
// 작은 표지(E2): 서버가 표지를 한 번만 줄여서 두고 내준다. 원본 그림은 그대로다.
// 줄이지 못하는 그림은 404로 답해서 화면이 원본으로 돌아가게 한다.
//   node t19.cjs <base> <data root>
const fs = require('node:fs');
const path = require('node:path');
const { client, hex } = require('./h.cjs');
const Vips = require(path.join(__dirname, '../../node_modules/wasm-vips'));
const { COVER_SIDE, PREVIEW_SIDE } = require('../../server/node/bangju/cover-routes.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const covers = path.join(root, 'bangju', 'covers');
const cached = () => (fs.existsSync(covers) ? fs.readdirSync(covers).filter(name => name.endsWith('.webp')) : []);
const cover = name => `/api/bangju/cover/${hex(name)}`;

(async () => {
    const vips = await Vips();
    const sizeOf = buffer => { const image = vips.Image.newFromBuffer(buffer); try { return { width: image.width, height: image.height }; } finally { image.delete(); } };
    // a tall cover the way cards have them: 1200 x 1600, noisy so that it is a few MB as PNG
    const picture = (width, height) => { const image = vips.Image.gaussnoise(width, height, { mean: 128, sigma: 60 }).cast('uchar'); try { return Buffer.from(image.writeToBuffer('.png')); } finally { image.delete(); } };
    const tall = picture(1200, 1600);
    const tiny = picture(200, 120);

    const api = await client(base).login();
    await api.readDb(); // (as the app does: a page takes the list before it saves anything, and one that has not may not save)
    await api.writeKey('assets/tall-cover.png', tall);
    await api.writeKey('assets/tiny-cover.png', tiny);
    await api.writeKey('assets/broken-cover.png', Buffer.from('89504e470d0a1a0a' + '00'.repeat(64), 'hex'));
    await api.writeKey('assets/notes.txt', Buffer.from('not a picture'));

    const guest = await api.image(cover('assets/tall-cover.png'), { signedIn: false });
    ok('a small cover is only given to a signed-in browser', guest.status === 401 && cached().length === 0, `status ${guest.status}`);

    const first = await api.image(cover('assets/tall-cover.png'));
    const dimensions = first.status === 200 ? sizeOf(first.buffer) : {};
    ok('a big cover comes back as a small WebP that keeps its shape', first.status === 200 && first.type === 'image/webp' && dimensions.height === COVER_SIDE && dimensions.width === COVER_SIDE * 3 / 4,
        `status ${first.status}, ${first.type}, ${dimensions.width}x${dimensions.height}`);
    ok('and is far lighter than the original', first.bytes > 1000 && first.bytes < tall.length / 4, `${first.bytes} bytes vs ${tall.length}`);
    ok('it is kept on disk, so it is made only once', cached().length === 1, cached().join(','));
    ok('the browser may keep it, like the app\'s own pictures', first.cache.includes('immutable') && first.etag.startsWith('"cover-'), `${first.cache} ${first.etag}`);
    const kept = fs.statSync(path.join(covers, cached()[0])).mtimeMs;
    const second = await api.image(cover('assets/tall-cover.png'));
    ok('asking again gives the same bytes from the kept file', second.status === 200 && second.buffer.equals(first.buffer) && fs.statSync(path.join(covers, cached()[0])).mtimeMs === kept);
    const unchanged = await api.image(cover('assets/tall-cover.png'), { etag: first.etag });
    ok('a browser that already has it is told so without the bytes', unchanged.status === 304 && unchanged.bytes === 0, `status ${unchanged.status}`);

    const original = await api.image(`/api/asset/${hex('assets/tall-cover.png')}`);
    ok('the original picture is untouched and still served by the app', original.status === 200 && original.buffer.equals(tall), `${original.bytes} bytes`);

    const small = await api.image(cover('assets/tiny-cover.png'));
    const smallSize = small.status === 200 ? sizeOf(small.buffer) : {};
    ok('a picture that is already small is not blown up', small.status === 200 && smallSize.width === 200 && smallSize.height === 120, `${smallSize.width}x${smallSize.height}`);

    const broken = await api.image(cover('assets/broken-cover.png'));
    const brokenOriginal = await api.image(`/api/asset/${hex('assets/broken-cover.png')}`);
    ok('a picture that cannot be read gets 404 (the screen then uses the original), and nothing is kept for it', broken.status === 404 && brokenOriginal.status === 200 && cached().length === 2, `status ${broken.status}, kept ${cached().length}`);
    const refused = await Promise.all([cover('assets/notes.txt'), cover('assets/missing.png'), cover('database/database.bin'), cover('assets/../database/database.bin'), '/api/bangju/cover/zz', cover('inlay/x.png')].map(url => api.image(url)));
    ok('only pictures under assets/ are answered', refused.every(answer => answer.status === 404), refused.map(answer => answer.status).join(','));

    // many cards at once: every request is answered, and each picture is made once
    const many = [];
    for (let at = 0; at < 6; at++) { await api.writeKey(`assets/many-${at}.png`, picture(900, 1200)); many.push(`assets/many-${at}.png`); }
    const burst = await Promise.all([...many, ...many].map(name => api.image(cover(name))));
    ok('twelve requests at once for six pictures: all answered, six files made', burst.every(answer => answer.status === 200 && answer.type === 'image/webp') && cached().length === 8, `${burst.map(answer => answer.status).join(',')} kept ${cached().length}`);

    // the picture is replaced under the same name: the small cover follows, and the old one is cleared away
    await new Promise(resolve => setTimeout(resolve, 1100));
    const wide = picture(1600, 800);
    await api.writeKey('assets/tall-cover.png', wide);
    const replaced = await api.image(cover('assets/tall-cover.png'));
    const replacedSize = replaced.status === 200 ? sizeOf(replaced.buffer) : {};
    ok('when the picture changes, a new small cover is made and the old file removed', replaced.status === 200 && replaced.etag !== first.etag && replacedSize.width === COVER_SIDE && replacedSize.height === COVER_SIDE / 2 && cached().length === 8,
        `${replacedSize.width}x${replacedSize.height}, etag ${first.etag} → ${replaced.etag}, kept ${cached().length}`);

    // the kept files are a cache: deleting them only means they are made again
    fs.rmSync(covers, { recursive: true, force: true });
    const remade = await api.image(cover('assets/tiny-cover.png'));
    ok('with the kept files deleted, a cover is simply made again', remade.status === 200 && remade.buffer.equals(small.buffer) && cached().length === 1);

    // the smaller size for previews of assets (lists and grids): ?side=256
    const preview = name => `${cover(name)}?side=${PREVIEW_SIDE}`;
    const keptBefore = cached().length;
    const little = await api.image(preview('assets/tall-cover.png'));
    const littleSize = little.status === 200 ? sizeOf(little.buffer) : {};
    const coverAgain = await api.image(cover('assets/tall-cover.png'));
    const coverAgainSize = coverAgain.status === 200 ? sizeOf(coverAgain.buffer) : {};
    ok('asked for the preview size, the same picture comes back smaller still (256 on its long side), lighter than the cover, under its own tag',
        PREVIEW_SIDE === 256 && little.status === 200 && little.type === 'image/webp' && littleSize.width === 256 && littleSize.height === 128 && coverAgain.status === 200 && coverAgainSize.width === COVER_SIDE
        && little.bytes < coverAgain.bytes && little.etag !== coverAgain.etag && little.cache.includes('immutable'), `${littleSize.width}x${littleSize.height} ${little.bytes} bytes vs ${coverAgain.bytes}; ${little.etag} / ${coverAgain.etag}`);
    ok('both sizes of one picture are kept side by side: making one does not clear the other away', cached().length === keptBefore + 2 && (await api.image(preview('assets/tall-cover.png'))).buffer.equals(little.buffer)
        && (await api.image(cover('assets/tall-cover.png'))).buffer.equals(coverAgain.buffer) && cached().length === keptBefore + 2, `kept ${keptBefore} → ${cached().length}`);
    const odd = await Promise.all(['?side=9999', '?side=0', '?side=abc', '?side=256.5', '?side='].map(query => api.image(`${cover('assets/tall-cover.png')}${query}`)));
    ok('a size that is not one of the two is answered with the cover size, and no file of another size is made', odd.every(answer => answer.status === 200 && answer.buffer.equals(coverAgain.buffer)) && cached().length === keptBefore + 2,
        odd.map(answer => `${answer.status}:${answer.bytes}`).join(','));
    const littleBroken = await api.image(preview('assets/broken-cover.png'));
    const littleGuest = await api.image(preview('assets/tall-cover.png'), { signedIn: false });
    ok('in the preview size too, a picture that cannot be read gets 404 and a browser that is not signed in gets nothing', littleBroken.status === 404 && littleGuest.status === 401, `${littleBroken.status} ${littleGuest.status}`);
    await new Promise(resolve => setTimeout(resolve, 1100));
    await api.writeKey('assets/tall-cover.png', picture(800, 800));
    const littleNew = await api.image(preview('assets/tall-cover.png'));
    const littleNewSize = littleNew.status === 200 ? sizeOf(littleNew.buffer) : {};
    ok('when the picture changes, the new preview replaces the old preview only (the cover of the old picture is cleared when the cover is next asked for)', littleNew.status === 200 && littleNewSize.width === 256 && littleNewSize.height === 256
        && littleNew.etag !== little.etag && cached().length === keptBefore + 2, `${littleNewSize.width}x${littleNewSize.height}, kept ${cached().length}`);

    const db = await api.readDb();
    ok('the save file and the bots are as they were', db.status === 200 && db.db.characters.length === 12);
})().catch(error => { console.log('TEST CRASHED', error); process.exitCode = 1; });
