import { createHash, timingSafeEqual } from 'node:crypto';
import { transaction } from './db.js';
import { AppError, now, requireStaff, text } from './service.js';
import { tools, measurementFields } from '../public/council-tools.js';
import { enqueueNotion } from './notion-sync.js';

const recordSelect = `SELECT c.*,d.name department,n.state notion_status,r.note review_note,u.name author_name FROM council_records c
  JOIN departments d ON d.id=c.department_id LEFT JOIN notion_deliveries n ON n.record_id=c.id
  LEFT JOIN council_review_notes r ON r.record_id=c.id LEFT JOIN users u ON u.id=c.created_by`;

export function withOffice(db, user) {
  if (!user) return null;
  const office = db.prepare('SELECT office FROM executive_offices WHERE user_id=?').get(user.id)?.office;
  return { ...user, office: user.role === 'admin' ? office ?? null : null };
}

function tool(kind) {
  if (!Object.hasOwn(tools, kind)) throw new AppError(404, '업무 도구를 찾을 수 없습니다.');
  return tools[kind];
}

function editable(user, dept) {
  return user.role === 'manager' && user.department_id === dept;
}

function canDraft(user, kind, dept, author = user.id) {
  return editable(user,dept) || (kind !== 'complaint' && user.role === 'member' && user.department_id === dept && author === user.id);
}

function authorize(user, dept) {
  requireStaff(user);
  if (!user.office && user.department_id !== dept) throw new AppError(403, '해당 국의 운영 기록에 접근할 수 없습니다.');
}

function unpack(row) {
  const { source_key, ...record } = row;
  const source=source_key?.startsWith('demo:') ? '시연 응답' : source_key ? 'Google Forms' : '직접 등록';
  return { ...record, data: JSON.parse(row.data), source };
}

export function records(db, user) {
  requireStaff(user);
  const rows = user.office
    ? db.prepare(recordSelect + ' ORDER BY c.id DESC').all()
    : db.prepare(recordSelect + " WHERE c.department_id=? AND (c.kind!='complaint' OR ?='manager') ORDER BY c.id DESC").all(user.department_id,user.role);
  return rows.map(unpack);
}

export function getRecord(db, user, id) {
  const row = db.prepare(recordSelect + ' WHERE c.id=?').get(id);
  if (!row) throw new AppError(404, '운영 기록을 찾을 수 없습니다.');
  authorize(user, row.department_id);
  if (row.kind === 'complaint' && user.role === 'member') throw new AppError(403, '민원 원문은 소통운영국장과 집행부가 확인할 수 있습니다.');
  return unpack(row);
}

function departmentId(db, kind) {
  const dept = db.prepare('SELECT id FROM departments WHERE name=?').get(tool(kind).department);
  if (!dept) throw new AppError(409, '이 업무를 담당할 국이 아직 설치되지 않았습니다.');
  return dept.id;
}

function whole(value, max, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) throw new AppError(422, label + '에 올바른 정수를 입력해주세요.');
  return value;
}

function clean(kind, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError(422, '업무 내용을 입력해주세요.');
  const data = Object.fromEntries(tool(kind).fields.map(([key,label]) => {
    const value = text(input[key] ?? '',label,0,key === 'safeTitle' ? 100 : 1500);
    const measurement = measurementFields[key];
    if (value && measurement) {
      const validFormat = measurement.step === '1' ? /^\d+$/.test(value) : /^-?\d+(\.\d{1,2})?$/.test(value);
      if (!validFormat || Number(value) < measurement.min || Number(value) > measurement.max) {
        throw new AppError(422,label + '에 올바른 숫자를 입력해주세요.');
      }
    }
    return [key,value];
  }));
  if (kind !== 'budget') return data;
  if (!Array.isArray(input.lines) || input.lines.length > 30) throw new AppError(422, '회계 항목은 최대 30개까지 추가할 수 있습니다.');
  data.lines = input.lines.map(line => {
    if (!line || !['income', 'expense'].includes(line.direction)) throw new AppError(422, '수입 또는 지출을 선택해주세요.');
    return {
      label: text(line.label, '항목', 1, 100),
      direction: line.direction,
      quantity: whole(line.quantity, 100000, '수량'),
      unitPrice: whole(line.unitPrice, 100000000, '단가'),
      actual: whole(line.actual, 1000000000, '집행액'),
      receipt: text(line.receipt ?? '', '증빙 참조', 0, 100),
    };
  });
  return data;
}

