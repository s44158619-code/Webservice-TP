import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { seed } from '../scripts/seed.js';
import * as service from '../src/service.js';

// 서비스 계층의 권한·상태 규칙을 규칙 하나당 테스트 하나로 확인한다.
async function fixture(t) {
  const db = openDatabase(':memory:');
  await seed(db, { password: 'rules-test-password' });
  t.after(() => db.close());
  const user = id => db.prepare('SELECT * FROM users WHERE id=?').get(id);
  return { db, user, admin: user(1), manager: user(2), member: user(3), student: user(4), prManager: user(5), prMember: user(6) };
}
const row = (db, table, id) => db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
const rejects = (status, fn) => assert.throws(fn, e => e instanceof service.AppError && e.status === status);
const future = days => new Date(Date.now() + days * 86400000).toISOString();
const eventBody = (department_id = 1, extra = {}) => ({ department_id, title: '규칙 확인 행사', description: '규칙 테스트용 행사입니다.',
  category: '교육', location: '세미나실', capacity: 2, deadline: future(1), starts_at: future(2), ...extra });
const openEvent = (db, manager, extra) => {
  const e = service.createEvent(db, manager, eventBody(manager.department_id ?? 1, extra));
  return service.changeEventStatus(db, manager, e.id, { status: 'open', version: e.version });
};
const newStudent = (db, n) => {
  const id = Number(db.prepare("INSERT INTO users(email,name,password_hash,role,created_at) SELECT ?, ?, password_hash, 'student', created_at FROM users WHERE id=4")
    .run(`rules-${n}@school.test`, `규칙 학우 ${n}`).lastInsertRowid);
  return db.prepare('SELECT * FROM users WHERE id=?').get(id);
};

test('로그인하지 않은 사용자는 신청·업무 조회를 할 수 없다', async t => {
  const { db } = await fixture(t);
  rejects(401, () => service.apply(db, null, 1, { note: '로그인 없이 신청합니다.' }));
  rejects(401, () => service.listTasks(db, null));
  rejects(401, () => service.listApplications(db, null));
});

test('일반 학우는 내부 업무와 구성원 목록을 볼 수 없다', async t => {
  const { db, student } = await fixture(t);
  rejects(403, () => service.listTasks(db, student));
  rejects(403, () => service.members(db, student));
  rejects(403, () => service.listAudit(db, student));
});

test('국장은 다른 부서 이름으로 행사를 등록할 수 없다', async t => {
  const { db, prManager } = await fixture(t);
  rejects(403, () => service.createEvent(db, prManager, eventBody(1)));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM events WHERE title='규칙 확인 행사'").get().n, 0);
});

test('국원은 다른 부서 업무 상태를 변경할 수 없다', async t => {
  const { db, member } = await fixture(t);
  const task = row(db, 'tasks', 6);
  rejects(403, () => service.changeTask(db, member, task.id, { status: 'review', version: task.version }));
  assert.equal(row(db, 'tasks', 6).status, 'progress');
});

test('존재하지 않는 데이터를 수정하면 404를 반환한다', async t => {
  const { db, admin } = await fixture(t);
  rejects(404, () => service.updateEvent(db, admin, 9999, { ...eventBody(), version: 0 }));
  rejects(404, () => service.changeApplication(db, admin, 9999, { status: 'approved', version: 0 }));
  rejects(404, () => service.deleteTask(db, admin, 9999, { version: 0 }));
});

test('버전이 없으면 422, 오래된 버전이면 409로 구분한다', async t => {
  const { db, manager } = await fixture(t);
  const task = row(db, 'tasks', 3);
  const body = { department_id: 1, assignee_id: 3, title: '수정한 업무', description: '설명', priority: 'normal', due_date: task.due_date };
  rejects(422, () => service.updateTask(db, manager, task.id, body));
  rejects(409, () => service.updateTask(db, manager, task.id, { ...body, version: task.version + 1 }));
  assert.equal(row(db, 'tasks', 3).title, task.title);
});

test('이미 시작된 행사는 정보를 수정할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const started = row(db, 'events', 5);
  rejects(409, () => service.updateEvent(db, manager, started.id, { ...eventBody(), version: started.version }));
});

test('정원을 승인된 인원보다 적게 줄일 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const e = openEvent(db, manager);
  for (const n of [1, 2]) {
    const a = service.apply(db, newStudent(db, n), e.id, { note: '참가하고 싶습니다.' });
    service.changeApplication(db, manager, a.id, { status: 'approved', version: a.version });
  }
  const current = row(db, 'events', e.id);
  rejects(409, () => service.updateEvent(db, manager, e.id, { ...eventBody(1, { capacity: 1 }), version: current.version }));
  assert.equal(row(db, 'events', e.id).capacity, 2);
});

