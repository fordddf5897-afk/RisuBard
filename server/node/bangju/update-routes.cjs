'use strict';

// 방주 업데이트 확인(U2, 안 A). 이 서버는 스스로 업데이트하지 않는다. 화면이 보여 줄 것만 알려 준다:
// 지금 돌고 있는 설치본이 무엇인지, 그리고 이 NAS에서 돌았던 이전 설치본들.
// 새 버전이 있는지와 위험도, 본 코드의 가장 새 설치본은 화면이 GitHub에서 직접 읽는다
// (공개 저장소의 bangju-status 가지에 작업들이 적어 둔 파일. 비밀 값이 필요 없다).
//
//   GET /bangju/update            화면
//   GET /api/bangju/update/info   지금 설치본과 이전 설치본 기록, 설치본마다 바뀐 것과 있는 곳, 직접 고친 곳 (로그인 필요)

const fs = require('node:fs');
const path = require('node:path');

const HISTORY_FILE = 'bangju/update/history.json';
const HISTORY_LIMIT = 20;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

// build-info.json is written by the image workflows; a build without it predates this screen.
function readBuildInfo(file) {
    try {
        const info = JSON.parse(fs.readFileSync(file, 'utf8'));
        const text = value => (typeof value === 'string' ? value : '');
        return {
            commit: text(info.commit),
            builtAt: text(info.builtAt),
            repository: REPOSITORY.test(text(info.repository)) ? info.repository : '',
            tag: text(info.tag),
            kind: ['main', 'test', 'trial'].includes(info.kind) ? info.kind : (info.commit ? 'test' : ''),
        };
    } catch { return null; }
}

function readAppVersion() {
    try { return String(JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).version || ''); } catch { return ''; }
}

// Every image that ran on this data folder, newest last, so a rollback can name the image it goes back to.
function recordInstall(dataRoot, build, appVersion, now = new Date()) {
    const file = path.join(dataRoot, HISTORY_FILE);
    let history = [];
    try {
        const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (Array.isArray(stored?.installs)) history = stored.installs.filter(item => item && typeof item.tag === 'string');
    } catch { /* first run with this feature */ }
    if (!build?.tag || history.at(-1)?.tag === build.tag) return history;
    history.push({ tag: build.tag, commit: build.commit, kind: build.kind, appVersion, builtAt: build.builtAt, firstRunAt: now.toISOString() });
    history = history.slice(-HISTORY_LIMIT);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify({ schemaVersion: 1, installs: history }, null, 2)}\n`);
    fs.renameSync(temporary, file);
    return history;
}

// 설치본마다 "바뀐 것과 있는 곳"(changes.json). 이 설치본에 든 파일을 읽기만 한다: 밖에서 받아 오지 않고, 저장 자료와도 상관없다.
// 모양이 어긋난 줄은 버린다(없는 것을 지어내지 않는다). 파일이 없거나 깨졌으면 빈 목록이다.
const CHANGES_LIMIT = 200; // 묶음마다 하나씩 는다. 12였을 때는 13번째부터 맨 옛것이 말없이 빠졌다.
const CHANGE_ITEMS_LIMIT = 20;
const short = (value, most) => (typeof value === 'string' ? value.trim().slice(0, most) : '');
function readChanges(file = path.join(__dirname, 'changes.json')) {
    let stored;
    try { stored = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
    if (!Array.isArray(stored?.releases)) return [];
    const releases = [];
    for (const release of stored.releases) {
        if (!release || typeof release !== 'object' || !Array.isArray(release.items)) continue;
        const items = [];
        for (const item of release.items) {
            const what = short(item?.what, 300);
            if (what) items.push({ what, where: short(item?.where, 300) });
            if (items.length >= CHANGE_ITEMS_LIMIT) break;
        }
        if (!items.length) continue;
        releases.push({ id: short(release.id, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(release.date) ? release.date : '', items });
        if (releases.length >= CHANGES_LIMIT) break;
    }
    return releases;
}

// RisuBard의 원래 파일 중 방주가 직접 고친 곳(touched.json). 이 설치본에 든 파일을 읽기만 한다.
// 목록이 맞는지는 시험(src/ts/easyMode/touchedFiles.test.ts)이 파일에 붙은 표시와 견준다.
const TOUCHED_GROUPS = ['screen', 'model', 'server'];
function readTouched(file = path.join(__dirname, 'touched.json')) {
    let stored;
    try { stored = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
    if (!Array.isArray(stored?.places)) return [];
    return stored.places.slice(0, 200).map(place => ({ file: short(place?.file, 200), group: place?.group, where: short(place?.where, 80), what: short(place?.what, 300) }))
        .filter(place => place.file && place.where && place.what && TOUCHED_GROUPS.includes(place.group));
}

function registerBangjuUpdateRoutes(app, { auth, dataRoot, logger }) {
    // 검증 스크립트용: 다른 지은 정보 파일을 읽게 한다.
    const buildInfoPath = process.env.BANGJU_BUILD_INFO || path.join(__dirname, 'build-info.json');
    const build = readBuildInfo(buildInfoPath);
    const appVersion = readAppVersion();
    // 검증 스크립트용: 다른 목록 파일을 읽게 한다.
    const changes = readChanges(process.env.BANGJU_CHANGES || undefined);
    const touched = readTouched(process.env.BANGJU_TOUCHED || undefined);
    let history = [];
    try { history = recordInstall(dataRoot, build, appVersion); }
    catch (error) { logger?.warn?.('[Bangju update] Could not record this install', error); }

    const pagePath = path.join(__dirname, 'update-page.html');
    app.get('/bangju/update', (req, res) => {
        res.set('Cache-Control', 'no-store').type('html').send(fs.readFileSync(pagePath));
    });

    app.get('/api/bangju/update/info', async (req, res) => {
        if (!await auth(req, res)) return;
        res.set('Cache-Control', 'no-store').json({
            appVersion,
            build,
            // Where the screen looks: the fork this image was built from, and the files the workflows leave there.
            repository: build?.repository || '',
            statusBranch: 'bangju-status',
            statusFile: 'update-check.json',
            imageFile: 'main-image.json',
            checkWorkflow: 'bangju-update-check.yml',
            mergeWorkflow: 'easy-mode-sync.yml',
            history,
            // 이 설치본에 든 "바뀐 것과 있는 곳". 맨 앞이 이번 설치본의 것이다.
            changes,
            // RisuBard의 원래 파일 중 방주가 직접 고친 곳. 새 버전이 같은 곳을 바꾸는지는 화면이 확인 결과와 견준다.
            touched,
        });
    });
}

module.exports = { registerBangjuUpdateRoutes, readBuildInfo, recordInstall, readChanges, readTouched };
