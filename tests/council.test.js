import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { seed } from '../scripts/seed.js';
import * as council from '../src/council.js';
import { budgetCsv, notionCsv, wordExport } from '../src/council-exports.js';
import { budgetTotals, operatingFacts } from '../public/council-tools.js';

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

test('국원은 자기 국의 자기 초안만 편집하고 국장이 집행부에 검토를 요청한다', async t => {
  const {db,user}=await fixture(t);
  const member=user('member');
  const manager=user('planning');
  const draft=council.createRecord(db,member,{kind:'plan',title:'국원 작성 초안',data:{purpose:'대상 조사'}});
  assert.equal(draft.created_by,member.id);
  assert.equal(draft.author_name,member.name);
  assert.throws(()=>council.createRecord(db,member,{kind:'post',title:'다른 국 초안',data:{}}),{status:403});
  const another=council.createRecord(db,manager,{kind:'plan',title:'국장 초안',data:{purpose:'기획안'}});
  assert.throws(()=>council.updateRecord(db,member,another.id,{version:another.version,title:'다른 작성자',data:{}}),{status:403});
  const updated=council.updateRecord(db,member,draft.id,{version:draft.version,title:'수정된 국원 초안',data:{purpose:'참여자 조사'}});
  assert.throws(()=>council.changeStatus(db,member,draft.id,{version:updated.version,status:'review'}),{status:403});
  assert.equal(council.changeStatus(db,manager,draft.id,{version:updated.version,status:'review'}).status,'review');
  const communicationMember={...member,department_id:user('communication').department_id,department_name:'소통운영국'};
  const [complaint]=council.records(db,user('communication'));
  assert.deepEqual(council.records(db,communicationMember),[]);
  assert.throws(()=>council.getRecord(db,communicationMember,complaint.id),{status:403});
  assert.throws(()=>notionCsv(db,communicationMember),{status:403});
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

test('집행부 검토 의견은 보완과 재검토 사이에 유지되고 다른 국은 열 수 없다', async t => {
  const { db,user } = await fixture(t);
  const owner = user('partnership');
  const executive = user('president');
  const draft = council.records(db,owner).find(item=>item.kind === 'letter');
  const queued = council.changeStatus(db,owner,draft.id,{status:'review',version:draft.version});
  assert.throws(()=>council.changeStatus(db,executive,draft.id,{status:'draft',version:queued.version,note:'가'.repeat(1001)}),{status:422});
  assert.equal(council.getRecord(db,owner,draft.id).status,'review');
  const returned = council.changeStatus(db,executive,draft.id,{status:'draft',version:queued.version,note:'회신 기한을 날짜로 명시해주세요.'});
  assert.equal(council.records(db,owner).find(item=>item.id === draft.id).review_note,returned.review_note);
  assert.throws(()=>council.getRecord(db,user('policy'),draft.id),{status:403});
  const submitted = council.changeStatus(db,owner,draft.id,{status:'review',version:returned.version});
  assert.equal(submitted.review_note,returned.review_note);
  const approved = council.changeStatus(db,executive,draft.id,{status:'done',version:submitted.version,note:'협조 공문 발송 준비를 승인했습니다.'});
  assert.equal(approved.review_note,'협조 공문 발송 준비를 승인했습니다.');
});

test('정책 지표와 복지 수요를 검증하고 데이터가 없는 예전 기록도 계산한다', async t => {
  const { db,user } = await fixture(t);
  const policy = user('policy');
  assert.throws(()=>council.createRecord(db,policy,{kind:'policy',title:'예시 정책',data:{baseline:'4.123'}}),{status:422});
  const proposal = council.createRecord(db,policy,{kind:'policy',title:'예시 정책',data:{baseline:'45.5',target:'60'}});
  assert.deepEqual(operatingFacts('policy',proposal.data),[['현재값','45.5'],['목표값','60'],['목표 − 현재','14.5']]);
  const welfare = user('welfare');
  const old = council.records(db,welfare).find(item=>item.kind === 'welfare');
  assert.equal(operatingFacts('welfare',old.data).at(-1)[1],'미입력');
  assert.throws(()=>council.createRecord(db,welfare,{kind:'welfare',title:'지원 사업',data:{demand:'20',supply:'-1'}}),{status:422});
  const program = council.updateRecord(db,welfare,old.id,{title:old.title,version:old.version,data:{...old.data,demand:'35',supply:'20'}});
  assert.equal(program.data.quantity,old.data.quantity);
  assert.deepEqual(operatingFacts('welfare',program.data).at(-1),['예상 미지원','15명']);
});