test('초안 행사를 바로 마감하거나 완료할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const e = service.createEvent(db, manager, eventBody());
  rejects(409, () => service.changeEventStatus(db, manager, e.id, { status: 'closed', version: e.version }));
  rejects(409, () => service.changeEventStatus(db, manager, e.id, { status: 'completed', version: e.version }));
  assert.equal(row(db, 'events', e.id).status, 'draft');
});

test('신청 마감이 지난 초안은 모집을 시작할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const e = service.createEvent(db, manager, eventBody());
  db.prepare('UPDATE events SET deadline=? WHERE id=?').run(future(-1), e.id);
  rejects(409, () => service.changeEventStatus(db, manager, e.id, { status: 'open', version: e.version }));
});

test('행사 시작 전에는 완료 처리할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const e = openEvent(db, manager);
  const closed = service.changeEventStatus(db, manager, e.id, { status: 'closed', version: e.version });
  rejects(409, () => service.changeEventStatus(db, manager, e.id, { status: 'completed', version: closed.version }));
});

test('대기 중인 신청이 있으면 완료할 수 없고 처리 후에는 완료된다', async t => {
  const { db, manager } = await fixture(t);
  const pendingUser = newStudent(db, 1);
  db.prepare("INSERT INTO applications(event_id,user_id,note,status,created_at,updated_at) VALUES(5,?,'대기 신청','pending',?,?)").run(pendingUser.id, service.now(), service.now());
  let e = row(db, 'events', 5);
  rejects(409, () => service.changeEventStatus(db, manager, 5, { status: 'completed', version: e.version }));
  db.prepare("UPDATE applications SET status='rejected' WHERE user_id=?").run(pendingUser.id);
  assert.equal(service.changeEventStatus(db, manager, 5, { status: 'completed', version: e.version }).status, 'completed');
});

test('출석이 기록된 행사는 취소할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const a = row(db, 'applications', 2);
  service.changeApplication(db, manager, a.id, { status: 'attended', version: a.version });
  const e = row(db, 'events', 5);
  rejects(409, () => service.changeEventStatus(db, manager, 5, { status: 'cancelled', version: e.version }));
  assert.equal(row(db, 'applications', 2).status, 'attended');
});

test('공개된 행사는 삭제하지 못하고 취소만 할 수 있다', async t => {
  const { db, manager } = await fixture(t);
  const e = row(db, 'events', 1);
  rejects(409, () => service.deleteEvent(db, manager, e.id, { version: e.version }));
  assert.ok(row(db, 'events', 1));
});

test('초안이거나 마감된 행사에는 신청할 수 없다', async t => {
  const { db } = await fixture(t);
  const s = newStudent(db, 1);
  rejects(409, () => service.apply(db, s, 4, { note: '초안 행사 신청' }));
  rejects(409, () => service.apply(db, s, 5, { note: '마감 행사 신청' }));
});

test('신청 내용이 너무 짧거나 길면 거절한다', async t => {
  const { db } = await fixture(t);
  const s = newStudent(db, 1);
  rejects(422, () => service.apply(db, s, 1, { note: ' ' }));
  rejects(422, () => service.apply(db, s, 1, { note: '가'.repeat(1001) }));
  rejects(422, () => service.apply(db, s, 1, {}));
});

test('다른 사람의 신청은 취소할 수 없다', async t => {
  const { db, member } = await fixture(t);
  const a = row(db, 'applications', 1);
  rejects(403, () => service.changeApplication(db, member, a.id, { status: 'cancelled', version: a.version }));
  assert.equal(row(db, 'applications', 1).status, 'pending');
});

test('반려된 신청은 다시 승인할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const a = row(db, 'applications', 1);
  const rejected = service.changeApplication(db, manager, a.id, { status: 'rejected', version: a.version });
  rejects(409, () => service.changeApplication(db, manager, a.id, { status: 'approved', version: rejected.version }));
});

test('행사 시작 전에는 출석을 기록할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const a = row(db, 'applications', 1);
  const approved = service.changeApplication(db, manager, a.id, { status: 'approved', version: a.version });
  rejects(409, () => service.changeApplication(db, manager, a.id, { status: 'attended', version: approved.version }));
});

test('완료된 행사의 신청은 변경할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const e = row(db, 'events', 5);
  service.changeEventStatus(db, manager, 5, { status: 'completed', version: e.version });
  const a = row(db, 'applications', 2);
  rejects(409, () => service.changeApplication(db, manager, a.id, { status: 'attended', version: a.version }));
});

test('완료된 업무는 수정할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const done = row(db, 'tasks', 5);
  rejects(409, () => service.updateTask(db, manager, done.id, { department_id: 1, assignee_id: 2, title: '다시 수정', priority: 'normal', due_date: done.due_date, version: done.version }));
});

