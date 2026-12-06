'use strict';
// 방주: 목록·섬네일 내려받기. 압축 파일 하나를 만든다. 읽기만 하고, 저장된 것은 아무것도 바꾸지 않는다.
//   그림/<이름 - Realm 아이디 - 커뮤 아이디>.jpg   봇마다 작은 표지 한 장. 표지가 없는 봇은 같은 이름의 .txt(이름, 만든 사람, 태그, 설명 앞부분)
//   목록.xlsx, 목록.csv                            한 줄에 봇 하나(엑셀에서 열어 보는 용도)
//   목록.html                                      NAS나 인터넷 없이 브라우저로 여는 보기 전용 표(그림, 찾기, 정렬)
//   읽어 보세요.txt                                무엇이 들어 있는지
// 이 파일은 계산과 묶기만 한다. 봇을 읽어 줄(rows)을 만드는 일은 archive-routes.cjs가 한다.
const fflate = require('fflate');

// --- file names
const FORBIDDEN = /[\\/:*?"<>|\x00-\x1f\x7f]/g;
function safeName(text, limit = 60) {
    const cleaned = String(text ?? '').normalize('NFC').replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '');
    return [...cleaned].slice(0, limit).join('').trim() || '';
}
const day = time => {
    const date = new Date(Number(time) || 0);
    if (!time || Number.isNaN(date.getTime())) return '';
    const two = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};
// "이름 - Realm 아이디 - 커뮤 아이디". With neither id: "이름 - 추가한 날짜". The same name twice: " (2)", " (3)" …
function namer() {
    const used = new Map();
    return row => {
        const makers = [safeName(row.realm, 40), safeName(row.community, 40)].filter(Boolean);
        const parts = [safeName(row.name) || '이름 없음', ...(makers.length ? makers : [day(row.addedAt)].filter(Boolean))];
        const base = parts.join(' - ');
        const key = base.toLocaleLowerCase();
        const count = (used.get(key) || 0) + 1;
        used.set(key, count);
        return count === 1 ? base : `${base} (${count})`;
    };
}
const fileBases = rows => rows.map(namer());

// --- the list as a table
const COLUMNS = [
    ['name', '이름'], ['realm', 'Realm 아이디'], ['community', '커뮤 아이디'], ['creator', '카드의 제작자'], ['folder', '폴더'], ['tags', '태그'],
    ['tokens', '토큰(대략)'], ['assets', '에셋 수'], ['megabytes', '용량(MB)'], ['chats', '채팅 수'],
    ['added', '추가한 날짜'], ['changed', '수정 날짜'], ['lastChat', '마지막 대화'], ['archived', '보관한 날짜'], ['file', '그림 파일'], ['id', '봇 번호'],
];
function tableOf(rows, files, withArchived) {
    const columns = COLUMNS.filter(([key]) => withArchived || key !== 'archived');
    const body = rows.map((row, at) => {
        const cells = {
            name: row.name || '', realm: row.realm || '', community: row.community || '', creator: row.creator || '', folder: row.folder || '', tags: (row.tags || []).join(', '),
            tokens: Number(row.tokens) || 0, assets: Number(row.assets) || 0, megabytes: Math.round((Number(row.bytes) || 0) / 10485.76) / 100, chats: Number(row.chats) || 0,
            added: day(row.addedAt), changed: day(row.changedAt), lastChat: day(row.lastChatAt), archived: day(row.archivedAt), file: files[at], id: row.id || '',
        };
        return columns.map(([key]) => cells[key]);
    });
    return { headers: columns.map(([, label]) => label), keys: columns.map(([key]) => key), body };
}

const BOM = String.fromCharCode(0xfeff);
function csv(table) {
    const cell = value => (typeof value === 'number' ? String(value) : `"${String(value).replace(/"/g, '""')}"`);
    return BOM + [table.headers, ...table.body].map(line => line.map(cell).join(',')).join('\r\n') + '\r\n';
}

