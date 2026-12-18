'use strict';
// 내용이 똑같은 봇 찾기(server/node/bangju/twins.cjs): 무엇을 같다고 보고 무엇을 다르다고 보는지,
// 그리고 한 번 읽은 봇은 파일이 바뀔 때만 다시 읽는지. 서버 없이 임시 폴더에서 돈다.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { contentPrint, createTwins } = require('../../server/node/bangju/twins.cjs');
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const card = extra => ({
    type: 'character', chaId: 'id-1', name: '아리아', desc: '도서관 사서. 조용하다.', firstMessage: '어서 와.', notes: '', chatPage: 0,
    image: 'assets/aaa.png', emotionImages: [['happy', 'assets/bbb.png']], additionalAssets: [],
    globalLore: [{ key: '도서관', content: '오래된 도서관이다.', insertorder: 100, alwaysActive: false }],
    customscript: [{ comment: 'trim', in: '\\s+$', out: '', type: 'editdisplay' }], triggerscript: [], tags: ['판타지'],
    ...extra,
});
const base = contentPrint(card());

ok('a print is made', /^[0-9a-f]{32}$/.test(base), base);
ok('the same card imported again (new id, new chat page, new use time) is the same', contentPrint(card({ chaId: 'id-2', chatPage: 3, lastInteraction: 1700000000000, reloadKeys: 4, firstMsgIndex: 1, chatFolders: [{ id: 'f' }], modules: ['m1'] })) === base);
ok('the order of fields does not matter', contentPrint(Object.fromEntries(Object.entries(card()).reverse())) === base);
ok('an empty field and a missing one are the same', contentPrint(card({ personality: '', alternateGreetings: [], extentions: {}, utilityBot: false, license: null })) === base);
ok('one changed letter in the description is a different bot', contentPrint(card({ desc: '도서관 사서. 조용하다!' })) !== base);
ok('a changed lorebook entry is a different bot', contentPrint(card({ globalLore: [{ key: '도서관', content: '새 도서관이다.', insertorder: 100, alwaysActive: false }] })) !== base);
ok('a changed regex is a different bot', contentPrint(card({ customscript: [{ comment: 'trim', in: '\\s+$', out: ' ', type: 'editdisplay' }] })) !== base);
ok('a different picture is a different bot', contentPrint(card({ image: 'assets/ccc.png' })) !== base);
ok('a different name is a different bot', contentPrint(card({ name: '아리아 2' })) !== base);
ok('a number that differs is a different bot', contentPrint(card({ globalLore: [{ key: '도서관', content: '오래된 도서관이다.', insertorder: 200, alwaysActive: false }] })) !== base);
ok('the order of lorebook entries matters', contentPrint(card({ globalLore: [{ key: 'a', content: '1' }, { key: 'b', content: '2' }] })) !== contentPrint(card({ globalLore: [{ key: 'b', content: '2' }, { key: 'a', content: '1' }] })));
ok('imported voice data differs only by its random id: the same', contentPrint(card({ vits: { name: 'Imported VITS', files: { a: 'x' }, id: 'r1' } })) === contentPrint(card({ vits: { name: 'Imported VITS', files: { a: 'x' }, id: 'r2' } })));
ok('tags are sorting labels, not content: a card with other tags, or none, is the same bot', contentPrint(card({ tags: ['판타지', '즐겨찾기'] })) === base && contentPrint(card({ tags: [] })) === base && contentPrint(Object.fromEntries(Object.entries(card()).filter(([key]) => key !== 'tags'))) === base);
{
    const site = change => card({ extentions: { bangju: { base: 'site', site: { title: '사서', genre: '판타지', tags: ['도서관'], world: '오래된 도서관', ...change } } } });
    ok('a site-based work keeps the same labels in its form: they do not count either, the rest of the form does',
        contentPrint(site({ genre: '', tags: ['도서관', '새 태그'] })) === contentPrint(site({})) && contentPrint(site({ world: '새 도서관' })) !== contentPrint(site({})) && contentPrint(site({})) !== base);
}
ok('blank new bots are not compared', contentPrint({ type: 'character', chaId: 'x', name: '새 캐릭터', desc: '', firstMessage: '' }) === '' && contentPrint({ name: '', desc: 'x' }) === '' && contentPrint(null) === '' && contentPrint([]) === '');

