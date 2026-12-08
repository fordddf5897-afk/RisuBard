'use strict';
// 그림·카드로 봇 찾기(서버). 읽기만 하는지, 그리고:
//   - 같은 그림이면 크기·압축·형식이 달라도 그 봇이 맨 앞에 가깝게 나오고, 다른 그림의 봇은 멀게 나오는지
//   - 표지 지문을 처음 한 번 만들어 두는지(pending → 0, bangju/covers/looks.json), 읽을 수 없는 표지는 빠지는지
//   - 봇 카드의 글 지문으로 내용이 같은·비슷한 봇을 찾는지, 이름이 같은 봇을 알려 주는지
// 사용: BANGJU_ARCHIVE_SETTLE=now node t25.cjs <base> <root>   (seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const { client, serverHash } = require('./h.cjs');
const { pattern, tiny } = require('./pictures.cjs');
const { signature, promptText } = require('../../server/node/bangju/measure.cjs');
const looks = require('../../server/node/bangju/looks.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 30000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(200); } };
const textOf = (seed, words) => Array.from({ length: words }, (_, k) => `${seed}${(k * 7919 + 13) % 100003}`).join(' ');
function snapshot(folder) {
    const seen = {};
    const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else seen[path.relative(folder, full)] = crypto.createHash('sha1').update(fs.readFileSync(full)).digest('hex'); } };
    if (fs.existsSync(folder)) walk(folder);
    return seen;
}
(async () => {
    let tab = await client(base).login();
    const read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    await tab.writeKey('assets/bot3.png', await pattern(1, 600, 800));
    await tab.writeKey('assets/bot6.png', await pattern(2, 500, 500));
    await tab.patchDb([
        { op: 'replace', path: `/characters/${at('Bot 0004')}/desc`, value: textOf('넷째', 700) },
        { op: 'replace', path: `/characters/${at('Bot 0005')}/desc`, value: textOf('다섯째', 700) },
    ], serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    const activeId = name => list.active.find(c => c.name === name).id;
    // Bot 0003 (cover: picture 1) and Bot 0004 are kept; Bot 0006 (picture 2), Bot 0009 and Bot 0012 (covers that are no pictures) stay in use
    await tab.post('/api/bangju/archive/move', { ids: [activeId('Bot 0003'), activeId('Bot 0004')], direction: 'archive' });
    tab = await client(base).login();
    list = (await tab.get('/api/bangju/archive')).json;
    const keptId = name => list.archived.find(c => c.name === name).id;
    await until(async () => (await tab.get('/api/bangju/archive/twins')).json.pending === 0);
    const before = { archive: snapshot(path.join(root, 'risubard/bangju-archive')), characters: snapshot(path.join(root, 'characters')), settings: snapshot(path.join(root, 'settings')) };
    const look = async body => {
        // prints of covers are made a few seconds at a time: ask again until none is left
        for (let turn = 0; turn < 60; turn++) { const answer = await tab.post('/api/bangju/archive/look', body); if (answer.status !== 200 || !answer.json.pending) return answer; await sleep(200); }
        return null;
    };
    // the same picture as Bot 0003's cover, but small and as a JPEG of low quality
    const sameSmall = await tiny(await pattern(1, 150, 200, '.jpg', { Q: 45 }));
    const first = await look({ pixels: sameSmall.toString('base64') });
    const found = first.json.images;
    const of = (tabName, id) => found.find(item => item.tab === tabName && item.id === id);
    ok('a picture dropped in finds the bot with that cover, though size, format and quality differ', first.status === 200 && found[0]?.tab === 'archived' && found[0]?.id === keptId('Bot 0003') && found[0].distance <= 10, JSON.stringify(found.slice(0, 3)));
    ok('a bot with another cover is far off, and a cover that is no picture is not listed', of('active', activeId('Bot 0006'))?.distance >= 40 && !of('active', activeId('Bot 0009')), JSON.stringify(found));
    const kept = path.join(root, 'bangju/covers/looks.json');
    const book = fs.existsSync(kept) ? JSON.parse(fs.readFileSync(kept, 'utf8')) : null;
    ok('the prints of the covers are kept beside the small covers (made once)', book?.version === looks.VERSION && Object.values(book.hashes).filter(Boolean).length === 2 && Object.values(book.hashes).length === 4, JSON.stringify(book).slice(0, 200));
    const again = await tab.post('/api/bangju/archive/look', { pixels: sameSmall.toString('base64') });
    ok('asking again is answered from what was kept', again.json.pending === 0 && again.json.images[0].id === keptId('Bot 0003'));
    const other = await look({ pixels: (await tiny(await pattern(2, 320, 320, '.webp', { Q: 60 }))).toString('base64') });
    ok('another picture finds the bot in use that has it', other.json.images[0]?.tab === 'active' && other.json.images[0]?.id === activeId('Bot 0006') && other.json.images[0].distance <= 10, JSON.stringify(other.json.images.slice(0, 2)));
    const none = await look({ pixels: (await tiny(await pattern(3, 300, 300))).toString('base64') });
    ok('a picture no bot has: nothing comes close', none.json.images.every(item => item.distance > 30), JSON.stringify(none.json.images.slice(0, 2)));

    // --- a bot card's text
    const cardOf = id => JSON.parse(fs.readFileSync(path.join(root, 'risubard/bangju-archive/characters', id, 'metadata.json'), 'utf8'));
    const fourth = cardOf(keptId('Bot 0004'));
    const sameText = await look({ sigs: [signature(promptText(fourth))], name: '전혀 다른 이름' });
    ok('the print of a card\'s text finds the bot with the same text, whatever it is called', sameText.status === 200 && sameText.json.cards[0]?.id === keptId('Bot 0004') && sameText.json.cards[0].overlap === 1 && !sameText.json.cards[0].sameName
        && sameText.json.images.length === 0, JSON.stringify(sameText.json.cards.slice(0, 2)));
    const longer = await look({ sigs: [signature(promptText({ ...fourth, desc: fourth.desc + ' ' + textOf('덧붙임', 120) }))] });
    ok('a text that was added to is still found, as similar', longer.json.cards[0]?.id === keptId('Bot 0004') && longer.json.cards[0].overlap >= 0.45 && longer.json.cards[0].overlap < 1, JSON.stringify(longer.json.cards.slice(0, 2)));
    const byName = await look({ name: 'Bot 0004 (복사본) v2' });
    ok('with only a name, the bot with the same tidied name is pointed out', byName.json.cards.length === 1 && byName.json.cards[0].id === keptId('Bot 0004') && byName.json.cards[0].sameName === true, JSON.stringify(byName.json.cards));
    const unrelated = await look({ sigs: [signature(textOf('아무도없는글', 600))], name: '없는 봇' });
    ok('a text no bot has finds nothing', unrelated.json.cards.length === 0, JSON.stringify(unrelated.json.cards));

    const after = { archive: snapshot(path.join(root, 'risubard/bangju-archive')), characters: snapshot(path.join(root, 'characters')), settings: snapshot(path.join(root, 'settings')) };
    ok('nothing that is stored changed (the archive, the bots in use, the settings)', JSON.stringify(after) === JSON.stringify(before));
    const bad = [await tab.post('/api/bangju/archive/look', {}), await tab.post('/api/bangju/archive/look', { pixels: Buffer.alloc(100).toString('base64') }), await tab.post('/api/bangju/archive/look', { sigs: 'x' })];
    const noLogin = await fetch(`${base}/api/bangju/archive/look`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x' }) });
    ok('a request with nothing to look for, a picture of the wrong size, or no login is refused', bad.every(answer => answer.status === 400) && noLogin.status >= 400 && noLogin.status < 500, `${bad.map(answer => answer.status).join()} ${noLogin.status}`);
    // --- fetching a picture by its address (a picture dragged over from a web page): only pictures out on the web, never addresses inside the house
    const fetched = url => tab.post('/api/bangju/archive/look/fetch', { url });
    const inside = [await fetched('http://127.0.0.1:9/a.png'), await fetched('http://localhost/a.png'), await fetched('http://192.168.250.250/a.png'), await fetched('http://10.0.0.1/a.png'),
        await fetched('http://172.20.1.1/a.png'), await fetched('http://nas.local/a.png'), await fetched('http://[::1]/a.png'), await fetched('http://router/a.png'),
        await fetched('http://[::ffff:127.0.0.1]/a.png'), await fetched('http://2130706433/a.png'), await fetched('http://100.64.0.1/a.png')];
    const notWeb = [await fetched('file:///etc/passwd'), await fetched('ftp://example.com/a.png'), await fetched('not an address'), await tab.post('/api/bangju/archive/look/fetch', {})];
    const guest = await fetch(`${base}/api/bangju/archive/look/fetch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://example.com/a.png' }) });
    ok('fetching a picture by address: addresses inside the house, other kinds of address, and requests without a login are refused', inside.every(answer => answer.status === 400 && answer.json.error === 'BANGJU_LOOK_URL')
        && notWeb.every(answer => answer.status === 400) && guest.status >= 400 && guest.status < 500, `${inside.map(answer => answer.status).join()} / ${notWeb.map(answer => answer.status).join()} / ${guest.status}`);
    const unreachable = await fetched('https://no-such-site.invalid/a.png');
    ok('a site that cannot be reached is reported as such (nothing is made up)', unreachable.status === 502 && unreachable.json.error === 'BANGJU_LOOK_FETCH', `${unreachable.status} ${JSON.stringify(unreachable.json)}`);
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
