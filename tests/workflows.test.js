import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { openDatabase } from '../src/db.js';
import { makeServer } from '../src/server.js';
import { seed } from '../scripts/seed.js';
import { createSession,sessionUser,tokenHash } from '../src/auth.js';
import * as service from '../src/service.js';

const password='test-only-not-a-real-account-password';
async function fixture(t){
  const db=openDatabase(':memory:');await seed(db,{password});
  const {server}=makeServer({db,logger:{error(){}}});
  const http=process.env.TEST_HTTP==='1';
  if(http)await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{if(http){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}db.close();});
  const base=http?`http://127.0.0.1:${server.address().port}`:null;
  async function request(path,{method='GET',body,cookie,headers={}}={}){
    const requestHeaders={...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...headers};
    if(http){
      const r=await fetch(base+'/api'+path,{method,headers:requestHeaders,body:body?JSON.stringify(body):undefined});
      return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie'),headers:r.headers};
    }
    // Exercise the actual HTTP request listener without requiring loopback socket permission.
    return new Promise((resolve,reject)=>{
      const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
      Object.assign(req,{url:'/api'+path,method,headers:Object.fromEntries(Object.entries(requestHeaders).map(([k,v])=>[k.toLowerCase(),v])),socket:{remoteAddress:'127.0.0.1'}});
      req.headers.host='localhost';
      const responseHeaders=new Map();
      const res={headersSent:false,status:200,setHeader(k,v){responseHeaders.set(k.toLowerCase(),v);},
        writeHead(status,values){this.status=status;this.headersSent=true;for(const [k,v]of Object.entries(values||{}))this.setHeader(k,v);},
        end(data){try{resolve({status:this.status,body:JSON.parse(data),cookie:responseHeaders.get('set-cookie'),headers:responseHeaders});}catch(e){reject(e);}}};
      server.emit('request',req,res);
    });
  }
  const login=async email=>{const r=await request('/auth/login',{method:'POST',body:{email,password}});assert.equal(r.status,200);return r.cookie.split(';')[0];};
  const users=Object.fromEntries(db.prepare('SELECT * FROM users').all().map(u=>[u.role==='manager'&&u.department_id===4?'pr':u.role,u]));
  // Name the planning member explicitly; another department also has a member.
  users.member=db.prepare('SELECT * FROM users WHERE id=3').get();users.manager=db.prepare('SELECT * FROM users WHERE id=2').get();
  users.admin=db.prepare("SELECT * FROM users WHERE email='admin@campushub.test'").get();
  return {db,server,base,request,login,users};
}
const eventBody=(department_id=1)=>({department_id,title:'테스트 프로그램',description:'업무 규칙 검증을 위한 프로그램',category:'교육',location:'세미나실',capacity:1,deadline:new Date(Date.now()+86400000).toISOString(),starts_at:new Date(Date.now()+172800000).toISOString()});
const createOpen=(db,u,body=eventBody())=>{let e=service.createEvent(db,u,body);return service.changeEventStatus(db,u,e.id,{status:'open',version:e.version});};
const expectError=(status,fn)=>assert.throws(fn,e=>e instanceof service.AppError&&e.status===status);