// A plain .xlsx (one sheet, text and numbers, first row frozen): just enough for Excel, LibreOffice and Google Sheets to open it.
const xml = text => String(text).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function columnName(index) {
    let name = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
}
function xlsx(table) {
    const widths = { name: 30, realm: 18, community: 18, creator: 18, folder: 16, tags: 40, file: 44, id: 38 };
    const line = (cells, at) => `<row r="${at + 1}">` + cells.map((value, column) => {
        const ref = `${columnName(column)}${at + 1}`;
        if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
        return value === '' ? '' : `<c r="${ref}" t="inlineStr"${at === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    }).join('') + '</row>';
    const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        + '<cols>' + table.keys.map((key, at) => `<col min="${at + 1}" max="${at + 1}" width="${widths[key] || 12}" customWidth="1"/>`).join('') + '</cols>'
        + '<sheetData>' + [table.headers, ...table.body].map(line).join('') + '</sheetData>'
        + (table.body.length ? `<autoFilter ref="A1:${columnName(table.headers.length - 1)}${table.body.length + 1}"/>` : '')
        + '</worksheet>';
    const parts = {
        '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
            + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
        '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="목록" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        // style 1 = bold (the header row)
        'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
            + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
            + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>',
        'xl/worksheets/sheet1.xml': sheet,
    };
    return fflate.zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, fflate.strToU8(text)])), { level: 6 });
}

// The page that is opened without the NAS: the same table with the pictures beside it, a search box, and sorting by a click on a heading.
function html(table, rows, files, pictures, title) {
    const data = table.body.map((cells, at) => ({ cells, picture: pictures[at] ? `그림/${files[at]}.${pictures[at]}` : '', note: pictures[at] ? '' : `그림/${files[at]}.txt` }));
    const json = JSON.stringify({ headers: table.headers, rows: data }).replace(/</g, '\\u003c').replace(new RegExp('[' + String.fromCharCode(0x2028, 0x2029) + ']', 'g'), '');
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${xml(title)}</title>
<style>
  body { margin: 0; background: #202331; color: #E6E8F0; font: 14px/1.5 system-ui, "Malgun Gothic", sans-serif; }
  header { position: sticky; top: 0; z-index: 2; background: #292D3E; padding: 10px 16px; border-bottom: 1px solid #454B61; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  header b { font-size: 16px; }
  input { flex: 1 1 220px; min-width: 0; padding: 8px 10px; border-radius: 8px; border: 1px solid #454B61; background: #202331; color: inherit; font: inherit; }
  .wrap { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { padding: 6px 10px; border-bottom: 1px solid #353A4E; text-align: left; vertical-align: middle; white-space: nowrap; }
  th { position: sticky; top: 0; background: #292D3E; cursor: pointer; user-select: none; }
  td.wide { white-space: normal; min-width: 220px; max-width: 420px; }
  td.num { text-align: right; }
  img { width: 56px; height: 56px; object-fit: cover; border-radius: 8px; display: block; background: #353A4E; }
  .none { width: 56px; height: 56px; border-radius: 8px; background: #353A4E; display: grid; place-items: center; color: #8C92A8; font-size: 11px; text-decoration: none; }
  small { color: #8C92A8; }
</style></head>
<body>
<header><b>${xml(title)}</b><input id="find" type="search" placeholder="이름, 만든 사람, 태그, 폴더로 찾기"><small id="count"></small></header>
<div class="wrap"><table><thead><tr id="head"></tr></thead><tbody id="body"></tbody></table></div>
<script>
const data = ${json};
const wide = new Set(['태그', '이름']);
let order = { column: -1, way: 1 };
const head = document.getElementById('head'), body = document.getElementById('body');
head.append(Object.assign(document.createElement('th'), { textContent: '그림' }));
data.headers.forEach((label, column) => {
  const cell = Object.assign(document.createElement('th'), { textContent: label, title: '누르면 이 칸으로 정렬합니다' });
  cell.addEventListener('click', () => { order = { column, way: order.column === column ? -order.way : 1 }; draw(); });
  head.append(cell);
});
function draw() {
  const words = document.getElementById('find').value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
  let rows = data.rows.filter(row => words.every(word => row.cells.some(cell => String(cell).toLowerCase().includes(word))));
  if (order.column >= 0) rows = [...rows].sort((a, b) => {
    const x = a.cells[order.column], y = b.cells[order.column];
    return order.way * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ko'));
  });
  body.textContent = '';
  for (const row of rows) {
    const line = document.createElement('tr');
    const first = document.createElement('td');
    if (row.picture) first.append(Object.assign(document.createElement('img'), { src: row.picture, loading: 'lazy', alt: '' }));
    else first.append(Object.assign(document.createElement('a'), { className: 'none', href: row.note, textContent: '그림 없음' }));
    line.append(first);
    row.cells.forEach((value, column) => {
      const cell = document.createElement('td');
      cell.textContent = typeof value === 'number' ? value.toLocaleString('ko-KR') : value;
      if (typeof value === 'number') cell.className = 'num'; else if (wide.has(data.headers[column])) cell.className = 'wide';
      line.append(cell);
    });
    body.append(line);
  }
  document.getElementById('count').textContent = rows.length + '개 / 전체 ' + data.rows.length + '개';
}
document.getElementById('find').addEventListener('input', draw);
draw();
</script>
</body></html>
`;
}

function noteFor(row) {
    return [
        `이름: ${row.name || ''}`,
        `Realm 아이디: ${row.realm || ''}`,
        `커뮤 아이디: ${row.community || ''}`,
        `카드의 제작자: ${row.creator || ''}`,
        `폴더: ${row.folder || ''}`,
        `태그: ${(row.tags || []).join(', ')}`,
        `추가한 날짜: ${day(row.addedAt)}`,
        `수정 날짜: ${day(row.changedAt)}`,
        '',
        '(표지 그림이 없는 봇이라 그림 대신 이 글이 들어 있습니다.)',
        '',
        '설명 앞부분:',
        String(row.description || '').slice(0, 600),
        '',
    ].join('\r\n');
}

// Writes the whole zip through `out(chunk)`, bot by bot: `rowOf(item)` reads one bot, `coverOf(row)` gives { bytes, ext } for its
// small picture or null. Each picture leaves as soon as it is packed, so the download starts at once and only one bot is held in memory.
async function write({ items, rowOf, title, withArchived, coverOf, out, madeAt = Date.now() }) {
    const rows = [];
    const files = [];
    const pictures = [];
    const nameOf = namer();
    let failed = null;
    const zip = new fflate.Zip((error, chunk) => { if (error) failed = error; else if (chunk && chunk.length) out(chunk); });
    const add = (name, bytes, squeeze) => {
        const entry = squeeze ? new fflate.ZipDeflate(name, { level: 6 }) : new fflate.ZipPassThrough(name);
        zip.add(entry);
        entry.push(bytes, true);
    };
    for (const item of items) {
        const row = await rowOf(item);
        const base = nameOf(row);
        let cover = null;
        try { cover = await coverOf(row); } catch { cover = null; }
        const has = Boolean(cover && cover.bytes && cover.bytes.length);
        if (has) add(`그림/${base}.${cover.ext}`, cover.bytes, false);
        else add(`그림/${base}.txt`, fflate.strToU8(BOM + noteFor(row)), true);
        // The first lines of the description are only for the text file: not kept for the lists.
        rows.push({ ...row, description: '' });
        files.push(base);
        pictures.push(has ? cover.ext : '');
        if (failed) throw failed;
        // let other requests through between bots
        await new Promise(resolve => setImmediate(resolve));
    }
    const table = tableOf(rows, files.map((base, at) => `${base}.${pictures[at] || 'txt'}`), withArchived);
    add('목록.csv', fflate.strToU8(csv(table)), true);
    add('목록.xlsx', xlsx(table), false);
    add('목록.html', fflate.strToU8(html(table, rows, files, pictures, title)), true);
    add('읽어 보세요.txt', fflate.strToU8(BOM + [
        title,
        `만든 때: ${new Date(madeAt).toLocaleString('ko-KR')}`,
        `봇 ${rows.length}개 (그림 ${pictures.filter(Boolean).length}개, 그림 없는 봇 ${pictures.filter(ext => !ext).length}개)`,
        '',
        '목록.html  : 브라우저로 열면 그림과 함께 표로 보입니다. NAS나 인터넷이 없어도 됩니다. 이 압축을 푼 폴더 안에서 여세요.',
        '목록.xlsx  : 엑셀에서 여는 표. 고쳐도 NAS에는 반영되지 않습니다(보기용).',
        '목록.csv   : 같은 표의 글자 파일.',
        '그림 폴더  : 봇마다 작은 표지 한 장. 파일 이름은 "이름 - Realm 아이디 - 커뮤 아이디"이고, 둘 다 없으면 "이름 - 추가한 날짜"입니다.',
        '            표지가 없는 봇은 같은 이름의 txt 파일이 들어 있습니다.',
        '',
    ].join('\r\n')), true);
    zip.end();
    if (failed) throw failed;
    return { bots: rows.length, pictures: pictures.filter(Boolean).length };
}

module.exports = { safeName, fileBases, tableOf, csv, xlsx, html, noteFor, write, day };
