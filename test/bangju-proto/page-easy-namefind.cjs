'use strict';
// 쓰는 작품의 "이름으로 Realm에서 찾기"(둘째 단계)와, 앱 안의 업데이트 팝업 — 실제 브라우저와 실제 앱(dist를 먼저 지어 둬야 한다).
// Realm의 답은 시험 브라우저 안에서 가짜로 끼워 넣는다(실제 Realm에는 아무것도 가지 않는다).
//   · 간편 홈 → "만든 사람" 창에 칸이 있고, 대상이 "Realm 번호도 없고 Realm 아이디도 비어 있는 쓰는 작품"인지. "찾기"를 누르기 전에는 아무것도 나가지 않는지
//   · 나가는 것이 작품 이름뿐인지(쿠키·주소 없이), 성인용 포함으로 먼저 보고 없으면 전체 이용가를 한 번 더 보는지
//   · 이름과 설명이 같으면 "거의 확실"로 미리 체크, 이름만 같으면 체크 없이 보여 주고, 여러 사람 것이면 건너뛰는지
//   · "체크한 N개 적기"가 체크한 작품의 Realm 아이디에만 적는지, 찾아 보고 적지 않은 작품은 넘긴 작품으로 적어 두는지
//   · "방금 적은 것 되돌리기", "넘긴 작품 다시 찾기"
//   · Realm이 연달아 답하지 않으면 멈추고, 그 작품들을 넘긴 것으로 치지 않는지
//   · 간편 설정의 "업데이트 확인"이 새 탭이 아니라 앱 위의 팝업 창으로 뜨고, 창 안의 화면이 비밀번호를 다시 묻지 않는지, 닫히는지
// 사용: node page-easy-namefind.cjs <base>   (seed2 자료 12개)
const { client, serverHash } = require('./h.cjs');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

