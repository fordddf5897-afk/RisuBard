'use strict';
// 만든 사람 두 칸(커뮤 아이디, Realm 아이디): 보관된 봇에 적기, 태그에서 옮기기, 되돌리기.
//   - 값은 봇 자신의 파일(extentions.bangjuMakers)에 적힌다: 다른 칸과 다른 봇은 그대로, 검사값도 맞게
//   - 태그에서 옮기기: 그 태그가 달린 봇만(목록이 앞의 8개만 갖고 있어도 파일에서 전부 읽어 견줌), 태그 빼기는 고를 수 있음,
//     이미 다른 값이 있는 봇은 덮어쓰라고 할 때만 바뀜
//   - 되돌리기: 값과 태그가 같이 돌아오고, 그 뒤에 또 바뀐 봇은 그대로
//   - 서버가 읽어 주는 값(목록의 mc·mr·cr)과, 만든 사람만 다른 봇은 여전히 "내용이 똑같은 봇"인지
//   - 불러오면 값이 봇과 함께 돌아오는지
// 사용: BANGJU_ARCHIVE_SETTLE=now node t23.cjs <base> <root>   (서버도 바로 정리 방식, seed2 자료 12개)
const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const { client, serverHash } = require('./h.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const got = await check(); if (got) return got; if (Date.now() > end) return got; await sleep(200); } };
const store = path.join(root, 'risubard/bangju-archive');
const cardFile = id => path.join(store, 'characters', id, 'metadata.json');
const card = id => JSON.parse(fs.readFileSync(cardFile(id), 'utf8'));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sidecarOk = id => fs.readFileSync(`${cardFile(id)}.sha256`, 'utf8').trim() === sha(cardFile(id));
const without = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

(async () => {
    let tab = await client(base).login();
    let read = await tab.readDb();
    const at = name => read.db.characters.findIndex(c => c.name === name);
    const many = Array.from({ length: 9 }, (_, n) => `태그${n + 1}`);
    await tab.patchDb([
        { op: 'add', path: `/characters/${at('Bot 0001')}/tags`, value: ['판타지', '커뮤길동', 'realm_kim'] },
        { op: 'add', path: `/characters/${at('Bot 0002')}/tags`, value: ['커뮤길동'] },
        // the tag sits after the first eight: the list does not carry it, the file does
        { op: 'add', path: `/characters/${at('Bot 0003')}/tags`, value: [...many, '커뮤길동'] },
        { op: 'add', path: `/characters/${at('Bot 0004')}/tags`, value: ['일상'] },
        { op: 'add', path: `/characters/${at('Bot 0005')}/creator`, value: '카드에 적힌 사람' },
        // Bot 0007 is Bot 0006 again under the same name and text (a twin once one of them is kept away)
        { op: 'replace', path: `/characters/${at('Bot 0007')}`, value: { ...read.db.characters[at('Bot 0006')], chaId: read.db.characters[at('Bot 0007')].chaId } },
    ], serverHash(read.db));
    let list = (await tab.get('/api/bangju/archive')).json;
    const idOf = name => list.active.concat(list.archived).find(c => c.name === name).id;
    const kept = ['Bot 0001', 'Bot 0002', 'Bot 0003', 'Bot 0004', 'Bot 0005'];
    // (the copy made above still shows its old name in the list until the next write: only the original is named 'Bot 0006' here)
    const twin = [idOf('Bot 0006')];
    const moved = await tab.post('/api/bangju/archive/move', { ids: [...kept.map(idOf), twin[0]], direction: 'archive' });
    ok('six bots are kept away', moved.json.moved.length === 6, JSON.stringify(moved.json).slice(0, 200));
    list = (await tab.get('/api/bangju/archive')).json;
    twin.push(list.active.find(c => c.name === 'Bot 0006').id);
    const id = name => list.archived.find(c => c.name === name).id;
    const edit = (ids, change) => tab.post('/api/bangju/archive/makers/edit', { ids, change });
    const makers = name => card(id(name)).extentions?.bangjuMakers;
    const everyone = list.archived.map(c => c.id);

    // --- writing the two values
    const before4 = card(id('Bot 0004'));
    const others = JSON.stringify(everyone.filter(x => x !== id('Bot 0004')).map(x => sha(cardFile(x))));
    const set = await edit([id('Bot 0004')], { set: { community: '  커뮤  영희 ', realm: 'realm_lee' } });
    ok('both values are written into the bot\'s own file, trimmed', set.status === 200 && set.json.changed === 1 && JSON.stringify(makers('Bot 0004')) === '{"community":"커뮤 영희","realm":"realm_lee"}'
        && JSON.stringify(set.json.now[id('Bot 0004')]) === '{"community":"커뮤 영희","realm":"realm_lee"}', JSON.stringify(set.json).slice(0, 300));
    ok('nothing else in that bot changes, its check value is right, and no other bot is touched', JSON.stringify(without(card(id('Bot 0004')), ['extentions'])) === JSON.stringify(without(before4, ['extentions']))
        && sidecarOk(id('Bot 0004')) && JSON.stringify(everyone.filter(x => x !== id('Bot 0004')).map(x => sha(cardFile(x)))) === others);
    const again = await edit([id('Bot 0004')], { set: { community: '커뮤 영희' } });
    ok('a bot that already is as wanted is left alone; a value that was not sent stays', again.json.changed === 0 && again.json.unchanged === 1 && makers('Bot 0004').realm === 'realm_lee', JSON.stringify(again.json).slice(0, 200));
    const cleared = await edit([id('Bot 0004')], { set: { realm: '' } });
    ok('an empty value clears that one only', cleared.json.changed === 1 && JSON.stringify(makers('Bot 0004')) === '{"community":"커뮤 영희"}', JSON.stringify(makers('Bot 0004')));

    // --- a tag moved into a value
    const fromTag = await edit(everyone, { fromTag: { tag: '커뮤길동', kind: 'community' } });
    ok('"from a tag" writes the tag as the value in every bot that carries it — also where the list does not show the tag', fromTag.json.changed === 3 && fromTag.json.unchanged === 3 && fromTag.json.kept === 0
        && ['Bot 0001', 'Bot 0002', 'Bot 0003'].every(name => makers(name)?.community === '커뮤길동') && !makers('Bot 0005') && makers('Bot 0004').community === '커뮤 영희',
        JSON.stringify(without(fromTag.json, ['now', 'undo'])));
    ok('the tag itself stays unless asked otherwise', card(id('Bot 0001')).tags.join() === '판타지,커뮤길동,realm_kim' && card(id('Bot 0003')).tags.length === 10);
    const dropped = await edit(everyone, { fromTag: { tag: 'realm_kim', kind: 'realm', drop: true } });
    ok('with "drop" the tag is removed from the bot as it becomes the value', dropped.json.changed === 1 && JSON.stringify(makers('Bot 0001')) === '{"community":"커뮤길동","realm":"realm_kim"}'
        && card(id('Bot 0001')).tags.join() === '판타지,커뮤길동' && sidecarOk(id('Bot 0001')), JSON.stringify(card(id('Bot 0001')).tags));
    // the list shows the new tags; the values come with what the server reads from the files
    list = (await tab.get('/api/bangju/archive')).json;
    ok('the list of the archive follows (tags of the bot)', list.archived.find(c => c.name === 'Bot 0001').tags.join() === '판타지,커뮤길동');
    const measures = await until(async () => { const got = (await tab.get('/api/bangju/archive/twins')).json; return got.pending === 0 && got.measures?.archived?.[id('Bot 0001')]?.mr ? got : null; });
    const seen = measures?.measures?.archived || {};
    ok('the values reach the page with the other things read from the files: community id, Realm id, and the card\'s own creator', seen[id('Bot 0001')]?.mc === '커뮤길동' && seen[id('Bot 0001')]?.mr === 'realm_kim'
        && seen[id('Bot 0004')]?.mc === '커뮤 영희' && !seen[id('Bot 0004')]?.mr && seen[id('Bot 0005')]?.cr === '카드에 적힌 사람' && !seen[id('Bot 0005')]?.mc,
        JSON.stringify({ a: seen[id('Bot 0001')], b: seen[id('Bot 0004')], c: seen[id('Bot 0005')] }));

    // --- a value that is already there
    await tab.post('/api/bangju/archive/tags/edit', { ids: [id('Bot 0004')], mode: 'add', tags: ['커뮤길동'] });
    const keptAsIs = await edit(everyone, { fromTag: { tag: '커뮤길동', kind: 'community' } });
    ok('a bot that already has another value there keeps it (counted apart)', keptAsIs.json.changed === 0 && keptAsIs.json.kept === 1 && makers('Bot 0004').community === '커뮤 영희', JSON.stringify(without(keptAsIs.json, ['now', 'undo'])));
    const over = await edit(everyone, { fromTag: { tag: '커뮤길동', kind: 'community', drop: true }, overwrite: true });
    ok('with "overwrite" it is replaced; the tag is dropped from all four', over.json.changed === 4 && makers('Bot 0004').community === '커뮤길동' && !card(id('Bot 0004')).tags.includes('커뮤길동')
        && card(id('Bot 0003')).tags.length === 9, JSON.stringify(without(over.json, ['now', 'undo'])));

    // --- undo
    const status = (await tab.get('/api/bangju/archive/status')).json;
    ok('the last edit can be undone and says what it was', status.lastEdit?.kind === 'makers' && status.lastEdit.count === 4 && status.lastEdit.change?.fromTag?.tag === '커뮤길동', JSON.stringify(status.lastEdit));
    await edit([id('Bot 0002')], { set: { realm: '나중에 적음' } });   // changed again after that edit … but this is the newest edit now
    const undoNewest = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undo puts back the newest edit only', undoNewest.json.kind === 'makers' && undoNewest.json.restored === 1 && !makers('Bot 0002').realm && makers('Bot 0004').community === '커뮤길동', JSON.stringify(undoNewest.json));
    // a tag that was moved (and dropped) comes back with the value's undo
    await tab.post('/api/bangju/archive/tags/edit', { ids: [id('Bot 0002')], mode: 'add', tags: ['새 태그'] });
    const movedTag = await edit([id('Bot 0002')], { fromTag: { tag: '새 태그', kind: 'realm', drop: true } });
    const afterMove = { realm: makers('Bot 0002').realm, tags: card(id('Bot 0002')).tags.join() };
    const undoMove = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undoing "from a tag" takes the value out again and puts the tag back', movedTag.json.changed === 1 && afterMove.realm === '새 태그' && afterMove.tags === '' && undoMove.json.restored === 1
        && !makers('Bot 0002').realm && card(id('Bot 0002')).tags.join() === '새 태그' && sidecarOk(id('Bot 0002')), JSON.stringify({ afterMove, now: card(id('Bot 0002')).tags }));
    // a bot that is no longer in the archive is left alone by the undo
    const pair = await edit([id('Bot 0004'), id('Bot 0005')], { set: { realm: 'R1' } });
    const away = await tab.post('/api/bangju/archive/move', { ids: [id('Bot 0005')], direction: 'restore' });
    tab = await client(base).login();
    const undoPair = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('undo puts back the bots that still are as the edit left them; one restored since then is left alone', pair.json.changed === 2 && away.json.moved.length === 1 && undoPair.json.restored === 1 && undoPair.json.skipped === 1
        && !makers('Bot 0004').realm, JSON.stringify(undoPair.json));
    ok('then there is nothing left to undo', (await tab.post('/api/bangju/archive/edit/undo', {})).status !== 200);
    const noTag = await edit([id('Bot 0001')], { fromTag: { tag: '없는 태그', kind: 'realm' } });
    ok('a bot without the tag is left alone', noTag.json.changed === 0 && noTag.json.unchanged === 1 && makers('Bot 0001').realm === 'realm_kim', JSON.stringify(makers('Bot 0001')));

    // --- refusals
    const bad = [
        await edit(everyone, { set: {} }), await edit(everyone, { fromTag: { tag: '', kind: 'realm' } }), await edit(everyone, { fromTag: { tag: 'x', kind: 'other' } }),
        await edit([], { set: { realm: 'x' } }), await edit(everyone, { set: { realm: 'x'.repeat(61) } }), await edit(everyone, null),
    ];
    ok('requests that make no sense are refused and change nothing', bad.every(answer => answer.status === 400), bad.map(answer => answer.status).join());
    const ghost = await edit(['no-such-bot'], { set: { realm: 'x' } });
    ok('a bot that is not in the archive is reported, not written', ghost.json.changed === 0 && ghost.json.failed.length === 1, JSON.stringify(ghost.json).slice(0, 200));

    // --- same bot or not, and coming back
    const twins = await until(async () => { const got = (await tab.get('/api/bangju/archive/twins')).json; return got.pending === 0 ? got : null; });
    const before = Object.keys(twins.archived || {}).join();
    await edit([twin[0]], { set: { community: '쌍둥이', realm: '쌍둥이R' } });
    const after = await until(async () => { const got = (await tab.get('/api/bangju/archive/twins')).json; return got.pending === 0 && got.measures?.archived?.[twin[0]]?.mc ? got : null; });
    ok('a kept bot that only got its makers written is still "the same bot" as its twin in use', before === twin[0] && Object.keys(after.archived || {}).join() === twin[0] && Object.keys(after.active || {}).join() === twin[1],
        JSON.stringify({ before, archived: after?.archived, active: after?.active }));
    const back = await tab.post('/api/bangju/archive/move', { ids: [id('Bot 0001')], direction: 'restore' });
    tab = await client(base).login();
    read = await tab.readDb();
    const restored = read.db.characters.find(c => c.name === 'Bot 0001');
    ok('restoring a bot brings its makers back with it', back.json.moved.length === 1 && JSON.stringify(restored?.extentions?.bangjuMakers) === '{"community":"커뮤길동","realm":"realm_kim"}', JSON.stringify(restored?.extentions));
    const activeSeen = await until(async () => { const got = (await tab.get('/api/bangju/archive/twins')).json; return got.pending === 0 && got.measures?.active?.[restored.chaId]?.mc ? got : null; });
    ok('and the page gets them for a bot in use too', activeSeen?.measures?.active?.[restored.chaId]?.mr === 'realm_kim', JSON.stringify(activeSeen?.measures?.active?.[restored.chaId]));

    // --- Realm ids by the Realm number: the bot keeps the number of the Realm entry it was downloaded from
    read = await tab.readDb();
    const realmBot = read.db.characters.find(c => c.name === 'Bot 0011');
    await tab.patchDb([{ op: 'add', path: `/characters/${read.db.characters.indexOf(realmBot)}/extentions`, value: { risuRealmImportId: 'realm-abc' } }], serverHash(read.db));
    const withNumber = await until(async () => { const got = (await tab.get('/api/bangju/archive/twins')).json; return got.pending === 0 && got.measures?.active?.[realmBot.chaId]?.ri ? got : null; });
    ok('the page is told the Realm number of a bot in use, and when its file last changed', withNumber?.measures?.active?.[realmBot.chaId]?.ri === 'realm-abc' && withNumber.measures.active[realmBot.chaId].m > 1700000000000, JSON.stringify(withNumber?.measures?.active?.[realmBot.chaId]));
    await tab.post('/api/bangju/archive/move', { ids: [realmBot.chaId], direction: 'archive' });
    tab = await client(base).login();
    list = (await tab.get('/api/bangju/archive')).json;
    const keptBot = name => list.archived.find(c => c.name === name);
    const makersOf = one => ({ community: '', realm: '', ...(one.extentions?.bangjuMakers || {}) });
    const empty1 = keptBot('Bot 0011').id;
    const holder = list.archived.find(c => c.id !== empty1 && makersOf(card(c.id)).realm);
    const keptSeen = await until(async () => { const got = (await tab.get('/api/bangju/archive/twins')).json; return got.pending === 0 && got.measures?.archived?.[empty1]?.ri ? got : null; });
    ok('and of a kept bot', keptSeen?.measures?.archived?.[empty1]?.ri === 'realm-abc' && !keptSeen.measures.archived[empty1].mr, JSON.stringify(keptSeen?.measures?.archived?.[empty1]));
    const heldBefore = makersOf(card(holder.id)).realm;
    const filledIn = await edit([empty1, holder.id], { realmOf: { [empty1]: '  by   kim ', [holder.id]: '다른이름', 'no-such-bot': 'x' } });
    ok('names by bot are written only where the Realm id is empty (a bot that holder one keeps it)', filledIn.json.changed === 1 && filledIn.json.kept === 1 && makersOf(card(empty1)).realm === 'by kim' && makersOf(card(holder.id)).realm === heldBefore
        && filledIn.json.now?.[empty1]?.realm === 'by kim', JSON.stringify({ changed: filledIn.json.changed, kept: filledIn.json.kept, now: filledIn.json.now, had: heldBefore }));
    const asked2 = await edit([empty1], { realmOf: { [empty1]: '또다른이름' } });
    ok('asking asked2 does not write over what is there', asked2.json.changed === 0 && makersOf(card(empty1)).realm === 'by kim', JSON.stringify(asked2.json).slice(0, 200));
    const takenBack = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('and it is taken back like any other edit', takenBack.status === 200 && makersOf(card(empty1)).realm === '' && makersOf(card(holder.id)).realm === heldBefore, `${takenBack.status} ${JSON.stringify(makersOf(card(empty1)))}`);
    const refused = [await edit([empty1], { realmOf: {} }), await edit([empty1], { realmOf: { [empty1]: 'x'.repeat(61) } }), await edit([empty1], { realmOf: 'x' })];
    ok('a request without a usable name is refused', refused.every(answer => answer.status === 400), refused.map(answer => answer.status).join());

    // --- pairs: "the bot with this community id has this Realm id", and the other way round. The page sends the pairs it
    // is sure of; a bot that ends up with one id and nothing in the other box gets that id's partner. Never over a value.
    list = (await tab.get('/api/bangju/archive')).json;
    const four = list.archived.slice(0, 4).map(c => c.id);
    await edit(four, { set: { community: '', realm: '' } });
    await edit([four[1]], { set: { community: '이미있는값' } });
    await edit([four[2]], { set: { community: '짝커뮤' } });
    const pairSet = await edit([four[0], four[1]], { set: { realm: 'pair_kim' }, pairs: { toCommunity: { ' pair_kim ': '짝커뮤' } } });
    ok('an id written with its pair: the empty box beside it is filled, a box that has a value is left alone', pairSet.status === 200 && pairSet.json.changed === 2
        && JSON.stringify(makersOf(card(four[0]))) === '{"community":"짝커뮤","realm":"pair_kim"}' && JSON.stringify(makersOf(card(four[1]))) === '{"community":"이미있는값","realm":"pair_kim"}'
        && pairSet.json.now?.[four[0]]?.community === '짝커뮤', `${pairSet.status} ${JSON.stringify(makersOf(card(four[0])))} ${JSON.stringify(makersOf(card(four[1])))} / ${JSON.stringify(pairSet.json.now)}`);
    const pairBack = await tab.post('/api/bangju/archive/edit/undo', {});
    ok('one step back takes both values of that edit away', pairBack.status === 200 && JSON.stringify(makersOf(card(four[0]))) === '{"community":"","realm":""}' && JSON.stringify(makersOf(card(four[1]))) === '{"community":"이미있는값","realm":""}',
        `${pairBack.status} ${JSON.stringify(makersOf(card(four[0])))} ${JSON.stringify(makersOf(card(four[1])))}`);
    // pairs alone, over many bots: only a bot with one id is touched, each way
    await edit([four[0]], { set: { realm: 'pair_kim' } });
    const pairsOnly = await edit(four, { pairs: { toCommunity: { pair_kim: '짝커뮤', nobody: '없는커뮤' }, toRealm: { '짝커뮤': 'pair_kim' } } });
    ok('pairs alone fill the bots that have one id (Realm → community and community → Realm) and no other bot', pairsOnly.status === 200 && pairsOnly.json.changed === 2 && pairsOnly.json.unchanged === 2
        && JSON.stringify(makersOf(card(four[0]))) === '{"community":"짝커뮤","realm":"pair_kim"}' && JSON.stringify(makersOf(card(four[2]))) === '{"community":"짝커뮤","realm":"pair_kim"}'
        && JSON.stringify(makersOf(card(four[1]))) === '{"community":"이미있는값","realm":""}' && JSON.stringify(makersOf(card(four[3]))) === '{"community":"","realm":""}',
        `${pairsOnly.status} ${pairsOnly.json.changed}/${pairsOnly.json.unchanged} ${four.map(id => JSON.stringify(makersOf(card(id)))).join(' ')}`);
    const emptied = await edit([four[0]], { set: { community: '' } });
    ok('an emptied box stays empty when no pair is sent with it', emptied.json.changed === 1 && JSON.stringify(makersOf(card(four[0]))) === '{"community":"","realm":"pair_kim"}', JSON.stringify(makersOf(card(four[0]))));
    // one way only: the community id is known from the Realm id, but nothing the other way
    const oneWay = await edit([four[0], four[3]], { set: { community: '이미있는값' }, pairs: { toCommunity: { pair_kim: '짝커뮤' } } });
    ok('a pair known one way fills nothing the other way', oneWay.json.changed === 2 && JSON.stringify(makersOf(card(four[3]))) === '{"community":"이미있는값","realm":""}', JSON.stringify(makersOf(card(four[3]))));
    const guess = [
        await edit(four, { pairs: { toRealm: { a: 'b', ' a ': 'c' } } }), await edit(four, { pairs: { toRealm: { a: '' } } }),
        await edit(four, { pairs: {} }), await edit(four, { pairs: 'x' }), await edit(four, { pairs: [{ realm: 'a', community: 'b' }] }),
    ];
    ok('an id given two partners, a pair with one id, or something that is no set of pairs is refused whole', guess.every(answer => answer.status === 400), guess.map(answer => answer.status).join());
    // --- what the easy mode asks for: the makers written on kept bots (both boxes filled), each combination once
    await edit([four[1], four[2]], { set: { community: '짝커뮤', realm: 'pair_kim' } });
    const keptMakers = await until(async () => { const got = (await tab.get('/api/bangju/archive/makers')).json; return got.pending === 0 && got.makers.some(item => item.realm === 'pair_kim') ? got : null; });
    ok('the makers of kept bots are listed for the easy mode (both ids written, each combination once)', Array.isArray(keptMakers?.makers) && keptMakers.makers.filter(item => item.realm === 'pair_kim' && item.community === '짝커뮤').length === 1
        && keptMakers.makers.every(item => item.realm && item.community), JSON.stringify(keptMakers).slice(0, 200));

    // --- the first lines of a kept bot's creator notes, tidied for comparing (read only; the page compares them
    // with the description of a Realm entry that has the same name)
    read = await tab.readDb();
    const noted = read.db.characters.find(c => c.type !== 'group' && !c.trashTime);
    await tab.patchDb([{ op: 'add', path: `/characters/${read.db.characters.indexOf(noted)}/creatorNotes`, value: '  이 봇은   Realm에 올린 작품입니다.\n둘째 줄 ABC ' + 'x'.repeat(400) }], serverHash(read.db));
    await tab.post('/api/bangju/archive/move', { ids: [noted.chaId], direction: 'archive' });
    tab = await client(base).login();
    list = (await tab.get('/api/bangju/archive')).json;
    const notedId = list.archived.find(c => c.name === noted.name).id;
    const otherId = list.archived.find(c => c.name !== noted.name).id;
    const notes = await tab.post('/api/bangju/archive/notes', { ids: [notedId, otherId, 'no-such-bot'] });
    ok('the notes of kept bots come back tidied (case, spaces) and cut short, only for the bots asked about', notes.status === 200 && notes.json.notes[notedId].startsWith('이 봇은 realm에 올린 작품입니다. 둘째 줄 abc xxx')
        && notes.json.notes[notedId].length === 300 && notes.json.notes[otherId] === '' && Object.keys(notes.json.notes).length === 2, JSON.stringify(notes.json).slice(0, 160));
    const badNotes = [await tab.post('/api/bangju/archive/notes', {}), await tab.post('/api/bangju/archive/notes', { ids: Array.from({ length: 101 }, (_, n) => `bot-${n}`) })];
    const noLogin = await fetch(`${base}/api/bangju/archive/notes`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: [notedId] }) });
    ok('a request without bots, with too many, or without a login is refused', badNotes.every(answer => answer.status === 400) && noLogin.status >= 400 && noLogin.status < 500, `${badNotes.map(answer => answer.status).join()} ${noLogin.status}`);
})().catch(e => { console.error('TEST CRASHED', e); process.exit(1); });
