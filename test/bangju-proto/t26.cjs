'use strict';
// 그림·카드로 봇 찾기(서버): 봇이 많을 때, 여러 개를 한 번에, 갖고 있는 봇으로 찾기.
//   - 봇이 많아도 한 번 묻는 것이 오래 걸리지 않고, 그때까지 읽은 표지로 먼저 답하는지
//   - 표지 읽기가 다시 묻지 않아도 뒤에서 끝까지 가는지(전에는 봇이 많으면 거의 멈췄다: 봇마다 목록을 다시 읽었다)
//   - 여러 개를 한 번에 물으면 같은 순서로 답하는지
//   - 갖고 있는 봇 하나를 내면, 그 봇 자신은 빼고 표지·글이 비슷한 다른 봇을 찾는지
// 사용: BANGJU_ARCHIVE_SETTLE=now BANGJU_LOOK_WAIT_MS=0 으로 띄운 빈 서버에  node t26.cjs <base> <root>
const fs = require('node:fs'); const path = require('node:path');
const { client, fakeDb } = require('./h.cjs');
const { pattern, tiny } = require('./pictures.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 60000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(250); } };
const textOf = (seed, words) => Array.from({ length: words }, (_, k) => `${seed}${(k * 7919 + 13) % 100003}`).join(' ');
const COUNT = 360;
const KINDS = 6;
(async () => {
    let tab = await client(base).login();
    const pictures = [];
    for (let seed = 1; seed <= KINDS; seed++) pictures.push(await pattern(seed, 480, 640));
    // bot i has picture (i % 6); bots 7 and 200 share a long text (one stays in use, one is kept)
    const db = fakeDb(COUNT, { per: i => ({ cardBytes: 1200, chats: 1, messages: 2, assetName: `bot${i}.png` }) });
    db.characters[6].desc = textOf('쌍둥이글', 700);
    db.characters[199].desc = textOf('쌍둥이글', 700);
    for (let i = 1; i <= COUNT; i++) await tab.writeKey(`assets/bot${i}.png`, pictures[i % KINDS]);
    const first = await tab.readDb();
    const wrote = await tab.writeDb(db, first.etag);
    tab = await client(base).login();
    let list = (await tab.get('/api/bangju/archive')).json;
    // the second half goes to the archive
    const ids = list.active.slice(COUNT / 2).map(c => c.id);
    await tab.post('/api/bangju/archive/move', { ids, direction: 'archive' });
    tab = await client(base).login();
    // the list reads the bots in use behind the scenes: wait until it knows their covers
    list = await until(async () => { const got = (await tab.get('/api/bangju/archive')).json; return got.active.every(c => c.hasCover) ? got : null; });
    ok(`the data is there: ${COUNT} bots with covers, half of them kept`, wrote.status === 200 && list?.active.length === COUNT / 2 && list?.archived.length === COUNT / 2, `${wrote.status} ${list?.active.length}/${list?.archived.length}`);

    const pixels = n => tiny(pictures[n]).then(bytes => Buffer.from(bytes).toString('base64'));
    const kept = path.join(root, 'bangju/covers/looks.json');
    const printed = () => { try { return Object.keys(JSON.parse(fs.readFileSync(kept, 'utf8')).hashes).length; } catch { return 0; } };

    // --- the first question is answered at once, with what is known by then
    let began = Date.now();
    const early = await tab.post('/api/bangju/archive/look', { pixels: await pixels(1) });
    const earlyTook = Date.now() - began;
    ok('with many covers still to read, the first answer comes at once and says how many are left', early.status === 200 && earlyTook < 3000 && early.json.pending > 0 && early.json.pending <= COUNT,
        `${early.status} ${earlyTook} ms, pending ${early.json?.pending}`);
    // --- and the reading goes on behind the scenes, to the end, without being asked again
    const all = await until(async () => (printed() >= COUNT ? printed() : 0), 180000);
    ok('the covers are read to the end behind the scenes, without the page asking again', all === COUNT, `prints kept: ${printed()} of ${COUNT}`);
    began = Date.now();
    const late = await tab.post('/api/bangju/archive/look', { pixels: await pixels(1) });
    const lateTook = Date.now() - began;
    ok('asked again, nothing is left to read, the answer is quick, and the bots with that cover are found', late.json.pending === 0 && lateTook < 1500 && late.json.images.length === 24 && late.json.images.every(item => item.distance <= 10),
        `${lateTook} ms, pending ${late.json.pending}, ${JSON.stringify(late.json.images.slice(0, 2))}`);

    // --- several things at once: answered in the same order
    const keptBot = list.archived.find(c => c.name === 'Bot 0200');
    const usedBot = list.active.find(c => c.name === 'Bot 0007');
    const ask = async items => until(async () => { const got = await tab.post('/api/bangju/archive/look', { items }); return got.status !== 200 || (!got.json.pending && !got.json.reading) ? got : null; }, 90000);
    const many = await ask([{ pixels: await pixels(1) }, { pixels: await pixels(2) }, { name: 'Bot 0005 (복사본)' }, { bot: { tab: 'archived', id: keptBot.id } }]);
    const answers = many.json.answers || [];
    const nameOf = found => (found.tab === 'active' ? list.active : list.archived).find(c => c.id === found.id)?.name || '';
    const kindOf = found => Number(nameOf(found).slice(4)) % KINDS;
    ok('several things asked at once are answered in the same order', many.status === 200 && answers.length === 4
        && answers[0].images.slice(0, 5).every(found => found.distance <= 10 && kindOf(found) === 1) && answers[1].images.slice(0, 5).every(found => found.distance <= 10 && kindOf(found) === 2)
        && answers[2].cards.length === 1 && nameOf(answers[2].cards[0]) === 'Bot 0005' && answers[2].cards[0].sameName === true && answers[2].images.length === 0,
        `${many.status} ${answers.length} / ${answers.map(answer => `${answer.images.length}+${answer.cards.length}`).join(' ')}`);
    // --- a bot one already has: bots like it, itself left out
    const own = answers[3] || { images: [], cards: [] };
    ok('a bot one has, given by its id: bots with the same cover and the same text are found, and the bot itself is not among them', own.picture === true && own.text === true
        && own.images.slice(0, 5).every(found => found.distance <= 10 && kindOf(found) === 200 % KINDS) && !own.images.some(found => found.id === keptBot.id)
        && own.cards.some(found => found.tab === 'active' && found.id === usedBot.id && found.overlap >= 0.9) && !own.cards.some(found => found.id === keptBot.id),
        JSON.stringify({ images: own.images.slice(0, 2), cards: own.cards.slice(0, 2), picture: own.picture, text: own.text }));
    const other = await ask([{ bot: { tab: 'active', id: usedBot.id } }]);
    ok('the same from the bot in use: its kept twin is found', other.json.answers[0].cards.some(found => found.tab === 'archived' && found.id === keptBot.id && found.overlap >= 0.9), JSON.stringify(other.json.answers[0].cards.slice(0, 2)));
    const gone = await ask([{ bot: { tab: 'active', id: 'no-such-bot' } }]);
    ok('a bot that is not there finds nothing', gone.status === 200 && gone.json.answers[0].images.length === 0 && gone.json.answers[0].cards.length === 0 && gone.json.answers[0].picture === false, JSON.stringify(gone.json.answers[0]));

    const bad = [
        await tab.post('/api/bangju/archive/look', { items: [] }), await tab.post('/api/bangju/archive/look', { items: Array.from({ length: 61 }, () => ({ name: 'x' })) }),
        await tab.post('/api/bangju/archive/look', { items: [{ name: 'x' }, {}] }), await tab.post('/api/bangju/archive/look', { items: [{ bot: { tab: 'trash', id: 'x' } }] }),
    ];
    ok('no items, too many, an empty one, or a bot of no list is refused whole', bad.every(answer => answer.status === 400), bad.map(answer => answer.status).join());
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