export function createRecord(db, user, input) {
  requireStaff(user);
  const dept = departmentId(db, input.kind);
  if (!canDraft(user,input.kind,dept)) throw new AppError(403, '이 업무 기록을 작성할 권한이 없습니다.');
  const title = text(input.title, '제목', 2, 100);
  const data = clean(input.kind, input.data);
  const status = input.kind === 'complaint' ? 'new' : 'draft';
  const at = now();
  const id = db.prepare('INSERT INTO council_records(kind,department_id,title,data,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(input.kind, dept, title, JSON.stringify(data), status, user.id, at, at).lastInsertRowid;
  return getRecord(db, user, id);
}

function checkVersion(record, input) {
  if (record.version !== input.version) throw new AppError(409, '기록이 변경되었습니다. 목록에서 다시 열어주세요.');
}

export function updateRecord(db, user, id, input) {
  return transaction(db, () => {
    const record = getRecord(db, user, id);
    if (!canDraft(user,record.kind,record.department_id,record.created_by)) throw new AppError(403, '이 업무 기록을 편집할 권한이 없습니다.');
    if (!['draft','new','assigned'].includes(record.status)) throw new AppError(409, '현재 상태에서는 내용을 수정할 수 없습니다.');
    checkVersion(record, input);
    const title = text(input.title, '제목', 2, 100);
    const data = clean(record.kind, input.data);
    if (record.source !== '직접 등록') data.body = record.data.body;
    db.prepare('UPDATE council_records SET title=?, data=?, updated_at=?, version=version+1 WHERE id=?')
      .run(title, JSON.stringify(data), now(), id);
    return getRecord(db, user, id);
  });
}

export function changeStatus(db, user, id, input, notionDestination) {
  return transaction(db, () => {
    const record = getRecord(db, user, id);
    checkVersion(record, input);
    const manager = editable(user, record.department_id);
    const { status } = input;
    const allowed = {
      draft: manager ? ['review'] : [],
      review: user.office ? ['draft','done'] : [],
      done: [],
      new: manager ? ['assigned'] : [],
      assigned: manager ? ['resolved'] : [],
      resolved: [],
    };
    if (!allowed[record.status].includes(status)) throw new AppError(403, '이 상태로 변경할 권한이 없습니다.');
    if (status === 'review' && !Object.values(record.data).some(value => typeof value === 'string' ? value : value.length)) {
      throw new AppError(422, '검토에 필요한 업무 내용을 먼저 입력해주세요.');
    }
    if (status === 'assigned' && !record.data.owner) throw new AppError(422, '담당 부서를 먼저 기록해주세요.');
    if (status === 'resolved' && !record.data.next) throw new AppError(422, '처리 결과를 먼저 기록해주세요.');
    db.prepare('UPDATE council_records SET status=?, reviewed_by=?, updated_at=?, version=version+1 WHERE id=?')
      .run(status, record.status === 'review' ? user.id : null, now(), id);
    if (record.status === 'review') {
      const note = text(input.note ?? '','검토 의견',0,1000);
      db.prepare('INSERT INTO council_review_notes(record_id,note) VALUES(?,?) ON CONFLICT(record_id) DO UPDATE SET note=excluded.note')
        .run(id,note);
    }
    db.prepare('INSERT INTO audit_logs(actor_id,department_id,action,entity_type,entity_id,detail,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(user.id, record.department_id, 'council.' + status, 'council', id, tool(record.kind).title + ' 상태 변경', now());
    if (status === 'resolved') enqueueNotion(db,notionDestination,record);
    return getRecord(db, user, id);
  });
}

export function retryNotion(db,user,id,destination) {
  const record = getRecord(db,user,id);
  if (record.kind !== 'complaint' || !editable(user,record.department_id)) {
    throw new AppError(403,'소통운영국장만 전송을 다시 요청할 수 있습니다.');
  }
  if (!destination) throw new AppError(503,'Notion 연결이 설정되지 않았습니다.');
  const result = db.prepare("UPDATE notion_deliveries SET state='queued',attempts=0,next_at=0 WHERE record_id=? AND destination=? AND state='failed'")
    .run(id,destination);
  if (!result.changes) throw new AppError(409,'전송 상태 또는 연결된 테스트 DB를 확인해주세요.');
  return getRecord(db,user,id);
}

export function formIntake(db, authorization, secret, input, formId, {demo=false}={}) {
  if (!secret || secret.length < 24) throw new AppError(503, 'Google Forms 연결이 설정되지 않았습니다.');
  const digest = value => createHash('sha256').update(value).digest();
  if (!timingSafeEqual(digest(authorization ?? ''), digest('Bearer ' + secret))) throw new AppError(401, '연결 인증에 실패했습니다.');
  if (formId && input.formId !== formId) throw new AppError(403,'연결된 테스트 Google Form의 응답이 아닙니다.');
  const sourceKey = (demo?'demo:':'')+digest(text(input.responseId, '응답 ID', 1, 300)).toString('hex');
  const title = text(input.title, '제목', 2, 100);
  const data = clean('complaint', { category: input.category, body: text(input.body, '내용', 2, 1500) });
  const at = now();
  const result = db.prepare("INSERT INTO council_records(kind,department_id,title,data,status,source_key,created_at,updated_at) VALUES('complaint',?,?,?,'new',?,?,?) ON CONFLICT(source_key) DO NOTHING")
    .run(departmentId(db, 'complaint'), title, JSON.stringify(data), sourceKey, at, at);
  return { received: true, duplicate: result.changes === 0 };
}