(async () => {
    const api = await client(base).login();
    const read = await api.readDb();
    const db = async () => (await api.readDb()).db;
    const index = name => read.db.characters.findIndex(c => c.name === name);
    const idOf = name => read.db.characters[index(name)].chaId;
    const notes = '숲속의 마법사 이야기입니다. 처음 만나는 사람에게도 친절합니다.';
    const patched = await api.patchDb([
        { op: 'replace', path: `/characters/${index('Bot 0001')}/name`, value: '숲의 마법사' },
        { op: 'add', path: `/characters/${index('Bot 0001')}/creatorNotes`, value: notes },
        { op: 'replace', path: `/characters/${index('Bot 0002')}/name`, value: '달의 기사' },
        { op: 'replace', path: `/characters/${index('Bot 0003')}/name`, value: '같은 이름' },
        { op: 'replace', path: `/characters/${index('Bot 0004')}/name`, value: '번호 있는 봇' },
        { op: 'add', path: `/characters/${index('Bot 0004')}/realmId`, value: '4242' },
        { op: 'replace', path: `/characters/${index('Bot 0005')}/name`, value: '적어 둔 봇' },
        { op: 'add', path: `/characters/${index('Bot 0005')}/extentions`, value: { bangjuMakers: { community: '', realm: 'written-by-hand' } } },
    ], serverHash(read.db));
    ok('bots to look up, a bot with a Realm number and a bot with a Realm id written are put in', patched.status === 200, `status ${patched.status} ${patched.text || ''}`);
    const wizard = idOf('Bot 0001'); const knight = idOf('Bot 0002'); const twins = idOf('Bot 0003');
    const realmOf = async id => (await db()).characters.find(c => c.chaId === id)?.extentions?.bangjuMakers?.realm || '';

    // the fake Realm
    const realm = { asked: [], down: false };
    const cards = {
        '숲의 마법사': [{ id: 'r1', name: '숲의  마법사', authorname: 'kim', desc: `${notes} 그리고 더 긴 설명.`, img: 'r1.png' }, { id: 'r9', name: '숲의 마법사 외전', authorname: 'other', desc: '', img: '' }],
        '달의 기사': [{ id: 'r2', name: '달의 기사', authorname: 'lee', desc: '다른 설명', img: 'r2.png' }],
        '같은 이름': [{ id: 'r3', name: '같은 이름', authorname: 'park', desc: '', img: '' }, { id: 'r4', name: '같은 이름', authorname: 'choi', desc: '', img: '' }],
    };
    const app = await appPage(base, {
        onRequest: (request, url) => {
            if (url.includes('/hub-proxy/resource/')) { request.respond({ status: 404, body: '' }).catch(() => {}); return true; }
            if (!url.includes('/hub-proxy/realm/')) return false;
            const ask = decodeURIComponent(url.split('/hub-proxy/realm/')[1] || '');
            realm.asked.push({ ask, headers: request.headers() });
            if (realm.down) { request.respond({ status: 503, contentType: 'application/json', body: '{}' }).catch(() => {}); return true; }
            const name = (/^search==(.*) __shared&&/.exec(ask) || [])[1] || '';
            const nsfw = ask.includes('nsfw==true');
            // the knight is only in the all-ages list
            const found = name === '달의 기사' && nsfw ? [] : (cards[name] || []);
            request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(found) }).catch(() => {});
            return true;
        },
    });
    const { page, press, text } = app;
    ok('the app opens', await app.open());
    await page.evaluate(() => localStorage.setItem('tos2', 'true'));
    const skippedNow = () => page.evaluate(() => JSON.parse(localStorage.getItem('bangju.nameFindSkipped') || '[]'));
    // the "만든 사람" button is in the home's "옵션" row (opened by its menu)
    const openMakers = async () => {
        if (!(await page.$('[data-easy-makers-manage]'))) { await press('[data-easy-menu="tools"]'); await until(() => page.$('[data-easy-makers-manage]'), 5000); }
        await press('[data-easy-makers-manage]');
        return until(() => page.$('[data-easy-name-find]'), 10000);
    };

    // 1. the box; nothing goes out before "찾기"
    ok('the "만든 사람" window of the home has the name search', !!(await openMakers()));
    const note = await text('[data-easy-name-find-note]');
    const startLabel = await text('[data-easy-name-find-start]');
    ok('it counts the works in use with no Realm number and no Realm id written, and nothing went out yet', note.includes('빈 작품이 10개 있습니다') && note.includes('나가는 것은 작품 이름뿐입니다') && startLabel === '10개 찾기'
        && (await text('[data-easy-name-find-apply]')) === '체크한 0개 적기' && realm.asked.length === 0, `${note.slice(0, 80)} / ${startLabel} / asked ${realm.asked.length}`);

    // 2. the search
    await press('[data-easy-name-find-start]');
    const summary = await until(async () => { const said = await text('[data-easy-name-find-status]'); return said.includes('이번에 찾아 본 작품') ? said : ''; }, 60000);
    const asks = realm.asked.map(item => item.ask);
    const about = name => asks.filter(ask => ask.startsWith(`search==${name} __shared`)).map(ask => (/nsfw==(true|false)/.exec(ask) || [])[1]).join();
    ok('only the name of each work goes to Realm, with no cookie and no address of this page', asks.length > 0 && asks.every(ask => /^search==.+ __shared&&page==0&&nsfw==(true|false)&&sort==recommended&&web==other$/.test(ask))
        && realm.asked.every(item => !item.headers.cookie && !item.headers.referer && !item.headers['risu-auth'] && !item.headers.authorization) && !asks.some(ask => ask.includes('번호 있는 봇') || ask.includes('적어 둔 봇')), asks.slice(0, 3).join(' | '));
    ok('adult works are looked at first, and the all-ages list once more only when no work of that name was among them', about('숲의 마법사') === 'true' && about('달의 기사') === 'true,false' && about('같은 이름') === 'true' && about('Bot 0006') === 'true,false', `${about('숲의 마법사')} / ${about('달의 기사')} / ${about('Bot 0006')}`);
    const rows = await page.$$eval('[data-easy-name-find-row]', list => list.map(item => ({ id: item.dataset.easyNameFindRow, checked: item.querySelector('[data-easy-name-find-check]').checked, mark: item.querySelector('[data-easy-name-find-mark]').textContent.trim(), by: item.querySelector('[data-easy-name-find-by]').textContent.trim(), link: item.querySelector('a').href })));
    const many = await page.$$eval('[data-easy-name-find-many]', list => list.map(item => item.textContent.trim()));
    ok('the same name and description is "거의 확실" and checked; the same name alone is shown unchecked; the same name by several people is passed over', rows.length === 2
        && JSON.stringify(rows.find(row => row.id === wizard)) === JSON.stringify({ id: wizard, checked: true, mark: '거의 확실 (이름과 설명이 같음)', by: 'by kim', link: 'https://realm.risuai.net/character/r1' })
        && JSON.stringify(rows.find(row => row.id === knight)) === JSON.stringify({ id: knight, checked: false, mark: '이름만 같음 — 보고 고르세요', by: 'by lee', link: 'https://realm.risuai.net/character/r2' })
        && many.length === 1 && many[0] === '같은 이름 — 같은 이름의 작품이 Realm에 여러 사람 것으로 있어 건너뜁니다 (by park, by choi)', JSON.stringify({ rows, many }));
    ok('it says what it found, and nothing is written yet', summary === '이번에 찾아 본 작품 10개: 후보를 찾은 작품 2개, Realm에서 못 찾은 작품 7개, 같은 이름이 여럿이라 건너뛴 작품 1개. 체크한 것만 적습니다.'
        && (await text('[data-easy-name-find-apply]')) === '체크한 1개 적기' && (await realmOf(wizard)) === '' && (await skippedNow()).length === 0, summary);

    // 3. writing the checked one
    await press('[data-easy-name-find-apply]');
    const written = await until(async () => (await realmOf(wizard)) === 'kim', 20000);
    const said = await text('[data-easy-name-find-status]');
    const skipped = await skippedNow();
    ok('"체크한 1개 적기" writes the Realm id of that work only', written === true && (await realmOf(knight)) === '' && (await realmOf(twins)) === '' && said === '이름으로 찾아 채우기: Realm 아이디를 적은 작품 1개. 체크한 작품에만 적었습니다.', said);
    ok('the works that were looked up and not written are remembered as passed over, and are not offered again', skipped.length === 9 && skipped.includes(knight) && skipped.includes(twins) && !skipped.includes(wizard)
        && (await text('[data-easy-name-find-note]')).includes('빈 작품이 0개') && (await text('[data-easy-name-find-reset]')) === '넘긴 작품 9개 다시 찾기' && (await page.$eval('[data-easy-name-find-start]', item => item.disabled)) === true, JSON.stringify(skipped.length));

    // 4. undo, and looking again
    await press('[data-easy-name-find-undo]');
    const undone = await until(async () => (await realmOf(wizard)) === '', 20000);
    ok('"방금 적은 것 되돌리기" takes it back', undone === true && (await text('[data-easy-name-find-status]')) === '되돌렸습니다: 작품 1개' && !(await page.$('[data-easy-name-find-undo]')));
    await press('[data-easy-name-find-reset]');
    await sleep(300);
    ok('"넘긴 작품 다시 찾기" offers them all again', (await skippedNow()).length === 0 && (await text('[data-easy-name-find-start]')) === '10개 찾기' && !(await page.$('[data-easy-name-find-reset]')));

    // 5. Realm does not answer: it stops, and nothing is passed over
    realm.down = true;
    realm.asked = [];
    await press('[data-easy-name-find-start]');
    const stopped = await until(async () => { const now = await text('[data-easy-name-find-status]'); return now.startsWith('Realm이 답하지 않거나 거절해서 멈췄습니다') ? now : ''; }, 30000);
    ok('when Realm refuses three times in a row the search stops; those works are not counted as looked up', !!stopped && stopped.includes('이번에 찾아 본 작품 0개') && realm.asked.length === 3 && (await text('[data-easy-name-find-start]')) === '10개 찾기' && (await skippedNow()).length === 0, `${stopped} / asked ${realm.asked.length}`);
    realm.down = false;

    // 6. a second run: the checked "sure" one and one checked by hand
    await press('[data-easy-name-find-start]');
    await until(async () => (await text('[data-easy-name-find-status]')).includes('이번에 찾아 본 작품 10개'), 60000);
    await page.$eval(`[data-easy-name-find-row="${knight}"] [data-easy-name-find-check]`, item => item.click());
    await sleep(200);
    const twoLabel = await text('[data-easy-name-find-apply]');
    await press('[data-easy-name-find-apply]');
    const both = await until(async () => (await realmOf(wizard)) === 'kim' && (await realmOf(knight)) === 'lee', 20000);
    const final = await db();
    const emptyNote = await text('[data-easy-name-find-note]');
    ok('when no work is left to look up, the box is still there with its name and says so (it does not vanish)', (await text('[data-easy-name-find-title]')) === '이름으로 Realm에서 찾기'
        && emptyNote.startsWith('Realm 번호가 없고 Realm 아이디 칸이 빈 작품이 0개입니다. 지금 쓰는 작품 가운데에는 이름으로 찾을 것이 없습니다') && emptyNote.includes('보관함 화면의 "이름으로 Realm에서 찾기"'), emptyNote);
    ok('a work checked by hand is written too; a Realm id written before is never touched', twoLabel === '체크한 2개 적기' && both === true && final.characters.find(c => c.name === '적어 둔 봇').extentions.bangjuMakers.realm === 'written-by-hand'
        && !final.characters.find(c => c.name === '번호 있는 봇').extentions?.bangjuMakers?.realm, twoLabel);

    // 7. the update screen as a popup over the app
    ok('the app opens again', await app.open());
    const tabsBefore = (await app.browser.pages()).length;
    await page.evaluate(() => document.querySelector('button[aria-label="간편 모드 설정"]').click());
    await page.waitForSelector('[data-easy-open-update]', { timeout: 10000 });
    await page.click('[data-easy-open-update]');
    const popup = await until(() => page.$eval('#bangju-update-popup', node => node.open).catch(() => false), 8000);
    const frame = await until(async () => page.frames().find(item => item.url().includes('/bangju/update?in=app')), 8000);
    const inside = frame ? await until(() => frame.$eval('#main', node => !node.classList.contains('hidden')).catch(() => false), 20000) : false;
    const insideLooks = frame ? await frame.evaluate(() => ({ login: !document.getElementById('login').classList.contains('hidden'), links: [...document.querySelectorAll('header a')].filter(link => getComputedStyle(link).display !== 'none').length, forget: Boolean(document.getElementById('forgetDevice')) })) : null;
    ok('"업데이트 확인" opens the update screen in a popup over the app — no new tab, and the app stays where it was', popup === true && !!frame && (await app.browser.pages()).length === tabsBefore && !!(await page.$('[data-easy-open-update]')), `tabs ${tabsBefore} -> ${(await app.browser.pages()).length}`);
    ok('the screen inside uses the app\'s sign-in (no password asked), and shows no links to other pages', inside === true && insideLooks?.login === false && insideLooks?.links === 0 && insideLooks?.forget === false, JSON.stringify(insideLooks));
    // the words inside can be read: the screen paints its own background (it used to leave it to the frame, and light words stood on a white frame)
    const readable = () => {
        const numbers = text => (String(text).match(/[\d.]+/g) || []).map(Number);
        const light = ([r, g, b]) => { const part = value => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b); };
        const back = numbers(getComputedStyle(document.documentElement).backgroundColor);
        const words = numbers(getComputedStyle(document.querySelector('#main h2') || document.body).color);
        const a = light(back), b = light(words);
        return { painted: back.length < 4 || back[3] === 1, ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 10) / 10, back: back.join(), words: words.join() };
    };
    const colours = [];
    for (const scheme of ['dark', 'light']) {
        await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
        await sleep(300);
        colours.push({ scheme, ...(await frame.evaluate(readable)) });
    }
    await page.emulateMediaFeatures([]);
    ok('the words inside the popup can be read, with a dark and with a light colour scheme: the screen paints its own background', colours.every(item => item.painted && item.ratio >= 4.5), JSON.stringify(colours));
    await page.$eval('#bangju-update-popup [data-bangju-update-close]', item => item.click());
    const closed = await until(async () => !(await page.$eval('#bangju-update-popup', node => node.open)) && (await page.$eval('#bangju-update-frame', node => node.src)) === 'about:blank', 5000);
    ok('"닫기" closes the popup and lets go of the screen inside', closed === true);

    ok('no script errors', app.errors.length === 0, app.errors.join(' | '));
    await app.browser.close();
})().catch(error => { console.error('CRASH', error); console.log('TEST CRASHED'); process.exit(1); });
