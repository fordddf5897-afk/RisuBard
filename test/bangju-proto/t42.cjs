'use strict';
// 전체 점검(run-all.sh)이 시험을 빠뜨리지 않고 세는지. 세는 부분(counting.sh)만 불러서, 가짜 서버와 가짜 시험으로 본다.
//   · 서버가 뜨지 않거나 가짜 자료를 넣지 못해서 돌리지 못한 시험이, 그 시험의 이름과 이유로 실패에 들어가는지
//   · 시험이 실패했을 때, 도중에 멈췄을 때, PASS를 하나도 말하지 않았을 때 실패로 세는지
//   · 다 돌린 것은 통과로 한 번만 세는지
//   · run-all.sh에 적힌 시험 파일이 모두 있는지, 시험 파일 가운데 run-all.sh에 없는 것이 여기 적어 둔 것뿐인지
// 사용: node t42.cjs   (서버가 필요 없다)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const ok = (label, pass, detail = '') => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`); if (!pass) process.exitCode = 1; };

const box = fs.mkdtempSync(path.join(os.tmpdir(), 'bangju-counting-'));
try {
    fs.copyFileSync(path.join(__dirname, 'counting.sh'), path.join(box, 'counting.sh'));
    const script = (name, body) => fs.writeFileSync(path.join(box, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
    // (a server that comes up unless it is told not to, and one that is stopped: each stop is written down)
    script('srv.sh', '[ "$NO_SERVER" = 1 ] && exit 1\nexit 0');
    script('stop.sh', 'echo "$1" >> stopped.txt');
    fs.writeFileSync(path.join(box, 'seed2.cjs'), "process.exit(process.argv[3] === '13' ? 1 : 0)");
    script('good.sh', 'echo "PASS  one"; echo "PASS  two"');
    script('bad.sh', 'echo "PASS  one"; echo "FAIL  two"; exit 1');
    script('crash.sh', 'echo "PASS  one"; echo "TEST CRASHED"');
    script('silent.sh', 'echo "nothing was looked at"');
    const run = lines => {
        fs.writeFileSync(path.join(box, 'run.sh'), ['#!/bin/bash', 'WORK="$PWD"; PORT=100', '. ./counting.sh', ...lines, 'echo "[$PASSED $FAILED $SKIPPED]"; echo -e "$SUMMARY"'].join('\n'));
        fs.rmSync(path.join(box, 'stopped.txt'), { force: true });
        const out = spawnSync('bash', ['run.sh'], { cwd: box, encoding: 'utf8' }).stdout;
        return { counts: (out.match(/\[(\d+ \d+ \d+)\]/) || [])[1], summary: out.slice(out.lastIndexOf(']') + 1), stopped: fs.existsSync(path.join(box, 'stopped.txt')) ? fs.readFileSync(path.join(box, 'stopped.txt'), 'utf8').trim().split('\n').length : 0 };
    };

    const good = run(['start && seeded && check "좋은 시험" ./good.sh; finish', 'check "서버 없이 도는 시험" ./good.sh']);
    ok('tests that ran and passed are counted once each', good.counts === '2 0 0' && good.summary.includes('통과  좋은 시험 (2)') && good.stopped === 1, JSON.stringify(good));
    const noServer = run(['start NO_SERVER=1 && seeded && check "빠진 \'시험\' 하나" ./good.sh; finish', 'start && seeded && check "좋은 시험" ./good.sh; finish']);
    ok('a server that does not come up: the test left out is counted as failed, by its name and the reason, and the next one runs', noServer.counts === '1 1 0' && noServer.summary.includes("실패  빠진 '시험' 하나 (돌리지 못함: 서버가 뜨지 않음)"), JSON.stringify(noServer));
    const noData = run(["start && seeded 13 && check '작은따옴표로 적은 시험' ./good.sh; finish"]);
    ok('made-up data that cannot be put in: the same', noData.counts === '0 1 0' && noData.summary.includes('실패  작은따옴표로 적은 시험 (돌리지 못함: 자료를 넣지 못함)') && noData.stopped === 1, JSON.stringify(noData));
    const inLoop = run(['for t in a b; do', '  label="돌아가며 $t"', '  start NO_SERVER=$([ $t = b ] && echo 1) && seeded && check "$label" ./good.sh; finish', 'done']);
    ok('in a loop the name is the one of that turn', inLoop.counts === '1 1 0' && inLoop.summary.includes('실패  돌아가며 b (돌리지 못함'), JSON.stringify(inLoop));
    const bad = run(['check "실패한 시험" ./bad.sh', 'check "멈춘 시험" ./crash.sh', 'check "아무것도 보지 않은 시험" ./silent.sh', 'check "없는 시험" ./nowhere.sh']);
    ok('a test that fails, one that crashes, one that says PASS nowhere and one that is not there are all failures', bad.counts === '0 4 0', JSON.stringify(bad));

    // what run-all.sh names is there, and what is there is named by run-all.sh — apart from these, each with its reason
    const whole = fs.readFileSync(path.join(__dirname, 'run-all.sh'), 'utf8');
    const named = new Set([...whole.matchAll(/\b((?:page-[a-z-]+|t\d+)\.cjs)\b/g)].map(match => match[1]));
    for (const t of (whole.match(/for t in ([t\d ]+); do/) || ['', ''])[1].split(' ')) named.add(`${t}.cjs`);
    const there = fs.readdirSync(__dirname).filter(name => /^(page-[a-z-]+|t\d+)\.cjs$/.test(name));
    const LEFT_OUT = ['t5.cjs', 't6.cjs', 'page-extension.cjs'];
    ok('every test run-all.sh names is there', [...named].every(name => there.includes(name)), [...named].filter(name => !there.includes(name)).join());
    ok('every test that is there is in run-all.sh, apart from the ones written down here', there.filter(name => !named.has(name)).sort().join() === [...LEFT_OUT].sort().join(), there.filter(name => !named.has(name)).join());
} finally {
    fs.rmSync(box, { recursive: true, force: true });
}