test('가입은 입력된 역할을 무시하고 학생으로 생성하며 비밀번호·세션을 원문 저장하지 않는다',async t=>{
  const {db,request}=await fixture(t);
  const r=await request('/auth/register',{method:'POST',body:{email:'new@school.test',name:'새로운 학우',password,role:'admin',department_id:1}});
  assert.equal(r.status,201);assert.equal(r.body.user.role,'student');assert.equal(r.body.user.department_id,null);
  assert.match(r.cookie,/HttpOnly/);assert.match(r.cookie,/SameSite=Lax/);
  const stored=db.prepare('SELECT password_hash FROM users WHERE id=?').get(r.body.user.id).password_hash;
  assert.notEqual(stored,password);assert.match(stored,/^[a-f0-9]{32}:[a-f0-9]{128}$/);
  const token=r.cookie.split(';')[0].split('=')[1];assert.ok(db.prepare('SELECT * FROM sessions WHERE token_hash=?').get(tokenHash(token)));
  assert.equal(db.prepare('SELECT * FROM sessions WHERE token_hash=?').get(token),undefined);
});
test('동시 중복 가입 요청 중 하나만 성공하고 서버 오류나 중복 사용자가 발생하지 않는다',async t=>{
  const {db,request}=await fixture(t);
  const body={name:'중복 학우',email:'race@school.test',password};
  const results=await Promise.all([request('/auth/register',{method:'POST',body}),request('/auth/register',{method:'POST',body})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE email='race@school.test'").get().n,1);
});
test('국원 가입은 담당 국장과 집행부 한 명의 순차 승인으로 계정을 한 번만 연다',async t=>{
  const {db,request,login}=await fixture(t);
  const body={email:'new-member@school.test',name:'새 국원',password,department_id:1,role:'admin'};
  const post=(path,input=body)=>request(path,{method:'POST',body:input});
  const signed=await post('/auth/register-member');
  assert.equal(signed.status,201);
  assert.equal(signed.cookie,undefined);
  assert.equal(signed.body.request.status,'manager_pending');
  const id=signed.body.request.id;
  assert.equal(Object.hasOwn(signed.body.request,'password_hash'),false);
  assert.equal(db.prepare('SELECT id FROM users WHERE email=?').get(body.email),undefined);
  assert.equal((await post('/auth/register')).status,409);
  assert.equal((await post('/auth/login',{...body,password:'IncorrectPassword!'})).status,401);
  const pending=await post('/auth/login');
  assert.equal(pending.status,403);assert.match(pending.body.error,/국장/);
  const director=await login('planning@campushub.test');
  const other=await login('pr@campushub.test');
  const admin=await login('admin@campushub.test');
  const president=await login('president@campushub.test');
  const vice=await login('vice@campushub.test');
  const queue=cookie=>request('/member-requests',{cookie});
  const decide=(cookie,version)=>request('/member-requests/'+id,{method:'PATCH',cookie,body:{decision:'approve',version}});
  assert.deepEqual((await queue(other)).body,[]);
  assert.deepEqual((await queue(president)).body,[]);
  assert.equal((await decide(other,1)).status,404);
  assert.equal((await decide(admin,1)).status,403);
  assert.equal((await decide(president,1)).status,409);
  const first=await decide(director,1);
  assert.equal(first.body.status,'executive_pending');
  assert.equal((await decide(director,first.body.version)).status,409);
  assert.match((await post('/auth/login')).body.error,/집행부/);
  assert.equal((await queue(vice)).body[0].id,id);
  const finals=await Promise.all([decide(president,first.body.version),decide(vice,first.body.version)]);
  assert.deepEqual(finals.map(response=>response.status).sort(),[200,409]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE email=?").get(body.email).n,1);
  assert.equal(db.prepare('SELECT password_hash FROM member_requests WHERE id=?').get(id).password_hash,null);
  const approved=await post('/auth/login');
  assert.equal(approved.body.user.role,'member');
  assert.equal(approved.body.user.department_id,1);
  assert.equal((await request('/tasks',{cookie:approved.cookie.split(';')[0]})).status,200);
});
test('기존 학우는 심사 중 학우 권한을 유지하고 반려 후 재신청할 수 있다',async t=>{
  const {request,login,users}=await fixture(t);
  const student=await login('student@campushub.test');
  const director=await login('pr@campushub.test');
  const chair=await login('chair@campushub.test');
  const admin=await login('admin@campushub.test');
  const apply=()=>request('/auth/register-member',{method:'POST',cookie:student,body:{department_id:4}});
  const decision=(cookie,record,value)=>request('/member-requests/'+record.id,{method:'PATCH',cookie,body:{decision:value,version:record.version}});
  const first=(await apply()).body.request;
  assert.equal((await apply()).status,409);
  assert.equal((await request('/member-requests',{cookie:student})).body[0].id,first.id);
  assert.equal((await request('/tasks',{cookie:student})).status,403);
  assert.equal((await request('/users/'+users.student.id+'/role',{method:'PUT',cookie:admin,body:{role:'member',department_id:4}})).status,409);
  assert.equal((await decision(director,first,'reject')).body.status,'rejected');
  const second=(await apply()).body.request;
  const next=(await decision(director,second,'approve')).body;
  assert.equal((await decision(chair,next,'approve')).body.status,'approved');
  assert.equal((await request('/auth/me',{cookie:student})).body.user,null);
  const approved=await login('student@campushub.test');
  const {user}=(await request('/auth/me',{cookie:approved})).body;
  assert.equal(user.role,'member');
  assert.equal(user.id,users.student.id);
  assert.equal(user.department_id,4);
});
test('만료·변조·로그아웃된 세션은 보호 API에 접근하지 못한다',async t=>{
  const {db,request,login}=await fixture(t);
  assert.equal((await request('/tasks')).status,401);
  const cookie=await login('planning@campushub.test');
  assert.equal((await request('/tasks',{cookie})).status,200);
  assert.equal((await request('/tasks',{cookie:cookie+'changed'})).status,401);
  await request('/auth/logout',{method:'POST',body:{},cookie});
  assert.equal((await request('/tasks',{cookie})).status,401);
  const token=createSession(db,2);db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(Date.now()-1,tokenHash(token));
  assert.equal(sessionUser(db,token),null);
});
test('다른 사이트의 상태 변경 요청과 JSON이 아닌 요청을 거절한다',async t=>{
  const {request,login}=await fixture(t);const cookie=await login('planning@campushub.test');
  assert.equal((await request('/events',{method:'POST',body:eventBody(),cookie,headers:{Origin:'https://another-site.test'}})).status,403);
  assert.equal((await request('/events',{method:'POST',body:eventBody(),cookie,headers:{'Content-Type':'text/plain'}})).status,415);
});
test('학생은 내부 업무에 접근하지 못하고 국장은 타 부서 조회·수정을 할 수 없다',async t=>{
  const {db,request,login,users}=await fixture(t);const student=await login('student@campushub.test'),manager=await login('planning@campushub.test');
  assert.equal((await request('/tasks',{cookie:student})).status,403);
  const own=await request('/tasks',{cookie:manager});assert.ok(own.body.length>0);assert.ok(own.body.every(t=>t.department_id===1));
  expectError(403,()=>service.createEvent(db,users.manager,eventBody(4)));
  const foreign=db.prepare('SELECT * FROM tasks WHERE department_id=4 LIMIT 1').get();
  const result=await request(`/tasks/${foreign.id}/status`,{method:'PATCH',body:{status:'review',version:foreign.version},cookie:manager});
  assert.equal(result.status,403);assert.equal(db.prepare('SELECT status FROM tasks WHERE id=?').get(foreign.id).status,foreign.status);
  expectError(403,()=>service.listApplications(db,users.pr,1));
});
test('모집 초안 등록·수정·공개와 삭제/취소 규칙이 적용된다',async t=>{
  const {db,users}=await fixture(t);const input=eventBody();let e=service.createEvent(db,users.manager,input);
  assert.equal(e.status,'draft');assert.ok(!service.listEvents(db,users.student).some(x=>x.id===e.id));
  e=service.updateEvent(db,users.manager,e.id,{...input,title:'수정된 프로그램',version:e.version});assert.equal(e.title,'수정된 프로그램');
  expectError(409,()=>service.updateEvent(db,users.manager,e.id,{...input,version:1}));
  e=service.changeEventStatus(db,users.manager,e.id,{status:'open',version:e.version});
  assert.ok(service.listEvents(db,users.student).some(x=>x.id===e.id));
  expectError(409,()=>service.deleteEvent(db,users.manager,e.id,{version:e.version}));
  const draft=service.createEvent(db,users.manager,input);service.deleteEvent(db,users.manager,draft.id,{version:draft.version});
  assert.equal(db.prepare('SELECT id FROM events WHERE id=?').get(draft.id),undefined);
});
test('잘못된 입력과 신청 마감·시간 순서를 검사한다',async t=>{
  const {db,users}=await fixture(t);
  expectError(422,()=>service.createEvent(db,users.manager,{...eventBody(),capacity:0}));
  expectError(422,()=>service.createEvent(db,users.manager,{...eventBody(),deadline:'not-a-date'}));
  expectError(422,()=>service.createEvent(db,users.manager,{...eventBody(),starts_at:new Date().toISOString()}));
  const e=createOpen(db,users.manager);db.prepare('UPDATE events SET deadline=? WHERE id=?').run(new Date(Date.now()-1).toISOString(),e.id);
  expectError(409,()=>service.apply(db,users.student,e.id,{note:'마감 후 신청'}));
});
test('신청 중복·타인 취소·종료된 상태 변경을 거절하고 기존 데이터를 유지한다',async t=>{
  const {db,users}=await fixture(t);const e=createOpen(db,users.manager);let a=service.apply(db,users.student,e.id,{note:'참여 신청합니다.'});
  expectError(409,()=>service.apply(db,users.student,e.id,{note:'두 번째 요청'}));
  expectError(403,()=>service.changeApplication(db,users.member,a.id,{status:'cancelled',version:a.version}));
  a=service.changeApplication(db,users.student,a.id,{status:'cancelled',version:a.version});
  expectError(409,()=>service.changeApplication(db,users.manager,a.id,{status:'approved',version:a.version}));
  expectError(409,()=>service.apply(db,users.student,e.id,{note:'취소 후 다시 신청'}));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM applications WHERE event_id=?').get(e.id).n,1);
});
test('남은 정원 1명에 승인 요청이 동시에 들어와도 정확히 한 명만 승인한다',async t=>{
  const {db,request,login,users}=await fixture(t);const e=createOpen(db,users.manager);
  const a=service.apply(db,users.student,e.id,{note:'첫 번째 참가자'}),b=service.apply(db,users.member,e.id,{note:'두 번째 참가자'});
  const cookie=await login('planning@campushub.test');
  const results=await Promise.all([a,b].map(x=>request(`/applications/${x.id}`,{method:'PATCH',body:{status:'approved',version:x.version},cookie})));
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM applications WHERE event_id=? AND status='approved'").get(e.id).n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE entity_type='application' AND action='application.status' AND entity_id IN (?,?)").get(a.id,b.id).n,1);
});
test('승인 중 audit INSERT가 실패하면 신청 상태·버전도 함께 롤백된다',async t=>{
  const {db,request,login,users}=await fixture(t);const e=createOpen(db,users.manager),a=service.apply(db,users.student,e.id,{note:'오류 복구 확인'});
  db.exec("CREATE TRIGGER simulate_storage_failure BEFORE INSERT ON audit_logs WHEN NEW.action='application.status' BEGIN SELECT RAISE(ABORT,'test storage failure'); END;");
  const cookie=await login('planning@campushub.test');
  const r=await request(`/applications/${a.id}`,{method:'PATCH',body:{status:'approved',version:a.version},cookie});
  assert.equal(r.status,500);assert.ok(!r.body.error.includes('test storage failure'));
  const after=db.prepare('SELECT * FROM applications WHERE id=?').get(a.id);assert.equal(after.status,'pending');assert.equal(after.version,1);
  db.exec('DROP TRIGGER simulate_storage_failure');
  assert.equal((await request(`/applications/${a.id}`,{method:'PATCH',body:{status:'approved',version:a.version},cookie})).status,200);
});
test('행사 취소 시 모든 대기·승인 신청을 원자적으로 취소하고 재처리를 막는다',async t=>{
  const {db,users}=await fixture(t);const e=createOpen(db,users.manager);let a=service.apply(db,users.student,e.id,{note:'참여 신청합니다.'});
  a=service.changeApplication(db,users.manager,a.id,{status:'approved',version:a.version});service.apply(db,users.member,e.id,{note:'참여를 기다립니다.'});
  db.exec("CREATE TRIGGER fail_cancel BEFORE INSERT ON audit_logs WHEN NEW.action='event.status' BEGIN SELECT RAISE(ABORT,'failure'); END;");
  assert.throws(()=>service.changeEventStatus(db,users.manager,e.id,{status:'cancelled',version:e.version}));
  assert.equal(db.prepare('SELECT status FROM events WHERE id=?').get(e.id).status,'open');
  assert.equal(db.prepare('SELECT status FROM applications WHERE id=?').get(a.id).status,'approved');
  db.exec('DROP TRIGGER fail_cancel');
  service.changeEventStatus(db,users.manager,e.id,{status:'cancelled',version:e.version});
  assert.ok(db.prepare('SELECT status FROM applications WHERE event_id=?').all(e.id).every(x=>x.status==='cancelled'));
  expectError(409,()=>service.apply(db,users.pr,e.id,{note:'취소 행사 신청'}));
});
test('출석은 행사 시작 후 승인된 건에만 허용되며 종료 후 변경할 수 없다',async t=>{
  const {db,users}=await fixture(t);const e=createOpen(db,users.manager);let a=service.apply(db,users.student,e.id,{note:'출석 흐름 확인'});
  expectError(409,()=>service.changeApplication(db,users.manager,a.id,{status:'attended',version:a.version}));
  a=service.changeApplication(db,users.manager,a.id,{status:'approved',version:a.version});
  expectError(409,()=>service.changeApplication(db,users.manager,a.id,{status:'attended',version:a.version}));
  db.prepare('UPDATE events SET starts_at=? WHERE id=?').run(new Date(Date.now()-1000).toISOString(),e.id);
  a=service.changeApplication(db,users.manager,a.id,{status:'attended',version:a.version});assert.equal(a.status,'attended');
  expectError(409,()=>service.changeEventStatus(db,users.manager,e.id,{status:'cancelled',version:e.version}));
  let updated=service.changeEventStatus(db,users.manager,e.id,{status:'closed',version:e.version});
  updated=service.changeEventStatus(db,users.manager,e.id,{status:'completed',version:updated.version});
  expectError(409,()=>service.changeApplication(db,users.student,a.id,{status:'cancelled',version:a.version}));
});
test('국원은 본인 업무만 진행하고 완료는 국장 검토를 거친다',async t=>{
  const {db,users}=await fixture(t);
  const input={department_id:1,assignee_id:3,title:'업무 전체 흐름',description:'담당자 실행 후 국장 검토',priority:'high',due_date:'2027-01-01'};
  let task=service.createTask(db,users.manager,input);
  expectError(403,()=>service.changeTask(db,users.pr,task.id,{status:'progress',version:task.version}));
  expectError(409,()=>service.changeTask(db,users.member,task.id,{status:'done',version:task.version}));
  task=service.changeTask(db,users.member,task.id,{status:'progress',version:task.version});
  expectError(409,()=>service.deleteTask(db,users.manager,task.id,{version:task.version}));
  task=service.changeTask(db,users.member,task.id,{status:'review',version:task.version});
  expectError(409,()=>service.changeTask(db,users.member,task.id,{status:'done',version:task.version}));
  task=service.changeTask(db,users.manager,task.id,{status:'progress',version:task.version});
  task=service.changeTask(db,users.member,task.id,{status:'review',version:task.version});
  task=service.changeTask(db,users.manager,task.id,{status:'done',version:task.version});
  expectError(409,()=>service.updateTask(db,users.manager,task.id,{...input,version:task.version}));assert.equal(task.status,'done');
});
test('타인 업무 진행·타 부서 배정·유효하지 않은 마감일을 차단하고 미시작 업무 CRUD를 지원한다',async t=>{
  const {db,users}=await fixture(t);
  const input={department_id:1,assignee_id:2,title:'업무 초안',description:'검증 내용',priority:'normal',due_date:'2027-02-01'};
  let task=service.createTask(db,users.manager,input);
  expectError(403,()=>service.changeTask(db,users.member,task.id,{status:'progress',version:task.version}));
  expectError(422,()=>service.createTask(db,users.manager,{...input,assignee_id:6}));
  expectError(422,()=>service.createTask(db,users.manager,{...input,due_date:'2027-02-31'}));
  task=service.updateTask(db,users.manager,task.id,{...input,title:'변경된 업무',version:task.version});assert.equal(task.title,'변경된 업무');
  expectError(409,()=>service.changeTask(db,users.manager,task.id,{status:'progress',version:1}));
  service.deleteTask(db,users.manager,task.id,{version:task.version});assert.equal(db.prepare('SELECT id FROM tasks WHERE id=?').get(task.id),undefined);
});
test('관리자만 권한을 변경하며 업무가 남은 구성원은 부서를 바꿀 수 없다',async t=>{
  const {db,users}=await fixture(t);expectError(403,()=>service.changeUser(db,users.manager,4,{role:'manager',department_id:1}));
  expectError(409,()=>service.changeUser(db,users.admin,1,{role:'student'}));
  expectError(409,()=>service.changeUser(db,users.admin,3,{role:'member',department_id:4}));
  const token=createSession(db,4);service.changeUser(db,users.admin,4,{role:'member',department_id:1});
  assert.equal(sessionUser(db,token),null);assert.equal(db.prepare('SELECT role FROM users WHERE id=4').get().role,'member');
});
test('변경 기록은 부서 범위로 제한되고 일반 학생에게 노출되지 않는다',async t=>{
  const {db,users}=await fixture(t);createOpen(db,users.pr,eventBody(4));
  expectError(403,()=>service.listAudit(db,users.student));
  assert.ok(service.listAudit(db,users.manager).every(a=>a.department_id===1));
  assert.ok(service.listAudit(db,users.admin).some(a=>a.department_id===4));
});
test('파일 DB를 닫고 다시 열어도 회원·프로그램·신청 결과가 유지된다',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'campushub-test-'));const file=join(folder,'test.sqlite');let db=openDatabase(file);
  t.after(()=>{if(db.isOpen)db.close();rmSync(folder,{recursive:true,force:true});});
  await seed(db,{password});const users=db.prepare('SELECT * FROM users').all();const e=createOpen(db,users.find(u=>u.id===2));
  const a=service.apply(db,users.find(u=>u.id===4),e.id,{note:'재시작 후에도 남아야 합니다.'});db.close();db=openDatabase(file);
  assert.equal(db.prepare('SELECT status FROM applications WHERE id=?').get(a.id).status,'pending');assert.equal(db.prepare('SELECT title FROM events WHERE id=?').get(e.id).title,e.title);
});

test('객체가 아닌 JSON 본문은 400으로 거절하고 데이터를 바꾸지 않는다',async t=>{
  const {db,request,login}=await fixture(t);const cookie=await login('planning@campushub.test');
  const before=db.prepare('SELECT COUNT(*) n FROM events').get().n;
  assert.equal((await request('/events',{method:'POST',body:[eventBody()],cookie})).status,400);
  assert.equal((await request('/events',{method:'POST',body:'행사',cookie})).status,400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM events').get().n,before);
});

test('32KB를 넘는 본문은 413, 없는 API 경로는 404를 반환한다',async t=>{
  const {request,login}=await fixture(t);const cookie=await login('planning@campushub.test');
  const big=await request('/events',{method:'POST',body:{...eventBody(),description:'가'.repeat(12000)},cookie});
  assert.equal(big.status,413);
  const missing=await request('/not-found',{cookie});
  assert.equal(missing.status,404);assert.match(missing.body.error,/API/);
});