test('국원은 다른 사람에게 배정된 업무를 변경할 수 없다', async t => {
  const { db, member } = await fixture(t);
  const task = row(db, 'tasks', 2);
  rejects(403, () => service.changeTask(db, member, task.id, { status: 'progress', version: task.version }));
});

test('시작한 업무는 삭제할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const task = row(db, 'tasks', 1);
  rejects(409, () => service.deleteTask(db, manager, task.id, { version: task.version }));
  assert.ok(row(db, 'tasks', 1));
});

test('국원은 업무를 검토 요청까지만 올리고 완료 승인은 할 수 없다', async t => {
  const { db, member } = await fixture(t);
  let task = row(db, 'tasks', 3);
  task = service.changeTask(db, member, task.id, { status: 'progress', version: task.version });
  task = service.changeTask(db, member, task.id, { status: 'review', version: task.version });
  rejects(409, () => service.changeTask(db, member, task.id, { status: 'done', version: task.version }));
  assert.equal(row(db, 'tasks', 3).status, 'review');
});

test('다른 부서 구성원이나 학우에게 업무를 배정할 수 없다', async t => {
  const { db, manager } = await fixture(t);
  const body = { department_id: 1, title: '배정 확인 업무', priority: 'normal', due_date: future(3).slice(0, 10) };
  rejects(422, () => service.createTask(db, manager, { ...body, assignee_id: 6 }));
  rejects(422, () => service.createTask(db, manager, { ...body, assignee_id: 4 }));
  assert.equal(service.createTask(db, manager, { ...body, assignee_id: 3 }).assignee_id, 3);
});

test('존재하지 않는 날짜나 형식이 다른 마감일은 거절한다', async t => {
  const { db, manager } = await fixture(t);
  const body = { department_id: 1, assignee_id: 3, title: '날짜 확인 업무', priority: 'normal' };
  for (const due_date of ['2026-02-30', '2026/12/01', '20261201', '']) rejects(422, () => service.createTask(db, manager, { ...body, due_date }));
});

test('행사 마감·시작 순서와 분류·정원 값을 검증한다', async t => {
  const { db, manager } = await fixture(t);
  rejects(422, () => service.createEvent(db, manager, eventBody(1, { deadline: future(3), starts_at: future(2) })));
  rejects(422, () => service.createEvent(db, manager, eventBody(1, { category: '기타' })));
  rejects(422, () => service.createEvent(db, manager, eventBody(1, { capacity: 0 })));
  rejects(422, () => service.createEvent(db, manager, eventBody(1, { capacity: 1.5 })));
});

test('초안 행사는 담당 국장과 관리자에게만 보인다', async t => {
  const { db, admin, student, manager, user } = await fixture(t);
  const hasDraft = u => service.listEvents(db, u).some(e => e.id === 4);
  assert.equal(hasDraft(student), false);
  assert.equal(hasDraft(null), false);
  assert.equal(hasDraft(manager), false);
  assert.equal(hasDraft(user(7)), true);
  assert.equal(hasDraft(admin), true);
});

test('국장은 자기 부서의 변경 기록만 본다', async t => {
  const { db, manager, prManager } = await fixture(t);
  service.createTask(db, prManager, { department_id: 4, assignee_id: 6, title: '홍보 업무', priority: 'normal', due_date: future(2).slice(0, 10) });
  const logs = service.listAudit(db, manager);
  assert.ok(logs.length > 0);
  assert.ok(logs.every(l => l.department_id === 1));
});

test('관리자가 아니면 다른 사용자의 권한을 바꿀 수 없다', async t => {
  const { db, manager } = await fixture(t);
  rejects(403, () => service.changeUser(db, manager, 4, { role: 'member', department_id: 1 }));
  assert.equal(row(db, 'users', 4).role, 'student');
});

test('관리자 본인 권한과 집행부 직책 계정은 일반 권한 관리로 바꿀 수 없다', async t => {
  const { db, admin } = await fixture(t);
  rejects(409, () => service.changeUser(db, admin, admin.id, { role: 'student' }));
  const president = db.prepare("SELECT user_id FROM executive_offices WHERE office='president'").get().user_id;
  rejects(409, () => service.changeUser(db, admin, president, { role: 'student' }));
});

test('권한이 바뀌면 대상 사용자의 기존 로그인 세션이 삭제된다', async t => {
  const { db, admin } = await fixture(t);
  const { createSession, sessionUser } = await import('../src/auth.js');
  const token = createSession(db, 4);
  assert.equal(sessionUser(db, token).role, 'student');
  service.changeUser(db, admin, 4, { role: 'member', department_id: 1 });
  assert.equal(sessionUser(db, token), null);
  assert.equal(row(db, 'users', 4).role, 'member');
});
