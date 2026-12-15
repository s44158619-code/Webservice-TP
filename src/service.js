import { transaction } from './db.js';

export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new AppError(status, message); };
export const now = () => new Date().toISOString();
export function text(value, label, min = 1, max = 200) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) fail(422, `${label}: ${min}~${max}자로 입력해주세요.`);
  return value.trim();
}
function integer(value, label, min = 1, max = 10000) {
  if (!Number.isInteger(value) || value < min || value > max) fail(422, `${label} 값이 올바르지 않습니다.`);
  return value;
}
function choice(value, values, label) {
  if (!values.includes(value)) fail(422, `${label} 값이 올바르지 않습니다.`);
  return value;
}
function date(value, label) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) fail(422, `${label} 날짜를 확인해주세요.`);
  return new Date(value).toISOString();
}
export function requireUser(user) { if (!user) fail(401, '로그인이 필요합니다.'); return user; }
export function requireStaff(user) {
  requireUser(user);
  if (user.role === 'student') fail(403, '학생회 구성원만 접근할 수 있습니다.');
}
export function requireManager(user, departmentId) {
  requireUser(user);
  if (!(user.role === 'admin' || (user.role === 'manager' && user.department_id === departmentId))) fail(403, '해당 부서를 관리할 권한이 없습니다.');
}
function scoped(user, departmentId) {
  requireStaff(user);
  if (user.role !== 'admin' && user.department_id !== departmentId) fail(403, '다른 부서의 내부 정보에 접근할 수 없습니다.');
}
function record(db, table, id) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
  if (!row) fail(404, '해당 데이터를 찾을 수 없습니다.');
  return row;
}
function version(row, expected) {
  if (!Number.isInteger(expected)) fail(422, '데이터 버전이 필요합니다. 화면을 새로고침해주세요.');
  if (row.version !== expected) fail(409, '다른 사용자가 먼저 수정했습니다. 최신 내용을 확인해주세요.');
}
function audit(db, actor, dept, action, type, id, detail) {
  db.prepare('INSERT INTO audit_logs(actor_id,department_id,action,entity_type,entity_id,detail,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(actor.id, dept, action, type, id, detail, now());
}
export function departments(db) {
  return db.prepare(`SELECT d.*,(SELECT COUNT(*) FROM users u WHERE u.department_id=d.id) member_count FROM departments d ORDER BY d.id`).all();
}
export function members(db, user) {
  requireStaff(user);
  return user.role === 'admin'
    ? db.prepare(`SELECT u.id,u.name,u.email,u.role,u.department_id,d.name department_name,o.office
      FROM users u LEFT JOIN departments d ON d.id=u.department_id LEFT JOIN executive_offices o ON o.user_id=u.id ORDER BY u.id`).all()
    : db.prepare(`SELECT id,name,email,role,department_id FROM users WHERE department_id=? ORDER BY id`).all(user.department_id);
}
export function listEvents(db, user) {
  const rows = db.prepare(`SELECT e.*,d.name department_name,d.color,
    (SELECT COUNT(*) FROM applications a WHERE a.event_id=e.id AND a.status IN ('approved','attended')) approved_count,
    (SELECT COUNT(*) FROM applications a WHERE a.event_id=e.id) application_count
    FROM events e JOIN departments d ON e.department_id=d.id ORDER BY e.created_at DESC,e.id DESC`).all();
  return rows.filter(e => e.status !== 'draft' || user?.role === 'admin' || (user?.role === 'manager' && user.department_id === e.department_id))
    .map(e => ({ ...e, can_manage: user?.role === 'admin' || (user?.role === 'manager' && user.department_id === e.department_id) }));
}
function eventInput(db, body) {
  const department_id = integer(body.department_id, '담당 부서');
  record(db, 'departments', department_id);
  const deadline = date(body.deadline, '신청 마감');
  const starts_at = date(body.starts_at, '행사 시작');
  if (deadline >= starts_at) fail(422, '신청 마감은 행사 시작보다 빨라야 합니다.');
  return { department_id, title: text(body.title, '제목', 2, 100), description: text(body.description, '설명', 2, 3000),
    category: choice(body.category, ['행사','모집','교육','봉사'], '분류'), location: text(body.location, '장소', 1, 100),
    capacity: integer(body.capacity, '정원'), deadline, starts_at };
}
export function createEvent(db, user, body) {
  requireManager(user, body.department_id);
  const e = eventInput(db, body);
  if (e.deadline <= now()) fail(422, '미래의 신청 마감 시간을 지정해주세요.');
  return transaction(db, () => {
    const result = db.prepare(`INSERT INTO events(department_id,title,description,category,location,capacity,deadline,starts_at,status,created_by,created_at)
      VALUES(?,?,?,?,?,?,?,?,'draft',?,?)`).run(e.department_id,e.title,e.description,e.category,e.location,e.capacity,e.deadline,e.starts_at,user.id,now());
    const id = Number(result.lastInsertRowid);
    audit(db,user,e.department_id,'event.create','event',id,`${e.title} 초안 등록`);
    return record(db,'events',id);
  });
}
export function updateEvent(db, user, id, body) {
  return transaction(db, () => {
    const e = record(db,'events',id); requireManager(user,e.department_id); version(e,body.version);
    if (!['draft','open','closed'].includes(e.status) || e.starts_at <= now()) fail(409,'진행 중이거나 종료된 행사는 수정할 수 없습니다.');
    const next = eventInput(db,body);
    if (next.department_id !== e.department_id) fail(422,'등록 후 담당 부서는 바꿀 수 없습니다.');
    if (next.deadline <= now()) fail(422,'미래의 신청 마감 시간을 지정해주세요.');
    const reserved = db.prepare("SELECT COUNT(*) n FROM applications WHERE event_id=? AND status IN ('approved','attended')").get(id).n;
    if (next.capacity < reserved) fail(409,'정원을 승인된 인원보다 줄일 수 없습니다.');
    db.prepare(`UPDATE events SET title=?,description=?,category=?,location=?,capacity=?,deadline=?,starts_at=?,version=version+1 WHERE id=?`)
      .run(next.title,next.description,next.category,next.location,next.capacity,next.deadline,next.starts_at,id);
    audit(db,user,e.department_id,'event.update','event',id,`${next.title} 정보 수정`);
    return record(db,'events',id);
  });
}
export function changeEventStatus(db,user,id,body) {
  return transaction(db,() => {
    const e=record(db,'events',id); requireManager(user,e.department_id); version(e,body.version);
    const allowed={draft:['open','cancelled'],open:['closed','cancelled'],closed:['completed','cancelled'],completed:[],cancelled:[]};
    if (!allowed[e.status].includes(body.status)) fail(409,'허용되지 않은 행사 상태 변경입니다.');
    if (body.status==='open' && e.deadline<=now()) fail(409,'마감된 행사를 모집 시작할 수 없습니다.');
    if (body.status==='completed') {
      if (e.starts_at>now()) fail(409,'행사 시작 후에 완료할 수 있습니다.');
      if (db.prepare("SELECT COUNT(*) n FROM applications WHERE event_id=? AND status='pending'").get(id).n) fail(409,'대기 중인 신청을 먼저 처리해주세요.');
    }
    if (body.status==='cancelled') {
      if (db.prepare("SELECT COUNT(*) n FROM applications WHERE event_id=? AND status='attended'").get(id).n) fail(409,'출석이 기록된 행사는 취소할 수 없습니다.');
      db.prepare("UPDATE applications SET status='cancelled',updated_at=?,version=version+1 WHERE event_id=? AND status IN ('pending','approved')").run(now(),id);
    }
    db.prepare('UPDATE events SET status=?,version=version+1 WHERE id=?').run(body.status,id);
    audit(db,user,e.department_id,'event.status','event',id,`${e.title}: ${e.status} → ${body.status}`);
    return record(db,'events',id);
  });
}
export function deleteEvent(db,user,id,body) {
  return transaction(db,() => {
    const e=record(db,'events',id);requireManager(user,e.department_id);version(e,body.version);
    if (e.status!=='draft') fail(409,'초안만 삭제할 수 있습니다. 공개한 행사는 취소해주세요.');
    db.prepare('DELETE FROM events WHERE id=?').run(id);
    audit(db,user,e.department_id,'event.delete','event',id,`${e.title} 초안 삭제`);
    return { deleted:true };
  });
}
export function apply(db,user,eventId,body) {
  requireUser(user); const note=text(body.note,'신청 내용',2,1000);
  return transaction(db,() => {
    const e=record(db,'events',eventId);
    if (e.status!=='open' || e.deadline<=now()) fail(409,'현재 신청할 수 없는 모집입니다.');
    if (db.prepare('SELECT id FROM applications WHERE event_id=? AND user_id=?').get(eventId,user.id)) fail(409,'이미 신청한 모집입니다. 취소 후 재신청은 허용하지 않습니다.');
    const time=now();
    const id=Number(db.prepare("INSERT INTO applications(event_id,user_id,note,status,created_at,updated_at) VALUES(?,?,?,'pending',?,?)").run(eventId,user.id,note,time,time).lastInsertRowid);
    audit(db,user,e.department_id,'application.create','application',id,`${e.title} 참가 신청`);
    return record(db,'applications',id);
  });
}
export function listApplications(db,user,eventId=null) {
  requireUser(user);
  const query=`SELECT a.*,e.title event_title,e.department_id,e.starts_at,e.status event_status,u.name user_name,u.email,d.name department_name
    FROM applications a JOIN events e ON e.id=a.event_id JOIN users u ON u.id=a.user_id JOIN departments d ON d.id=e.department_id`;
  if (eventId) {
    const e=record(db,'events',eventId); requireManager(user,e.department_id);
    return db.prepare(query+' WHERE a.event_id=? ORDER BY a.id DESC').all(eventId);
  }
  return db.prepare(query+' WHERE a.user_id=? ORDER BY a.id DESC').all(user.id);
}
export function changeApplication(db,user,id,body) {
  requireUser(user);
  return transaction(db,() => {
    const a=record(db,'applications',id),e=record(db,'events',a.event_id);
    if (body.status==='cancelled') {
      if (a.user_id!==user.id) fail(403,'본인의 신청만 취소할 수 있습니다.');
    } else requireManager(user,e.department_id);
    version(a,body.version);
    if (['completed','cancelled'].includes(e.status)) fail(409,'종료된 행사 신청은 변경할 수 없습니다.');
    const allowed={pending:['approved','rejected','cancelled'],approved:['attended','cancelled'],attended:[],rejected:[],cancelled:[]};
    if (!allowed[a.status].includes(body.status)) fail(409,'허용되지 않은 신청 상태 변경입니다.');
    if (body.status==='attended') {
      if (e.starts_at>now()) fail(409,'행사 시작 후에 출석을 확인할 수 있습니다.');
    } else if (e.starts_at<=now()) fail(409,'행사가 시작되어 신청 상태를 변경할 수 없습니다.');
    if (body.status==='approved') {
      const count=db.prepare("SELECT COUNT(*) n FROM applications WHERE event_id=? AND status IN ('approved','attended')").get(e.id).n;
      if (count>=e.capacity) fail(409,'모집 정원이 가득 찼습니다.');
    }
    db.prepare('UPDATE applications SET status=?,updated_at=?,version=version+1 WHERE id=?').run(body.status,now(),id);
    audit(db,user,e.department_id,'application.status','application',id,`${e.title}: ${a.status} → ${body.status}`);
    return record(db,'applications',id);
  });
}
export function listTasks(db,user) {
  requireStaff(user);
  const query=`SELECT t.*,d.name department_name,d.color,u.name assignee_name FROM tasks t
    JOIN departments d ON d.id=t.department_id LEFT JOIN users u ON u.id=t.assignee_id`;
  return user.role==='admin' ? db.prepare(query+' ORDER BY t.due_date,t.id').all() : db.prepare(query+' WHERE t.department_id=? ORDER BY t.due_date,t.id').all(user.department_id);
}
function taskInput(db,body) {
  const department_id=integer(body.department_id,'부서');record(db,'departments',department_id);
  let assignee_id=body.assignee_id===null || body.assignee_id==='' ? null : integer(body.assignee_id,'담당자');
  if (assignee_id!==null) {
    const u=record(db,'users',assignee_id);
    if (u.department_id!==department_id || !['member','manager'].includes(u.role)) fail(422,'같은 부서의 구성원에게만 업무를 배정할 수 있습니다.');
  }
  if (typeof body.due_date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.due_date) || !Number.isFinite(Date.parse(body.due_date)) || new Date(body.due_date).toISOString().slice(0,10)!==body.due_date) fail(422,'마감일을 확인해주세요.');
  return {department_id,assignee_id,title:text(body.title,'업무명',2,100),description:text(body.description||'상세 내용 없음','업무 설명',1,3000),priority:choice(body.priority,['normal','high','urgent'],'우선순위'),due_date:body.due_date};
}
export function createTask(db,user,body) {
  requireManager(user,body.department_id); const t=taskInput(db,body);
  return transaction(db,() => {
    const time=now();const id=Number(db.prepare("INSERT INTO tasks(department_id,assignee_id,title,description,priority,status,due_date,created_by,created_at,updated_at) VALUES(?,?,?,?,?,'todo',?,?,?,?)").run(t.department_id,t.assignee_id,t.title,t.description,t.priority,t.due_date,user.id,time,time).lastInsertRowid);
    audit(db,user,t.department_id,'task.create','task',id,`${t.title} 업무 등록`);return record(db,'tasks',id);
  });
}
export function updateTask(db,user,id,body) {
  return transaction(db,() => {
    const t=record(db,'tasks',id);requireManager(user,t.department_id);version(t,body.version);
    if (t.status==='done') fail(409,'완료된 업무는 수정할 수 없습니다.');
    const next=taskInput(db,body);if(next.department_id!==t.department_id)fail(422,'업무의 부서는 변경할 수 없습니다.');
    db.prepare('UPDATE tasks SET assignee_id=?,title=?,description=?,priority=?,due_date=?,updated_at=?,version=version+1 WHERE id=?').run(next.assignee_id,next.title,next.description,next.priority,next.due_date,now(),id);
    audit(db,user,t.department_id,'task.update','task',id,`${next.title} 업무 수정`);return record(db,'tasks',id);
  });
}
export function changeTask(db,user,id,body) {
  return transaction(db,() => {
    const t=record(db,'tasks',id);scoped(user,t.department_id);
    const manager=user.role==='admin'||user.role==='manager';
    if (!manager && t.assignee_id!==user.id) fail(403,'본인에게 배정된 업무만 변경할 수 있습니다.');
    version(t,body.version);
    const allowed={todo:['progress'],progress:['review'],review:manager?['done','progress']:[],done:[]};
    if (!allowed[t.status].includes(body.status)) fail(409,'허용되지 않은 업무 상태 변경입니다. 완료 승인은 국장 또는 관리자만 가능합니다.');
    db.prepare('UPDATE tasks SET status=?,updated_at=?,version=version+1 WHERE id=?').run(body.status,now(),id);
    audit(db,user,t.department_id,'task.status','task',id,`${t.title}: ${t.status} → ${body.status}`);return record(db,'tasks',id);
  });
}
export function deleteTask(db,user,id,body) {
  return transaction(db,() => {
    const t=record(db,'tasks',id);requireManager(user,t.department_id);version(t,body.version);
    if(t.status!=='todo')fail(409,'시작 전 업무만 삭제할 수 있습니다.');
    db.prepare('DELETE FROM tasks WHERE id=?').run(id);audit(db,user,t.department_id,'task.delete','task',id,`${t.title} 업무 삭제`);return {deleted:true};
  });
}
export function listAudit(db,user) {
  requireStaff(user);
  const query=`SELECT a.*,u.name actor_name,d.name department_name FROM audit_logs a JOIN users u ON u.id=a.actor_id LEFT JOIN departments d ON d.id=a.department_id`;
  return user.role==='admin'?db.prepare(query+' ORDER BY a.id DESC LIMIT 60').all():db.prepare(query+' WHERE a.department_id=? ORDER BY a.id DESC LIMIT 60').all(user.department_id);
}
export function changeUser(db,user,id,body) {
  requireUser(user);if(user.role!=='admin')fail(403,'관리자만 권한을 변경할 수 있습니다.');
  if(user.id===id)fail(409,'본인의 관리자 권한은 변경할 수 없습니다.');
  const role=choice(body.role,['student','member','manager','admin'],'역할');
  const department_id=['member','manager'].includes(role)?integer(body.department_id,'부서'):null;
  if(department_id)record(db,'departments',department_id);
  return transaction(db,() => {
    const target=record(db,'users',id);
    if(db.prepare('SELECT user_id FROM executive_offices WHERE user_id=?').get(id)) {
      fail(409,'집행부 직책 계정은 일반 역할 관리에서 변경할 수 없습니다.');
    }
    if(role!==target.role && db.prepare("SELECT id FROM member_requests WHERE email=? AND existing_user_id=? AND status IN ('manager_pending','executive_pending')").get(target.email,id)) {
      fail(409,'가입 심사 중인 학우의 권한은 국원 가입 심사에서 처리해주세요.');
    }
    if(target.department_id!==department_id && db.prepare("SELECT COUNT(*) n FROM tasks WHERE assignee_id=? AND status!='done'").get(id).n)fail(409,'진행 중인 배정 업무를 먼저 다른 담당자에게 옮겨주세요.');
    db.prepare('UPDATE users SET role=?,department_id=? WHERE id=?').run(role,department_id,id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    audit(db,user,department_id,'user.role','user',id,`${target.name}: ${role} 권한 변경`);return {id,role,department_id};
  });
}
