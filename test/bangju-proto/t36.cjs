'use strict';
// 보관함의 것을 앱의 백업에 담기는 폴더로 옮겨 오기(g38): 모듈·플러그인 보관함(addon-archive.cjs)과 번역 이름(names.cjs).
//   - 예전 자리(bangju/addons, bangju/names.json)의 것이 새 자리로 오는지, 글자 하나까지 그대로인지, 두 번 켜도 그대로인지
//   - 같은 것이 양쪽에 있으면(예전 설치본으로 되돌려 쓰다가 다시 올린 때) 나중 것을 쓰고, 다른 하나는 지우지 않고 따로 두는지
//   - 번역 이름: 예전 설치본이 읽는 자리에도 한 벌 있는지, 예전 설치본이 적은 것을 이어받는지, 백업을 되돌려 파일이 바뀌면 그것을 읽는지,
//     번역 이름이 안 든 옛 백업을 되돌렸을 때와 파일이 깨졌을 때 잃지 않는지
// 사용: node t36.cjs   (서버 없이 임시 폴더에서 돈다)
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { createAddonArchive, keyOf } = require('../../server/node/bangju/addon-archive.cjs');
const { createNames } = require('../../server/node/bangju/names.cjs');
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };
const quiet = { info() {}, warn() {}, error() {} };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-t36-'));
const at = (...parts) => path.join(root, ...parts);
const names = folder => { try { return fs.readdirSync(folder).sort(); } catch { return []; } };
const moduleOf = (id, text) => ({ name: `모듈 ${id}`, id, description: '', lorebook: [{ key: 'a', content: text }], regex: [], trigger: [], assets: [] });

// --- 모듈·플러그인 보관함
const older = at('one/bangju/addons'); const here = at('one/risubard/bangju-archive/addons');
const before = createAddonArchive({ directory: older, logger: quiet });          // as an earlier version kept them
before.keep('modules', { name: '모듈 m1', record: moduleOf('m1', '첫 글') }, 1000);
before.keep('modules', { name: '모듈 m2', record: moduleOf('m2', '둘째 글') }, 1000);
before.keep('plugins', { name: '도구', record: { name: '도구', script: '//', enabled: true } }, 1000);
before.keep('plugin-stored', { name: '도구', record: { name: '도구', stored: { k: 1 }, owners: {} } }, 1000);
before.keep('plugin-previous', { name: '도구', record: { name: '도구', script: '// 0' } }, 1000);
const bytes = fs.readFileSync(path.join(older, 'modules', `${keyOf('m1')}.json`));
const moved = createAddonArchive({ directory: here, olderDirectory: older, logger: quiet });
ok('what an earlier version kept is moved to the new place, all four kinds', moved.list('modules').items.length === 2 && moved.list('plugins').items.length === 1 && moved.list('plugin-stored').items.length === 1 && moved.list('plugin-previous').items.length === 1,
    ['modules', 'plugins', 'plugin-stored', 'plugin-previous'].map(kind => moved.list(kind).items.length).join());
ok('letter for letter, and nothing is left in the old place', fs.readFileSync(path.join(here, 'modules', `${keyOf('m1')}.json`)).equals(bytes) && !fs.existsSync(older), names(at('one/bangju')).join());
const second = createAddonArchive({ directory: here, olderDirectory: older, logger: quiet });
ok('starting again changes nothing', second.list('modules').items.length === 2 && second.read('modules', keyOf('m2')).record.lorebook[0].content === '둘째 글');

