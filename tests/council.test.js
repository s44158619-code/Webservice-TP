import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { seed } from '../scripts/seed.js';
import * as council from '../src/council.js';
import { budgetCsv, notionCsv, wordExport } from '../src/council-exports.js';
import { budgetTotals } from '../public/council-tools.js';

async function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  await seed(db);
  const user = name => council.withOffice(db, db.prepare('SELECT u.*,d.name department_name FROM users u LEFT JOIN departments d ON d.id=u.department_id WHERE email=?').get(name+'@campushub.test'));
  return { db, user };
}

test('국장은 담당 업무만 편집하고 집행부가 요청 건을 승인한다', async t => {
  const { db,user } = await fixture(t);
  assert.equal(db.prepare('SELECT COUNT(*) count FROM departments').get().count,8);
  assert.throws(() => council.records(db,user('student')), { status:403 });
  const created = council.createRecord(db,user('planning'),{ kind:'plan',title:'예시 행사',data:{purpose:'학우 교류'} });
  assert.throws(() => council.getRecord(db,user('pr'),created.id), { status:403 });
  assert.throws(() => council.updateRecord(db,user('planning'),created.id,{version:0}), { status:409 });
  const submitted = council.changeStatus(db,user('planning'),created.id,{status:'review',version:created.version});
  assert.throws(() => council.changeStatus(db,user('planning'),created.id,{status:'done',version:submitted.version}), { status:403 });
  assert.throws(() => council.changeStatus(db,user('admin'),created.id,{status:'done',version:submitted.version}), { status:403 });
  for (const [name,office] of [['president','president'],['vice','vice'],['chair','chair']]) assert.equal(user(name).office,office);
  assert.equal(council.changeStatus(db,user('vice'),created.id,{status:'done',version:submitted.version}).status,'done');
  assert.throws(() => council.updateRecord(db,user('planning'),created.id,{version:submitted.version}), { status:409 });
});

test('예산의 수량·단가와 CSV 출력이 일치하고 Word 파일을 만든다', async t => {
  const { db,user } = await fixture(t);
  const manager = user('office');
  const budget = council.records(db,manager).find(row => row.kind==='budget');
  assert.deepEqual(budgetTotals(budget.data.lines),{plannedIncome:250000,plannedExpense:170000,income:250000,expense:158000});
  assert.match(budgetCsv(db,manager,budget.id), /"활동 도구","30","5000","150000","140000"/);
  const doc = wordExport(db,manager,budget.id);
  assert.equal(doc.readUInt32LE(0),0x04034b50);
  assert.match(doc.toString('latin1'),/word\/document\.xml/);
});

test('Forms 접수는 키가 필요하고 재전송은 한 번만 저장한다', async t => {
  const { db,user } = await fixture(t);
  const secret = 'fake-test-key-that-is-long-enough';
  const input = { responseId:'test-response', title:'공간 사용 문의', category:'학교생활', body:'내부에만 보관할 접수 내용' };
  assert.throws(() => council.formIntake(db,'Bearer wrong',secret,input), { status:401 });
  assert.equal(council.formIntake(db,'Bearer '+secret,secret,input).duplicate,false);
  assert.equal(council.formIntake(db,'Bearer '+secret,secret,input).duplicate,true);
  const items = council.records(db,user('communication')).filter(row => row.source==='Google Forms');
  assert.equal(items.length,1);
  assert.equal(items[0].data.body,input.body);
  assert.equal(Object.hasOwn(items[0],'source_key'),false);
});

test('Notion CSV는 완료된 공유용 요약만 담고 스프레드시트 수식 입력을 비활성화한다', async t => {
  const { db,user } = await fixture(t);
  const manager = user('communication');
  const resolved = council.records(db,manager).find(row => row.status==='resolved');
  db.prepare('UPDATE council_records SET data=? WHERE id=?').run(JSON.stringify({ ...resolved.data, safeTitle:'=2+2' }), resolved.id);
  const output = notionCsv(db,manager);
  assert.match(output,/"'=2\+2"/);
  assert.doesNotMatch(output,/분리수거 표시|이용시간 문의|내부 접수 내용/);
  assert.throws(() => notionCsv(db,user('pr')), { status:403 });
});