(async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-twins-'));
    const cacheFile = path.join(work, 'archive', 'content-prints.json');
    const file = (side, id, data) => { const target = path.join(work, side, id, 'metadata.json'); fs.mkdirSync(path.dirname(target), { recursive: true }); if (data) fs.writeFileSync(target, JSON.stringify(data)); return target; };
    const active = [{ id: 'a1', file: file('active', 'a1', card({ chaId: 'new' })) }, { id: 'a2', file: file('active', 'a2', card({ name: '다른 봇', desc: '전혀 다른 봇' })) }, { id: 'a3', file: file('active', 'a3', null) }];
    const archived = [{ id: 'r1', file: file('archived', 'r1', card({ chaId: 'old', chatPage: 7 })) }, { id: 'r2', file: file('archived', 'r2', card({ desc: '도서관 사서. 시끄럽다.' })) }, { id: 'r3', file: file('archived', 'r3', card({ chaId: 'older' })) }];
    const settle = async finder => { for (let i = 0; i < 200 && finder.pending(); i++) await sleep(10); };

    const finder = createTwins({ cacheFile });
    ok('nothing is claimed before the files are read', JSON.stringify(finder.twins()) === '{"active":{},"archived":{}}');
    finder.look(active, archived, { force: true });
    ok('reading goes on in the background', finder.pending() > 0);
    await settle(finder);
    const found = finder.twins();
    ok('a bot in use and the archived bots with the same content find each other', JSON.stringify(found.active) === '{"a1":["r1","r3"]}' && JSON.stringify(found.archived) === '{"r1":["a1"],"r3":["a1"]}', JSON.stringify(found));
    ok('two archived bots alike with nothing in use alike would not be reported', !('r2' in found.archived) && !('a2' in found.active));
    const kept = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    ok('the prints are kept in one file of its own; a bot whose file is missing has none', kept.schemaVersion === 6 && Object.keys(kept.prints).sort().join() === 'a:a1,a:a2,r:r1,r:r2,r:r3');
    {
        // prints kept by the earlier rule (tags counted as content) are not reused
        const old = path.join(path.dirname(cacheFile), 'old-prints.json');
        fs.writeFileSync(old, JSON.stringify({ schemaVersion: 1, prints: { 'a:a1': { stamp: 'x', print: 'stale' } } }));
        const again = createTwins({ cacheFile: old });
        again.look(active, archived, { force: true });
        await settle(again);
        ok('prints kept by the earlier rule are made again', JSON.stringify(again.twins()) === JSON.stringify(found) && JSON.parse(fs.readFileSync(old, 'utf8')).schemaVersion === 6, JSON.stringify(again.twins()));
    }

    // a restart: nothing is read again while the files are unchanged
    const again = createTwins({ cacheFile });
    again.look(active, archived, { force: true });
    ok('after a restart unchanged bots are not read again', again.pending() === 0 && JSON.stringify(again.twins()) === JSON.stringify(found));
    again.look(active, archived);
    ok('looking again right away does nothing', again.pending() === 0);

    // the bot in use is edited: no longer the same
    await sleep(20);
    fs.writeFileSync(active[0].file, JSON.stringify(card({ chaId: 'new', desc: '도서관 사서. 조용하다. (고침)' })));
    again.look(active, archived, { force: true });
    ok('only the changed bot is read again', again.pending() === 1 || again.pending() === 2);
    await settle(again);
    ok('an edited bot is no longer reported', JSON.stringify(again.twins()) === '{"active":{},"archived":{}}', JSON.stringify(again.twins()));

    // the archived bot comes back (it is in use now): the pair is on one side, so nothing is reported; bots that left are forgotten
    fs.writeFileSync(active[0].file, JSON.stringify(card({ chaId: 'new' })));
    again.look([active[0], { id: 'r1', file: archived[0].file }], [archived[1]], { force: true });
    await settle(again);
    ok('two alike bots that are both in use are not reported, and bots that left are forgotten', JSON.stringify(again.twins()) === '{"active":{},"archived":{}}'
        && Object.keys(JSON.parse(fs.readFileSync(cacheFile, 'utf8')).prints).sort().join() === 'a:a1,a:r1,r:r2');

    // a damaged card file is skipped, not fatal
    fs.writeFileSync(archived[1].file, '{ not json');
    again.look([active[0]], [archived[1], archived[2]], { force: true });
    await settle(again);
    ok('an unreadable card is skipped and the rest still work', JSON.stringify(again.twins()) === '{"active":{"a1":["r3"]},"archived":{"r3":["a1"]}}', JSON.stringify(again.twins()));

    fs.rmSync(work, { recursive: true, force: true });

    // --- 같은 읽기에서 나오는 값들: 대략 토큰 수, 에셋 그림 수, 만든 날짜, 비슷한 봇 묶음 ---
    {
        const { promptText, countTokens, nameKey, signature, binsOf, overlap, similarGroups, measureCard } = require(path.join(__dirname, '../../server/node/bangju/measure.cjs'));
        const story = '오래된 도서관의 사서는 조용하지만 책에 대해서는 누구보다 말이 많다. 방문객이 오면 먼저 차를 내오고, 찾는 책이 무엇인지 묻기 전에 날씨 이야기를 한다. 금서 구역의 열쇠는 늘 목에 걸고 다니며, 밤이 되면 직접 문을 잠근다. 책등을 쓸어 보는 것만으로 어느 책이 제자리에 없는지 안다. 겨울에는 난로 옆 자리를 손님에게 내주고 자신은 사다리 위에서 목록을 고친다. 빌려 간 책이 늦게 돌아와도 나무라지 않지만, 접힌 귀퉁이는 그 자리에서 펴 놓는다. 도서관 고양이의 이름은 아무에게도 알려 주지 않는다. 새로 들어온 책은 사흘 동안 창가에 두어 종이 냄새가 가라앉기를 기다린다.';
        const elsewhere = '북부 대공의 서기는 눈 덮인 성에서 장부를 적는다. 대공은 말수가 적고, 서기는 그 침묵을 읽어 내는 법을 배웠다. 겨울이 길어질수록 장부는 두꺼워지고, 봄이 오면 상단의 마차가 성문 앞에 줄을 선다. 서기는 잉크가 얼지 않게 품에 넣고 다니며, 회의가 길어지면 창밖의 까마귀 수를 센다. 누구도 그 숫자를 물어본 적은 없다. 대공의 편지는 늘 세 줄을 넘지 않고, 서기는 그 세 줄을 서른 줄의 명령서로 옮겨 적는다. 성의 종은 하루에 두 번 울리는데, 서기만이 세 번째 종이 언제 울리는지 안다. 창고의 열쇠는 일곱 개이고 그중 둘은 어느 문에도 맞지 않는다.';
        const sample = measureCard({ name: '사서', desc: story, firstMessage: '어서 오세요.', globalLore: [{ content: '금서 구역은 지하에 있다.' }, { content: 7 }], additionalAssets: [['a', 'x', 'png'], ['b', 'y', 'png']], emotionImages: [['웃음', 'z']], creation_date: 1700000000000, alternateGreetings: ['세지 않는 글'], chats: [{ message: [{ data: '세지 않는 대화' }] }] });
        ok('one card\'s measures: the prompt text is the description, messages, instructions and lorebook (not chats or other greetings); assets, creation date', promptText({ desc: 'A', firstMessage: 'B', globalLore: [{ content: 'C' }], alternateGreetings: ['X'] }) === 'A\nB\nC'
            && sample.tokens === countTokens(`${story}\n어서 오세요.\n금서 구역은 지하에 있다.`) && sample.tokens > 50 && sample.tokens < story.length && sample.assets === 3 && sample.createdAt === 1700000000000 && sample.name === '사서' && sample.sig.length > 0
            && measureCard({ name: 'x' }).tokens === 0 && measureCard({}).sig === '', JSON.stringify({ ...sample, sig: sample.sig.length }));
        const S = value => binsOf(signature(value));
        const grown = `${story} 덧붙임: 사서는 손님이 두고 간 책갈피를 모아 두었다가, 다시 오면 말없이 돌려준다.`;
        const reworked = `${story.slice(0, Math.floor(story.length * 0.7))}${elsewhere.slice(0, Math.floor(elsewhere.length * 0.3))}`;
        ok('texts that share most of their words overlap strongly, unrelated ones not at all, short ones are not compared', overlap(S(story), S(story)) === 1 && overlap(S(story), S(grown)) > 0.6 && overlap(S(story), S(reworked)) > 0.45
            && overlap(S(story), S(elsewhere)) < 0.1 && signature('짧은 글') === '', [overlap(S(story), S(grown)), overlap(S(story), S(reworked)), overlap(S(story), S(elsewhere))].map(value => value.toFixed(2)).join());
        ok('names are compared without version marks, notes in brackets and "copy"; other numbers stay', ['에덴하임의 사서 v2', '에덴하임의 사서 (수정)', '에덴하임의 사서 복사본', ' 에덴하임의  사서'].every(name => nameKey(name) === '에덴하임의사서')
            && nameKey('Bot 0001') !== nameKey('Bot 0002') && nameKey('에덴하임의 사서 2') !== nameKey('에덴하임의 사서') && nameKey('?') === '');
        const groups = similarGroups([
            { key: 'a:1', name: '사서', sig: signature(story) }, { key: 'r:2', name: '완전히 다른 이름', sig: signature(grown) }, { key: 'a:3', name: '서기', sig: signature(elsewhere) },
            { key: 'r:4', name: '달빛 여관 v2', sig: '' }, { key: 'a:5', name: '달빛 여관', sig: signature(`${elsewhere} 여관 이야기는 여기서부터 전혀 다르게 흘러간다. `.repeat(3)) }, { key: 'a:6', name: '혼자인 봇', sig: '' },
        ]);
        ok('similar bots: grouped when the texts overlap (whatever the names) or the names match (whatever the texts); the rest stay alone', groups.get('a:1') === 'a:1' && groups.get('r:2') === 'a:1'
            && groups.get('r:4') === groups.get('a:5') && Boolean(groups.get('a:5')) && !groups.has('a:6') && groups.get('a:3') === groups.get('a:5'), JSON.stringify([...groups]));

        const directory = path.join(path.dirname(cacheFile), 'measured');
        fs.mkdirSync(directory, { recursive: true });
        const put = (name, value) => { const file = path.join(directory, `${name}.json`); fs.writeFileSync(file, JSON.stringify(value)); return file; };
        const measured = createTwins({ cacheFile: path.join(directory, 'prints.json') });
        const inUse = [{ id: 'm1', file: put('m1', card({ name: '사서', desc: story, additionalAssets: [['a', 'x', 'png']], creation_date: 5 })) }, { id: 'm2', file: put('m2', card({ name: '서기', desc: elsewhere })) }];
        const kept2 = [{ id: 'm3', file: put('m3', card({ name: '도서관 사람', desc: grown, creation_date: 9 })) }];
        measured.look(inUse, kept2, { force: true });
        await settle(measured);
        const values = measured.measures();
        ok('the list gets the measures of every bot on both sides, and the group of similar ones across them', values.active.m1.t > 50 && values.active.m1.a === values.active.m2.a + 1 && values.active.m1.c === 5 && values.archived.m3.c === 9
            && values.active.m1.g === 'a:m1' && values.archived.m3.g === 'a:m1' && values.active.m2.g === undefined && values.active.m2.t > 50, JSON.stringify(values));
        put('m3', card({ name: '도서관 사람', desc: elsewhere.split('').reverse().join('') }));
        measured.look(inUse, kept2, { force: true, now: Date.now() + 10000 });
        await settle(measured);
        ok('a bot that changed is measured again and leaves its group', measured.measures().active.m1.g === undefined && measured.measures().archived.m3.g === undefined, JSON.stringify(measured.measures()));

        // --- when a bot was last used: the app's `lastInteraction`, not the date the card carries
        // (2026-12-18: a bot used a minute ago was listed as "not used for 90 days", because the list went by the card's own date)
        const longAgo = Date.now() - 400 * 86400000;
        const justNow = Date.now() - 60000;
        put('m1', card({ name: '사서', desc: story, modification_date: Math.floor(longAgo / 1000), lastInteraction: justNow }));
        put('m2', card({ name: '서기', desc: elsewhere, modification_date: Math.floor(longAgo / 1000) }));
        put('m3', card({ name: '도서관 사람', desc: grown, lastInteraction: longAgo }));
        measured.look(inUse, kept2, { force: true, now: Date.now() + 20000 });
        await settle(measured);
        const used = measured.measures();
        ok('the measures tell when each bot was last used (u): the time the app stamped, whatever the card\'s own date says; a bot never used has none', used.active.m1.u === justNow && used.active.m2.u === undefined
            && used.archived.m3.u === longAgo && used.active.m2.m > 0, JSON.stringify({ m1: used.active.m1.u, m2: used.active.m2.u, m3: used.archived.m3.u }));
        put('m2', card({ name: '서기', desc: elsewhere, modification_date: Math.floor(longAgo / 1000), lastInteraction: 'yesterday' }));
        put('m3', card({ name: '도서관 사람', desc: grown, lastInteraction: -5 }));
        measured.look(inUse, kept2, { force: true, now: Date.now() + 40000 });
        await settle(measured);
        ok('a stamp that is not a time is not taken for one', measured.measures().active.m2.u === undefined && measured.measures().archived.m3.u === undefined, JSON.stringify(measured.measures().active.m2));
        const before6 = path.join(directory, 'prints-old.json');
        fs.writeFileSync(before6, JSON.stringify({ schemaVersion: 5, prints: { 'a:m1': { stamp: '1:1', print: 'x', tokens: 3, assets: 0, createdAt: 0, name: '사서', sig: '' } } }));
        ok('what an earlier version kept (without the time of last use) is not carried over: the bots are measured again', Object.keys(createTwins({ cacheFile: before6 }).measures().active).length === 0);
        fs.rmSync(directory, { recursive: true, force: true });
    }
})().catch(e => { console.error('TEST FAILED', e); process.exit(1); });
