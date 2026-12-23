'use strict';
// 휴대폰에서 끝까지 못 연 것도 NAS에 남는지(g43), 실제 앱으로 본다. 테일스케일의 https(tailscale serve)처럼 앞에서 이어 주는 것을 하나 두고,
// 거기서 저장 자료를 받는 속도를 늦추거나 멈춘다.
//   · https로 이어 준 주소로 연 휴대폰의 기록이 오는지  · 받다가 멈추면 5초 뒤 "못 엶"이 PC에서 보이는지, 다음에 열어도 한 줄인지
//   · 오래 걸려도 끝까지 열리면 그 줄이 진짜 기록으로 바뀌는지  · 비밀번호를 기다린 시간은 걸린 시간에서 빠지는지
// 사용: node page-start-phone.cjs <base> <root>   (seed2 자료 12개)
const fs = require('node:fs'); const http = require('node:http'); const https = require('node:https'); const path = require('node:path'); const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { appPage, until, sleep } = require('./app-page.cjs');
const [base, root] = process.argv.slice(2);
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';
const HOST = 'nas.tail1234.ts.net';

(async () => {
    const file = path.join(root, 'bangju/startup-log.json');
    const gathered = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).runs; } catch { return []; } };
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-tls-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${HOST}`, '-keyout', path.join(folder, 'k.pem'), '-out', path.join(folder, 'c.pem')], { stdio: 'ignore' });
    // how the save data comes through: 'free', or its first part and then nothing until it is set free
    const road = { save: 'free', waiting: [] };
    const free = () => { road.save = 'free'; road.waiting.splice(0).forEach(go => go()); };
    const saveKey = Buffer.from('database/database.bin').toString('hex');
    const front = https.createServer({ key: fs.readFileSync(path.join(folder, 'k.pem')), cert: fs.readFileSync(path.join(folder, 'c.pem')) }, (req, res) => {
        const to = http.request(base + req.url, { method: req.method, headers: { ...req.headers, 'x-forwarded-for': '100.101.102.103', 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'https', 'tailscale-user-login': 'someone@example.com' } }, answer => {
            res.writeHead(answer.statusCode, answer.headers);
            if (road.save === 'free' || !req.url.startsWith('/api/read') || req.headers['file-path'] !== saveKey) { answer.pipe(res); return; }
            answer.once('data', piece => { res.write(piece.subarray(0, 4000)); answer.pause(); road.waiting.push(() => { res.write(piece.subarray(4000)); answer.pipe(res); }); });
        });
        to.on('error', () => res.destroy());
        res.on('close', () => to.destroy());
        req.pipe(to);
    });
    await new Promise(done => front.listen(0, '127.0.0.1', done));
    const address = `https://${HOST}:${front.address().port}`;
    const phone = await appPage(address, { width: 412, height: 915, chromeArgs: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`, '--ignore-certificate-errors', '--no-proxy-server'] });
    await phone.page.setUserAgent(PHONE);

    ok('the app opens on a phone through an https address that Tailscale would serve', await phone.open());
    await until(() => gathered().length === 1, 15000);
    ok('its start reaches the NAS, known as a phone through Tailscale', gathered().length === 1 && gathered()[0].device === 'phone-android' && gathered()[0].route === 'tailscale' && !gathered()[0].unfinished, JSON.stringify(gathered()));

    // ---- the save data stops on the way
    await phone.shut();
    road.save = 'stop';
    await phone.page.goto(`${address}/?easy`, { waitUntil: 'domcontentloaded' });
    await until(() => road.waiting.length > 0, 20000);
    await until(() => gathered().length === 2, 15000);
    const stuck = gathered().find(run => run.unfinished);
    ok('stuck on the way, it is told all the same while the phone still waits: how long, and how much had come', Boolean(stuck) && stuck.route === 'tailscale' && stuck.totalMs >= 4000 && stuck.bytes > 0 && stuck.bytes < 200000, JSON.stringify(stuck));
    await sleep(2500);
    await phone.shut();
    road.waiting.length = 0;

    const pc = await appPage(base);
    await pc.open();
    await until(() => gathered().length === 3, 15000);
    const look = async () => {
        await until(() => pc.page.$('button[aria-label="간편 모드 설정"]'), 10000);
        await pc.press('button[aria-label="간편 모드 설정"]');
        await until(() => pc.page.$('[data-easy-startup-group="phone-android/tailscale"]'), 15000);
        return { group: await pc.text('[data-easy-startup-group="phone-android/tailscale"]'), lines: await pc.page.$$eval('[data-easy-startup-run]', items => items.map(item => item.innerText.replace(/\s+/g, ' ').trim())), me: await pc.text('[data-easy-startup-me]') };
    };
    const seen = await look();
    if (process.env.BANGJU_SHOT) { await pc.page.$eval('[data-easy-startup-section]', item => item.scrollIntoView({ block: 'start' })); await sleep(300); await pc.page.screenshot({ path: process.env.BANGJU_SHOT }); }
    ok('the PC shows it: one start that was finished, and one that was not', /^휴대폰 \(안드로이드\) · 테일스케일 2번 보통 [\d.]+초 · 끝까지 못 연 것 1번/.test(seen.group) && seen.lines.some(line => /못 엶 휴대폰 \(안드로이드\) · 테일스케일 · [\d.]+초까지 기다렸고 저장 자료는 .+까지 받음 · 앱이 다 켜지기 전에 닫혔거나 아직 켜지는 중/.test(line)), `${seen.group} / ${seen.lines.join(' | ')}`);
    ok('the settings also say what this very device counts as', /^PC .+ · 서버 자신$/.test(seen.me), seen.me);
    await pc.browser.close();

    // ---- opened again: the start that failed is still one line, with what was known last
    road.save = 'free';
    ok('the phone opens the app after all', await phone.open());
    await until(() => gathered().filter(run => run.route === 'tailscale').length === 3, 15000);
    await sleep(1000);
    const after = gathered().filter(run => run.route === 'tailscale');
    ok('the failed start is not told as a second one', after.length === 3 && after.filter(run => run.unfinished).length === 1 && after.find(run => run.unfinished).totalMs >= stuck.totalMs, JSON.stringify(after.map(run => [run.totalMs, run.unfinished])));
    const onPhone = await phone.page.evaluate(() => JSON.parse(localStorage.getItem('bangju.startup.log')).length);
    ok('the phone\'s own record has the three starts as well', onPhone === 3 && !(await phone.page.evaluate(() => localStorage.getItem('bangju.startup.open'))), String(onPhone));

    // ---- slow, but it gets there: "still opening" becomes the real line
    await phone.shut();
    road.save = 'stop';
    await phone.page.goto(`${address}/?easy`, { waitUntil: 'domcontentloaded' });
    await until(() => road.waiting.length > 0, 20000);
    const opening = Boolean(await until(() => gathered().filter(run => run.unfinished).length === 2, 15000));
    free();
    await until(() => phone.page.$('[data-easy-home]'), 30000);
    await until(() => gathered().filter(run => run.unfinished).length === 1, 15000);
    const last = gathered().filter(run => run.route === 'tailscale').sort((a, b) => b.at - a.at);
    ok('a slow start is first told as still opening, and becomes a finished one: one line, not two', opening && last.length === 4 && !last[0].unfinished && last[0].totalMs > 5000, JSON.stringify(last.map(run => [run.totalMs, run.unfinished])));
    ok('the address is written nowhere', !fs.readFileSync(file, 'utf8').includes('ts.net') && !fs.readFileSync(file, 'utf8').includes('100.101'));
    ok('no error on the phone', phone.errors.length === 0, phone.errors.join(' | '));
    await phone.browser.close();

    // ---- the password stands on the screen for a while
    fs.rmSync(file, { force: true });
    const slow = await appPage(base);
    await slow.page.goto(`${base}/?easy`, { waitUntil: 'domcontentloaded' });
    const prompt = Boolean(await until(() => slow.page.$('#alert-input'), 20000));
    await sleep(9000);
    await slow.page.type('#alert-input', 'test1234');
    await slow.page.keyboard.press('Enter');
    await until(() => slow.page.$('[data-easy-home]'), 30000);
    await until(() => gathered().length === 1, 15000);
    const typed = gathered()[0] || {};
    ok('the time the password waited for its answer is not counted as opening the app, and is told apart', prompt && typed.waitedMs >= 8500 && typed.waitedMs < 14000 && typed.totalMs < 9000, JSON.stringify(typed));
    await slow.browser.close();
    front.close(); front.closeAllConnections?.();
})().catch(error => { console.error('CRASHED', error); process.exit(1); });
