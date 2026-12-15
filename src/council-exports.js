import { deflateRawSync, crc32 } from 'node:zlib';
import { AppError, requireStaff } from './service.js';
import { records, getRecord } from './council.js';
import { budgetTotals, documentKinds, letterSections, operatingFacts, statusNames, tools } from '../public/council-tools.js';

const xml = value => String(value).replace(/[<>&"']/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
const money = value => new Intl.NumberFormat('ko-KR').format(value);

export function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [path, contents] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = Buffer.from(contents);
    const compressed = deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, compressed);
    directory.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, index, end]);
}

function paragraph(value, { size = 22, strong = false } = {}) {
  const lines = xml(value).split(/\r?\n/).map(line => '<w:t xml:space="preserve">' + line + '</w:t>');
  return '<w:p><w:pPr><w:spacing w:after="110"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="Malgun Gothic"/>' +
    (strong ? '<w:b/>' : '') + '<w:sz w:val="' + size + '"/></w:rPr>' + lines.join('<w:br/>') + '</w:r></w:p>';
}

function budgetTable(lines) {
  const widths = [2300, 720, 750, 1200, 1200, 1200, 1500];
  const rows = [['항목','구분','수량','단가','예산액','실제액','증빙'], ...lines.map(line => [
    line.label, line.direction === 'income' ? '수입' : '지출', line.quantity, money(line.unitPrice),
    money(line.quantity * line.unitPrice), money(line.actual), line.receipt || '—',
  ])];
  const body = rows.map((row, index) => '<w:tr>' + (index === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : '') +
    row.map((cell, col) => '<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="' + widths[col] + '"/>' +
      (index === 0 ? '<w:shd w:val="clear" w:fill="E5F0EB"/>' : '') + '</w:tcPr>' +
      paragraph(cell, { size: 19, strong: index === 0 }) + '</w:tc>').join('') + '</w:tr>').join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="8870" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' +
    widths.map(width => '<w:gridCol w:w="' + width + '"/>').join('') + '</w:tblGrid>' + body + '</w:tbl>';
}

export function wordExport(db, user, id) {
  const record = getRecord(db, user, id);
  if (!documentKinds.includes(record.kind)) throw new AppError(404, '이 업무에는 Word 양식이 없습니다.');
  const meta = tools[record.kind];
  const body = [
    paragraph(record.kind === 'budget' ? '예산·회계보고서' : meta.title, { size: 42, strong: true }),
    paragraph(record.title, { size: 29, strong: true }),
    paragraph(record.department + '  /  ' + statusNames[record.status], { size: 19 }),
  ];
  if (record.kind === 'letter') {
    for (const section of letterSections(record.data)) {
      body.push(paragraph(section.title,{size:24,strong:true}));
      if (section.fields) {
        body.push(...section.fields.map(([label,value])=>paragraph(label + '  ' + (value || '—'))));
      } else {
        body.push(paragraph(section.body || '—'));
      }
    }
  } else {
    const facts = operatingFacts(record.kind,record.data);
    if (facts.length) body.push(paragraph(facts.map(([label,value])=>label+' '+value).join('  /  '),{strong:true}));
    for (const [key,label] of meta.fields) {
      body.push(paragraph(label,{ size:24,strong:true }),paragraph(record.data[key] || '—'));
    }
  }
  if (record.kind === 'budget') {
    const lines = record.data.lines;
    const total = budgetTotals(lines);
    body.push(paragraph('수입·지출 내역 (원)', { size: 24, strong: true }), budgetTable(lines),
      paragraph('계획 수입 ' + money(total.plannedIncome) + '원 / 계획 지출 ' + money(total.plannedExpense) + '원'),
      paragraph('실제 수입 ' + money(total.income) + '원 / 실제 지출 ' + money(total.expense) + '원 / 당기 차액 ' + money(total.income - total.expense) + '원'));
  }

  return zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      body.join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1150" w:right="1200" w:bottom="1150" w:left="1200"/></w:sectPr></w:body></w:document>',
  });
}

function csv(rows) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    let cell = String(value ?? '');
    if (typeof value !== 'number' && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n') + '\r\n';
}

export function budgetCsv(db, user, id) {
  const record = getRecord(db, user, id);
  if (record.kind !== 'budget') throw new AppError(404, '예산 기록을 찾을 수 없습니다.');
  return csv([['예산명','기간','구분','항목','수량','단가(원)','예산액(원)','실제액(원)','증빙 참조'], ...record.data.lines.map(line => [
    record.title, record.data.period, line.direction === 'income' ? '수입' : '지출', line.label,
    line.quantity, line.unitPrice, line.quantity * line.unitPrice, line.actual, line.receipt,
  ])]);
}

export function notionCsv(db, user) {
  requireStaff(user);
  if (!(user.office || (user.role==='manager' && user.department_name === '소통운영국'))) throw new AppError(403, '민원에 접근할 권한이 없습니다.');
  const resolved = records(db, user).filter(record => record.kind === 'complaint' && record.status === 'resolved' && record.data.safeTitle && record.data.summary);
  return csv([['제목','접수번호','진행 상태','공유용 요약','처리일'], ...resolved.map(record => [
    record.data.safeTitle, 'C-' + record.id, statusNames[record.status], record.data.summary, record.updated_at.slice(0, 10),
  ])]);
}