// back to an earlier version for a while: it kept m1 again (later), m2 again (the very same), and an older copy of the plugin turned up
const again = createAddonArchive({ directory: older, logger: quiet });
again.keep('modules', { name: '모듈 m1', record: moduleOf('m1', '되돌려 쓰는 동안 고친 글') }, 5000);
again.keep('modules', { name: '모듈 m2', record: moduleOf('m2', '둘째 글') }, 1000);
again.keep('plugins', { name: '도구', record: { name: '도구', script: '// 옛것', enabled: false } }, 500);
const third = createAddonArchive({ directory: here, olderDirectory: older, logger: quiet });
const aside = kind => names(at('one/bangju/addons-aside', kind));
ok('the same item in both places: the later one is used', third.read('modules', keyOf('m1')).record.lorebook[0].content === '되돌려 쓰는 동안 고친 글' && third.read('plugins', keyOf('도구')).record.script === '//', third.read('plugins', keyOf('도구')).record.script);
ok('the other one is not thrown away but put aside; two that are the same are one', aside('modules').length === 1 && aside('plugins').length === 1 && third.list('modules').items.length === 2
    && fs.readFileSync(at('one/bangju/addons-aside/modules', aside('modules')[0])).equals(bytes) && !fs.existsSync(older), `${aside('modules').join()} | ${aside('plugins').join()}`);
const empty = createAddonArchive({ directory: at('two/new'), olderDirectory: at('two/old'), logger: quiet });
ok('with nothing in the old place nothing is made', empty.list('modules').items.length === 0 && !fs.existsSync(at('two')));

// --- 번역 이름
const file = at('three/risubard/bangju-archive/names.json'); const copy = at('three/bangju/names.json');
createNames({ file: copy, logger: quiet }).set({ a: '가', b: '나' }, 1000);     // as an earlier version wrote them
const book = createNames({ file, copy, logger: quiet });
ok('names an earlier version wrote are taken over, with the step back', JSON.stringify(book.all()) === '{"a":"가","b":"나"}' && book.lastChange()?.count === 2 && fs.existsSync(file), JSON.stringify(book.all()));
book.set({ c: '다' }, 2000);
const olderReads = JSON.parse(fs.readFileSync(copy, 'utf8'));
ok('an earlier version, if gone back to, finds the same names in its own place', olderReads.version === 1 && olderReads.names.c === '다' && Object.keys(olderReads.names).length === 3, JSON.stringify(olderReads));
// gone back: the earlier version writes its own file (without the mark), then the new one starts again
fs.writeFileSync(copy, JSON.stringify({ version: 1, names: { a: '가', b: '되돌려 쓰는 동안 고친 이름', c: '다' }, undo: null }));
const returned = createNames({ file, copy, logger: quiet });
ok('names written while an earlier version ran are kept when the new one comes back', returned.all().b === '되돌려 쓰는 동안 고친 이름' && JSON.parse(fs.readFileSync(file, 'utf8')).names.b === '되돌려 쓰는 동안 고친 이름', JSON.stringify(returned.all()));
// a backup is restored while the server runs: another file stands in its place
fs.writeFileSync(file, JSON.stringify({ version: 1, names: { a: '백업의 이름' }, undo: null }));
ok('a restored backup is read at once, and the next name is added to it, not to what was there before', JSON.stringify(returned.all()) === '{"a":"백업의 이름"}'
    && returned.set({ d: '라' }).changed === 1 && JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')).names) === '{"a":"백업의 이름","d":"라"}', fs.readFileSync(file, 'utf8'));
// a backup from before g38 has no names in it: the folder is replaced and the file is gone
fs.rmSync(file);
ok('after restoring a backup from before this version the names are still there', JSON.stringify(returned.all()) === '{"a":"백업의 이름","d":"라"}' && JSON.stringify(createNames({ file, copy, logger: quiet }).all()) === '{"a":"백업의 이름","d":"라"}', JSON.stringify(returned.all()));
returned.set({ e: '마' });
fs.writeFileSync(file, '{"version":1,"names":{"a":"반만');
const damaged = createNames({ file, copy, logger: quiet });
ok('a damaged file is put aside and the second copy is read', damaged.all().e === '마' && names(path.dirname(file)).includes('names.json.broken'), names(path.dirname(file)).join());
fs.rmSync(root, { recursive: true, force: true });
