import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { seed } from '../scripts/seed.js';
import * as service from '../src/service.js';

async function fixture() {
  const db = openDatabase(':memory:');
  await seed(db, { password: 'test-password-1234' });
  const rows = db.prepare('SELECT * FROM users').all();
  const users = {
    student: rows.find(user => user.role === 'student'),
    member: rows.find(user => user.role === 'member' && user.department_id === 1),
    manager: rows.find(user => user.role === 'manager' && user.department_id === 1),
  };
  return { db, users };
}

test('학생은 공개 행사에 신청하고 중복 신청은 거절된다', async t => {
  const { db } = await fixture();
  t.after(() => db.close());
  const openEvent = db.prepare("SELECT * FROM events WHERE status='open' LIMIT 1").get();
  const newStudentId = Number(db.prepare("INSERT INTO users(email,name,password_hash,role,created_at) SELECT 'new@test.local','새 학우',password_hash,'student',created_at FROM users WHERE role='student' LIMIT 1").run().lastInsertRowid);
  const student = db.prepare('SELECT * FROM users WHERE id=?').get(newStudentId);
  const application = service.apply(db, student, openEvent.id, { note: '학생회 활동을 직접 경험해보고 싶습니다.' });
  assert.equal(application.status, 'pending');
  assert.throws(() => service.apply(db, student, openEvent.id, { note: '한 번 더 신청합니다.' }), /이미 신청/);
});

test('다른 부서의 부서장은 행사 정보를 수정할 수 없다', async t => {
  const { db } = await fixture();
  t.after(() => db.close());
  const planningEvent = db.prepare('SELECT * FROM events WHERE department_id=1 LIMIT 1').get();
  const prManager = db.prepare("SELECT * FROM users WHERE role='manager' AND department_id=4").get();
  assert.throws(() => service.updateEvent(db, prManager, planningEvent.id, {
    ...planningEvent,
    deadline: new Date(Date.now() + 86400000 * 2).toISOString(),
    starts_at: new Date(Date.now() + 86400000 * 3).toISOString(),
  }), /권한/);
});

test('지원 승인 시 정원을 초과할 수 없다', async t => {
  const { db, users } = await fixture();
  t.after(() => db.close());
  const event = db.prepare("SELECT * FROM events WHERE status='open' LIMIT 1").get();
  db.prepare('UPDATE events SET capacity=1 WHERE id=?').run(event.id);
  db.prepare("UPDATE applications SET status='approved' WHERE event_id=?").run(event.id);
  const studentId = Number(db.prepare("INSERT INTO users(email,name,password_hash,role,created_at) SELECT 'capacity@test.local','정원 테스트',password_hash,'student',created_at FROM users WHERE role='student' LIMIT 1").run().lastInsertRowid);
  const time = new Date().toISOString();
  const applicationId = Number(db.prepare("INSERT INTO applications(event_id,user_id,note,status,created_at,updated_at) VALUES(?,?,?,'pending',?,?)").run(event.id, studentId, '정원 초과 테스트 신청', time, time).lastInsertRowid);
  const application = db.prepare('SELECT * FROM applications WHERE id=?').get(applicationId);
  assert.throws(() => service.changeApplication(db, users.manager, application.id, { status: 'approved', version: application.version }), /정원이 가득/);
});

test('부서원은 본인 업무를 진행하고 완료 승인은 부서장만 할 수 있다', async t => {
  const { db, users } = await fixture();
  t.after(() => db.close());
  const ownTask = db.prepare("SELECT * FROM tasks WHERE assignee_id=? AND status='todo' LIMIT 1").get(users.member.id);
  const progressing = service.changeTask(db, users.member, ownTask.id, { status: 'progress', version: ownTask.version });
  const review = service.changeTask(db, users.member, progressing.id, { status: 'review', version: progressing.version });
  assert.throws(() => service.changeTask(db, users.member, review.id, { status: 'done', version: review.version }), /완료 승인/);
  const done = service.changeTask(db, users.manager, review.id, { status: 'done', version: review.version });
  assert.equal(done.status, 'done');
});

test('동시에 수정된 이전 버전 데이터는 거절된다', async t => {
  const { db, users } = await fixture();
  t.after(() => db.close());
  const task = db.prepare("SELECT * FROM tasks WHERE department_id=1 AND status='todo' LIMIT 1").get();
  const body = { ...task, title: '첫 번째 수정', assignee_id: task.assignee_id };
  service.updateTask(db, users.manager, task.id, body);
  assert.throws(() => service.updateTask(db, users.manager, task.id, { ...body, title: '뒤늦은 수정' }), /먼저 수정/);
});
