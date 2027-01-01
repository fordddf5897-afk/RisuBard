'use strict';
// 옆 창의 "이미지" 탭에서 캐릭터가 여럿인 추가 에셋과 모듈(g57)을 실제 앱에서 본다: 캐릭터 목록이 먼저 나오고 누르면 그 캐릭터의 그림만 나오는지, 성이 같은 캐릭터가 나뉘는지,
// 정렬(이름을 한 번 더 누르면 거꾸로)과 기억, 찾는 말을 적으면 모든 캐릭터의 그림이 바로 나오는지, 뒤로 가면 보던 자리인지,
// 목록 고치기(이름 바꾸기, 합치기, 나누기, 그 밖으로, 되돌리기)가 새로 열어도 남는지, 저장하지 못하면 돌아가는지,
// 이름에서 자동으로 나뉜 것을 한 번에 되돌리고 다시 나누기, 고친 뒤에 에셋을 더 넣어도 고친 것이 남는지, 합친 캐릭터를 바꾼 이름으로 찾는지,
// 그리고 고친 뒤에도 에셋의 이름과 봇 · 모듈이 한 글자도 바뀌지 않는지, 폰.
// 사용: node page-easy-side-people.cjs <base> <root>   (seed2.cjs로 봇 12개를 만들어 둔 서버에서)
const { client, serverHash } = require('./h.cjs');
const { pattern } = require('./pictures.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const KEPT = 'cache/bangju-asset-people.json';
const hexOf = text => Buffer.from(text).toString('hex');

(async () => {
    const api = await client(base).login();
    const got = await api.readDb(); const hash = serverHash(got.db);
    const bot = structuredClone(got.db.characters[0]);
    await api.writeKey('assets/one.png', await pattern(1, 640, 480)); await api.writeKey('assets/two.png', await pattern(2, 480, 640));
    let at = 0;
    const set = (who, shows, gap = '_') => shows.map(what => [`${who}${gap}${what}`, at++ % 2 ? 'assets/one.png' : 'assets/two.png', 'png']);
    const FACES = ['웃음', '화남', '슬픔']; const MOODS = ['happy', 'sad', 'angry'];
    // (60 more characters, so that the list is longer than the panel and than what is drawn at first)
    const crowd = Array.from({ length: 60 }, (_, i) => `Extra ${String(i + 1).padStart(2, '0')}`);
    bot.additionalAssets = [...set('Kurosaki Ichigo', FACES), ...set('Kurosaki Karin', ['웃음', '화남']), ...set('female', ['a', 'b', 'c', 'd']), ...set('이치고', ['웃음', '놀람']), ...crowd.flatMap(who => set(who, ['1', '2'])), ['거리', 'assets/one.png', 'png'], ['주제곡', 'assets/song.mp3', 'mp3']];
    bot.emotionImages = [['기쁨', 'assets/one.png']]; bot.modules = ['m-family', 'm-worn', 'm-one'];
    const modules = [{ id: 'm-family', name: '가족 모듈', description: '', assets: [...set('sato_yui', ['angry', 'smile']), ...set('sato_ken', ['angry', 'smile'])] },
        // (names that tell what each one wears, and nobody else wears: read from the names, that is no different from two of one surname)
        { id: 'm-worn', name: '옷 모듈', description: '', assets: ['ellen_school', 'ellen_swim', 'mika_maid', 'mika_kimono', 'rin_dress'].flatMap(who => set(who, MOODS)) }, { id: 'm-one', name: '혼자 모듈', description: '', assets: set('Ellen', FACES) }];
    const status = (await api.patchDb([{ op: 'replace', path: '/characters/0', value: bot }, { op: 'add', path: '/modules', value: modules }, { op: 'add', path: '/language', value: 'ko' }], hash)).status;
    const stored = async () => { const { db } = await (await client(base).login()).readDb(); const own = db.characters.find(item => item.chaId === bot.chaId); return JSON.stringify({ assets: own.additionalAssets, emotions: own.emotionImages, modules: own.modules, all: db.modules.map(item => [item.id, item.name, item.assets]) }); };
    const readKept = async () => { const c = await client(base).login(); const answer = await fetch(`${base}/api/read`, { headers: c.headers({ 'file-path': hexOf(KEPT) }) }); const text = await answer.text(); try { return JSON.parse(text); } catch { return null; } };
    let refuse = false;
    const app = await appPage(base, { onRequest: (request, url) => {
        if (!refuse || !/\/api\/write/.test(url) || request.headers()['file-path'] !== hexOf(KEPT)) return false;
        request.respond({ status: 500, contentType: 'application/json', body: '{"error":"no"}' }).catch(() => {});
        return true;
    } });
    const { page, press, errors } = app;
    ok('the app opens', status === 200 && await app.open());
    const before = await stored();
    const openChat = async () => { await app.openWork(bot.chaId); await sleep(600); await page.evaluate(() => [...document.querySelectorAll('[data-easy-detail] button')].find(button => button.textContent.includes('새로운 대화 시작')).click()); return until(() => page.$('[data-easy-chat] textarea.text-input-area'), 15000); };
    const openImages = async () => { if (!(await page.$('[data-easy-side]'))) { await press('[data-easy-addons-handle]'); await until(() => page.$('[data-easy-addons]'), 8000); } await press('[data-easy-addons-tab="images"]'); return until(() => page.$('[data-easy-side-assets] [data-easy-person]'), 8000); };
    const BOT = `[data-easy-people="bot:${bot.chaId}"]`; const FAMILY = '[data-easy-people="module:m-family"]'; const WORN = '[data-easy-people="module:m-worn"]';
    const people = (list = BOT) => page.$$eval(`${list} [data-easy-person]`, rows => rows.map(row => `${row.querySelector('[data-easy-person-name]').textContent.trim()} ${[...row.querySelectorAll('.easy-person .easy-person-small')].pop().textContent.trim()}`)).catch(() => []);
    const pictures = () => page.$$eval('[data-easy-side-assets] [data-easy-asset]', list => list.map(item => item.innerText.trim()));
    const row = (key, list = BOT) => `${list} [data-easy-person="${key}"]`;
    const act = async (key, name, list = BOT) => { await press(`${row(key, list)} [data-easy-person-${name}]`); await sleep(450); };
    const choosePlace = async place => { await press(`[data-easy-assets-place="${place}"]`); await sleep(400); };
    const listBox = '[data-easy-assets-list]';
    const search = async words => { await page.$eval('[data-easy-side-assets] input', (box, value) => { box.value = value; box.dispatchEvent(new Event('input', { bubbles: true })); }, words); await sleep(350); };

    await openChat(); await openImages(); await sleep(600);
    // ---- 목록이 먼저
    await choosePlace('extra');
    const first = await people();
    ok('the characters come first, with how many pictures each has, and no pictures yet; the same surname is two', first.slice(0, 4).join() === 'Kurosaki Ichigo 3장,Kurosaki Karin 2장,female 4장,이치고 2장' && (await pictures()).length === 0, `${first.slice(0, 5)} | ${(await pictures()).length}`);
    ok('only a part of a long list is drawn at first, and the rest comes as it is scrolled, what belongs to nobody last', first.length === 60 && await (async () => { await page.evaluate(async selector => { const box = document.querySelector(selector); for (let i = 0; i < 8; i++) { box.scrollTop = box.scrollHeight; await new Promise(done => setTimeout(done, 150)); } }, listBox); const all = await people(); return all.length === 65 && all[64] === '그 밖 1장'; })(), `${first.length} → ${(await people()).length}`);
    // ---- 누르면 그 캐릭터의 그림만, 뒤로 가면 보던 자리
    const stood = await page.$eval(listBox, box => box.scrollTop);
    await act('extra 60', 'open'); await sleep(300);
    ok('a press shows the pictures of that one only, with its name over them', (await pictures()).join() === '1,2' && (await app.text('[data-easy-person-now]')).includes('Extra 60 2') && !(await page.$('[data-easy-people]')), `${await pictures()} | ${await app.text('[data-easy-person-now]')}`);
    await page.click('[data-easy-side-assets] [data-easy-asset]'); await until(() => page.$('[data-easy-asset-large] img[src]'), 5000);
    const large = await app.text('[data-easy-asset-large]');
    await page.keyboard.press('Escape'); await sleep(250);
    const still = Boolean(await page.$('[data-easy-person-now]')) && !(await page.$('[data-easy-asset-large]'));
    await page.keyboard.press('Escape'); await sleep(500);
    const back = await page.$eval(listBox, box => box.scrollTop);
    ok('large, it is turned within that one; Esc shuts the picture, then goes back to the list where it stood, and the panel stays', large.includes('Extra 60_1') && large.includes('1 / 2') && still && (await people()).length === 65 && stood > 500 && Math.abs(back - stood) < 60, `${large} | ${stood} → ${back}`);
    // ---- 하나뿐이면 바로 그림, 모듈도 목록으로
    await choosePlace('module');
    ok('a module of one character shows its pictures at once, without a list', (await page.$('[data-easy-people="module:m-one"]')) === null && (await pictures()).slice(-3).join() === 'Ellen_웃음,Ellen_화남,Ellen_슬픔', (await pictures()).join());
    // ---- 정렬
    await choosePlace('extra');
    const sorted = async key => { await press(`[data-easy-people-sort="${key}"]`); await sleep(350); return { rows: await people(), word: await app.text(`[data-easy-people-sort="${key}"]`) }; };
    const name = await sorted('name'); const nameBack = await sorted('name');
    ok('이름: from the first letter; pressed once more, the other way round', name.word === '이름 ▲' && nameBack.word === '이름 ▼' && name.rows[0] === '이치고 2장' === (nameBack.rows[0] !== '이치고 2장') && name.rows[0] !== nameBack.rows[0] && nameBack.rows.includes('Kurosaki Karin 2장') && nameBack.rows.indexOf('Kurosaki Karin 2장') < nameBack.rows.indexOf('Kurosaki Ichigo 3장'), `${name.rows.slice(0, 3)} | ${nameBack.rows.slice(0, 4)}`);
    const count = await sorted('count');
    ok('이미지 수: the most first', count.word === '이미지 수 ▼' && count.rows.slice(0, 2).join() === 'female 4장,Kurosaki Ichigo 3장', count.rows.slice(0, 3).join());
    // ---- 찾기
    await search('웃음');
    const smiles = await pictures();
    ok('a word typed shows the pictures of every character at once', smiles.length === 3 && !(await page.$('[data-easy-people]')), smiles.join());
    await search(''); 
    ok('the word taken away, the list is there again', (await people())[0] === 'female 4장', (await people()).slice(0, 2).join());

    // ---- 목록 고치기
    await press('[data-easy-people-edit="extra"]'); await sleep(350);
    ok('목록 고치기 says that the names of the assets stay, and does not open anyone meanwhile', (await app.text('[data-easy-people-note]')).includes('에셋의 이름과 작품은 바뀌지 않아요') && await page.$eval(`${row('female')} [data-easy-person-open]`, item => item.disabled));
    await act('kurosaki ichigo', 'rename');
    await until(() => page.$('#alert-input'), 5000);
    await page.$eval('#alert-input', box => box.select()); await page.type('#alert-input', '검은 이치고'); await page.keyboard.press('Enter'); await sleep(700);
    ok('another name: the list shows it, and under it the one of the assets', (await people()).includes('검은 이치고 3장') && (await app.text(`${row('kurosaki ichigo')} [data-easy-person-read]`)) === '에셋의 이름: Kurosaki Ichigo', (await people()).slice(0, 3).join());
    await act('이치고', 'merge');
    ok('합치기 asks into whom', (await app.text('[data-easy-people-moving]')).includes('이치고: 어느 캐릭터에 합칠지'));
    await act('kurosaki ichigo', 'open'); await sleep(300);
    ok('the two are one row, which tells what was put into it', (await people())[0] === '검은 이치고 5장' && !(await page.$(row('이치고'))) && (await app.text(`${row('kurosaki ichigo')} [data-easy-person-merged]`)).includes('이치고 2'), (await people()).slice(0, 3).join());
    await act('female', 'nobody');
    ok('그 밖으로: it is no character any more, and its pictures are with the rest', !(await page.$(row('female'))) && await page.evaluate(async selector => { const box = document.querySelector(selector); for (let i = 0; i < 8; i++) { box.scrollTop = box.scrollHeight; await new Promise(done => setTimeout(done, 150)); } return true; }, listBox) && (await people()).pop() === '그 밖 5장', (await people()).pop());
    await press('[data-easy-people-edit="extra"]'); await sleep(300);
    await act('kurosaki ichigo', 'open'); await sleep(300);
    const heads = await page.$$eval('[data-easy-asset-head]', list => list.map(item => item.innerText.replace(/\s+/g, ' ').trim()));
    ok('opened, those put together stand under their own headings', heads.join() === '검은 이치고 3,이치고 2' && (await pictures()).join() === '웃음,화남,슬픔,웃음,놀람', `${heads} | ${await pictures()}`);
    await press('[data-easy-person-back]'); await sleep(300);
    await search('검은');
    ok('found by the name the list shows, too', (await pictures()).length === 5, (await pictures()).join());
    await search('');
    // the family of one surname: nobody else in that module tells that the second word is a name, so it is split by hand
    await choosePlace('module');
    ok('one surname alone is not taken apart by itself: its pictures are there, and the list can be changed', !(await page.$(FAMILY)) && (await app.text('[data-easy-people-edit="module:m-family"]')) === '캐릭터 목록 만들기' && !(await page.$('[data-easy-people-edit="module:m-one"]')));
    await press('[data-easy-people-edit="module:m-family"]'); await sleep(350);
    await act('sato', 'split', FAMILY);
    ok('나누기 takes them apart by the next word', (await people(FAMILY)).join() === 'sato_yui 2장,sato_ken 2장', (await people(FAMILY)).join());

    // ---- 적힌 곳: 작은 파일 하나뿐이고, 작품과 모듈과 에셋의 이름은 그대로
    await sleep(3000);
    const kept = await readKept();
    ok('it is kept in one small file, by the work and by the module', JSON.stringify(kept) === JSON.stringify({ [`bot:${bot.chaId}`]: { names: { 'kurosaki ichigo': '검은 이치고' }, into: { 이치고: 'kurosaki ichigo', female: '' } }, 'module:m-family': { split: ['sato'] } }), JSON.stringify(kept));
    ok('the names of the assets, the work and the modules did not change by a letter', await stored() === before);
    await app.shut(); await app.open(); await openChat(); await openImages(); await sleep(800);
    await choosePlace('extra');
    ok('opened anew: the list is as it was left, in the same order', (await people())[0] === '검은 이치고 5장' && (await app.text('[data-easy-people-sort="count"]')) === '이미지 수 ▼', (await people()).slice(0, 2).join());

    // ---- 저장하지 못할 때
    await press('[data-easy-people-edit="extra"]'); await sleep(300);
    refuse = true;
    await act('kurosaki karin', 'nobody'); await sleep(900);
    ok('when it cannot be kept, the list goes back and says so', Boolean(await page.$(row('kurosaki karin'))) && await page.evaluate(() => document.body.innerText.includes('고친 것을 저장하지 못해서 이전 상태로 되돌렸어요')));
    refuse = false;

    // ---- 되돌리기
    await press(`${row('kurosaki ichigo')} [data-easy-person-out="이치고"]`); await sleep(500);
    ok('one that was put into another stands by itself again', (await people()).includes('이치고 2장') && (await people()).includes('검은 이치고 3장'));
    await press('[data-easy-people-reset]'); await app.asked(); await app.answerNo(); await sleep(400);
    const no = (await people()).includes('검은 이치고 3장');
    await press('[data-easy-people-reset]'); await app.asked(); await app.answerYes(); await sleep(700);
    const all = await people();
    ok('고친 것 모두 되돌리기 asks first, and then it is the list of the names again; the module keeps its own', no && all.includes('Kurosaki Ichigo 3장') && all.includes('female 4장') && JSON.stringify(await readKept()) === JSON.stringify({ 'module:m-family': { split: ['sato'] } }), `${no} ${all.slice(0, 3)} ${JSON.stringify(await readKept())}`);
    await page.keyboard.press('Escape'); await sleep(300);
    ok('Esc ends the changing first, and the panel stays', !(await page.$('[data-easy-people-note]')) && Boolean(await page.$('[data-easy-side-assets]')));

    // ---- 이름에서 자동으로 나뉜 것: 한 번에 되돌리기, 다시 나누기, 합친 것을 바꾼 이름으로 찾기
    await choosePlace('module');
    ok('names that tell what each one wears: read from the names alone, each of these is a row', (await people(WORN)).join() === 'ellen_school 3장,ellen_swim 3장,mika_maid 3장,mika_kimono 3장,rin 3장', (await people(WORN)).join());
    await press('[data-easy-people-edit="module:m-worn"]'); await sleep(350);
    const canJoin = await page.$$eval(`${WORN} [data-easy-person]`, rows => rows.filter(row => row.querySelector('[data-easy-person-join]')).map(row => row.dataset.easyPerson).join());
    await act('ellen swim', 'join', WORN);
    ok('나눈 것 되돌리기 is there for what was split by itself, and one press makes one row of all of them; the others stay', canJoin === 'ellen school,ellen swim,mika maid,mika kimono' && (await people(WORN)).join() === 'ellen 6장,mika_maid 3장,mika_kimono 3장,rin 3장', `${canJoin} | ${await people(WORN)}`);
    await act('ellen', 'split', WORN); const apart = await people(WORN);
    await act('ellen school', 'join', WORN);
    ok('it can be split again by hand, and put back again', apart.slice(0, 2).join() === 'ellen_school 3장,ellen_swim 3장' && (await people(WORN))[0] === 'ellen 6장', `${apart} | ${(await people(WORN))[0]}`);
    const rename = async (key, name) => { await act(key, 'rename', WORN); await until(() => page.$('#alert-input'), 5000); await page.$eval('#alert-input', box => box.select()); await page.type('#alert-input', name); await page.keyboard.press('Enter'); await sleep(700); };
    await rename('mika maid', '메이드 미카'); await rename('mika kimono', '기모노 미카'); await rename('rin', '린');
    await act('mika kimono', 'merge', WORN); await act('ellen', 'open', WORN);
    await search('기모노 미카'); const byName = await pictures(); await search('');
    ok('one that was put into another is found by the name it was given', byName.length === 3, byName.join());
    await act('rin', 'nobody', WORN); await search('린'); const inRest = await pictures(); await search('');
    ok('so is one that was sent to the rest', inRest.length === 3, inRest.join());
    await press(`${WORN} [data-easy-person-out="rin"]`); await sleep(500);
    await sleep(3000);
    const worn = (await readKept())?.['module:m-worn'];
    ok('kept with the rest, and still not a letter of the assets, the work and the modules changed', JSON.stringify(worn) === JSON.stringify({ names: { 'mika maid': '메이드 미카', 'mika kimono': '기모노 미카', rin: '린' }, into: { 'mika kimono': 'ellen' }, split: ['mika'], whole: ['ellen'] }) && await stored() === before, JSON.stringify(worn));
    await press('[data-easy-people-edit="module:m-worn"]'); await sleep(300);
    await choosePlace('extra');

    // ---- 다른 작품으로 가면 처음부터
    await act('female', 'open'); await sleep(300);
    await press('[data-easy-chat] [data-easy-go-home]'); await until(() => page.$('[data-easy-home]'), 8000);
    await openChat(); await sleep(500); await openImages(); await sleep(500);
    ok('back in the chat, the tab starts with the list', Boolean(await page.$('[data-easy-person]')));

    // ---- 고친 뒤에 에셋을 더 넣어도 고친 것이 남는가(앱을 닫고 바깥에서 넣는다), 폰
    await app.shut(); await sleep(8000);
    const again = await client(base).login(); const now = await again.readDb(); const which = now.db.modules.findIndex(item => item.id === 'm-worn');
    // (more for one that was put back into one, for one that has a name, and for another what so far only one that came apart wore)
    const added = ['ellen_coat', 'ellen_maid', 'rin_hat'].flatMap(who => set(who, MOODS));
    const put = (await again.patchDb([{ op: 'replace', path: `/modules/${which}/assets`, value: [...now.db.modules[which].assets, ...added] }], serverHash(now.db))).status;
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await app.open(); await openChat(); await sleep(600); await openImages(); await choosePlace('module'); await sleep(400);
    ok('assets added afterwards: what was named, put together or put back into one stays as it was left', put === 200 && (await people(WORN)).join() === 'ellen 15장,린 6장,메이드 미카 3장', `${put} ${await people(WORN)}`);
    const wide = () => page.evaluate(() => { const panel = document.querySelector('[data-easy-side] nav').getBoundingClientRect(); return [...document.querySelectorAll('[data-easy-person], .easy-people-act, [data-easy-people-sort], [data-easy-people-edit]')].every(item => { const box = item.getBoundingClientRect(); return box.left >= panel.left - 1 && box.right <= panel.right + 1; }); });
    await press('[data-easy-people-edit="module:m-worn"]'); await sleep(500);
    const wornFits = await wide();
    if (process.env.SHOT_WORN) await page.screenshot({ path: process.env.SHOT_WORN });
    await choosePlace('extra');
    if (process.env.SHOT_PHONE) { await sleep(1200); await page.screenshot({ path: process.env.SHOT_PHONE }); }
    await press('[data-easy-people-edit="extra"]'); await sleep(500);
    const fits = wornFits && await wide();
    if (process.env.SHOT_EDIT) await page.screenshot({ path: process.env.SHOT_EDIT });
    ok('on a phone everything fits its width, also while the list is changed', fits);
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
