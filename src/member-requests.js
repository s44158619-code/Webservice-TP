import { transaction } from './db.js';
import { AppError, now, requireUser } from './service.js';

const pendingStages = "status IN ('manager_pending','executive_pending')";
const view = `SELECT r.id,r.name,r.email,r.status,r.version,r.department_id,r.created_at,r.updated_at,
  d.name AS department, manager.name AS manager_name, executive.name AS executive_name
  FROM member_requests r JOIN departments d ON d.id=r.department_id
  LEFT JOIN users manager ON manager.id=r.manager_id LEFT JOIN users executive ON executive.id=r.executive_id`;

export function pendingRequest(db,email) {
  return db.prepare('SELECT status,password_hash FROM member_requests WHERE email=? AND '+pendingStages).get(email);
}

export function ensureEmailAvailable(db,email) {
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email) || pendingRequest(db,email)) {
    throw new AppError(409,'이미 사용 중이거나 국원 가입 심사 중인 이메일입니다.');
  }
}

export function requestMembership(db,{name,email,passwordHash=null,departmentId,existingUser=null}) {
  return transaction(db,()=>{
    if (!Number.isSafeInteger(departmentId) || !db.prepare('SELECT id FROM departments WHERE id=?').get(departmentId)) {
      throw new AppError(422,'지원할 국을 선택해주세요.');
    }
    if (existingUser) {
      if (existingUser.role !== 'student') throw new AppError(403,'학우 계정에서만 국원 가입을 신청할 수 있습니다.');
      if (pendingRequest(db,email)) throw new AppError(409,'이미 진행 중인 국원 가입 신청이 있어요.');
    } else {
      ensureEmailAvailable(db,email);
    }
    const at = now();
    const result = db.prepare(`INSERT INTO member_requests(email,name,department_id,existing_user_id,password_hash,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?)`).run(email,name,departmentId,existingUser?.id ?? null,passwordHash,at,at);
    return db.prepare(view+' WHERE r.id=?').get(result.lastInsertRowid);
  });
}

export function listMemberRequests(db,user) {
  requireUser(user);
  if (user.office) {
    return db.prepare(view+" WHERE r.status!='manager_pending' ORDER BY r.status='executive_pending' DESC,r.id DESC").all();
  }
  if (user.role === 'manager') {
    return db.prepare(view+" WHERE r.department_id=? ORDER BY r.status='manager_pending' DESC,r.id DESC").all(user.department_id);
  }
  if (user.role === 'student') {
    return db.prepare(view+' WHERE r.existing_user_id=? ORDER BY r.id DESC').all(user.id);
  }
  throw new AppError(403,'국원 가입 신청을 조회할 권한이 없습니다.');
}

export function decideMembership(db,user,id,input) {
  requireUser(user);
  if (user.role !== 'manager' && !user.office) throw new AppError(403,'국원 가입을 심사할 권한이 없습니다.');
  if (!['approve','reject'].includes(input.decision) || !Number.isSafeInteger(input.version)) {
    throw new AppError(422,'승인 또는 반려와 신청 버전을 확인해주세요.');
  }
  return transaction(db,()=>{
    const request = db.prepare('SELECT * FROM member_requests WHERE id=?').get(id);
    if (!request || (user.role === 'manager' && request.department_id !== user.department_id)) {
      throw new AppError(404,'이 가입 신청을 찾을 수 없습니다.');
    }
    const executive = Boolean(user.office);
    const currentStage = executive ? 'executive_pending' : 'manager_pending';
    if (request.status !== currentStage || request.version !== input.version) {
      throw new AppError(409,'이미 처리됐거나 현재 심사 단계가 아닙니다. 목록을 새로고침해주세요.');
    }
    const status = input.decision === 'reject' ? 'rejected' : executive ? 'approved' : 'executive_pending';
    if (status === 'approved') {
      if (request.existing_user_id) {
        const result = db.prepare("UPDATE users SET role='member',department_id=? WHERE id=? AND role='student'")
          .run(request.department_id,request.existing_user_id);
        if (!result.changes) throw new AppError(409,'신청 계정의 역할이 변경되어 승인할 수 없습니다.');
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(request.existing_user_id);
      } else {
        if (db.prepare('SELECT id FROM users WHERE email=?').get(request.email)) {
          throw new AppError(409,'이 이메일의 계정이 이미 있어 승인할 수 없습니다.');
        }
        db.prepare("INSERT INTO users(email,name,password_hash,role,department_id,created_at) VALUES(?,?,?,'member',?,?)")
          .run(request.email,request.name,request.password_hash,request.department_id,now());
      }
    }
    db.prepare(`UPDATE member_requests SET status=?, version=version+1, updated_at=?,
      manager_id=?, executive_id=?, password_hash=? WHERE id=?`).run(
      status,now(),executive ? request.manager_id : user.id,executive ? user.id : null,
      status === 'executive_pending' ? request.password_hash : null,id);
    const message = {executive_pending:'국장 승인',approved:'집행부 최종 승인',rejected:'가입 신청 반려'}[status];
    db.prepare('INSERT INTO audit_logs(actor_id,department_id,action,entity_type,entity_id,detail,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(user.id,request.department_id,'membership.'+status,'member_request',id,message,now());
    return db.prepare(view+' WHERE r.id=?').get(id);
  });
}
