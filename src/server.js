import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { openDatabase, transaction } from './db.js';
import { hashPassword, verifyPassword, createSession, sessionUser, tokenHash } from './auth.js';
import * as service from './service.js';
import * as council from './council.js';
import * as membership from './member-requests.js';
import { wordExport, budgetCsv, notionCsv, zip } from './council-exports.js';
import { createFigmaPreview } from './figma-preview.js';
import { notionConfiguration,startNotionSync } from './notion-sync.js';

const publicRoot=fileURLToPath(new URL('../public/',import.meta.url));
const pluginRoot=new URL('../integrations/figma/',import.meta.url);
const routes = [
  ['GET', /^\/api\/council$/, council.records],
  ['POST', /^\/api\/council$/, (db,u,p,b) => council.createRecord(db,u,b)],
  ['PUT', /^\/api\/council\/(\d+)$/, (db,u,p,b) => council.updateRecord(db,u,+p[1],b)],
  ['PATCH', /^\/api\/council\/(\d+)\/status$/, (db,u,p,b,destination) => council.changeStatus(db,u,+p[1],b,destination)],
  ['POST', /^\/api\/council\/(\d+)\/notion\/retry$/, (db,u,p,b,destination) => council.retryNotion(db,u,+p[1],destination)],
  ['GET', /^\/api\/departments$/, (db,u) => service.departments(db)],
  ['GET', /^\/api\/members$/, (db,u) => service.members(db,u)],
  ['GET', /^\/api\/member-requests$/, membership.listMemberRequests],
  ['PATCH', /^\/api\/member-requests\/(\d+)$/, (db,u,p,b) => membership.decideMembership(db,u,+p[1],b)],
  ['GET', /^\/api\/events$/, (db,u) => service.listEvents(db,u)],
  ['POST', /^\/api\/events$/, (db,u,p,b) => service.createEvent(db,u,b)],
  ['PUT', /^\/api\/events\/(\d+)$/, (db,u,p,b) => service.updateEvent(db,u,+p[1],b)],
  ['PATCH', /^\/api\/events\/(\d+)\/status$/, (db,u,p,b) => service.changeEventStatus(db,u,+p[1],b)],
  ['DELETE', /^\/api\/events\/(\d+)$/, (db,u,p,b) => service.deleteEvent(db,u,+p[1],b)],
  ['POST', /^\/api\/events\/(\d+)\/applications$/, (db,u,p,b) => service.apply(db,u,+p[1],b)],
  ['GET', /^\/api\/events\/(\d+)\/applications$/, (db,u,p) => service.listApplications(db,u,+p[1])],
  ['GET', /^\/api\/applications\/mine$/, (db,u) => service.listApplications(db,u)],
  ['PATCH', /^\/api\/applications\/(\d+)$/, (db,u,p,b) => service.changeApplication(db,u,+p[1],b)],
  ['GET', /^\/api\/tasks$/, (db,u) => service.listTasks(db,u)],
  ['POST', /^\/api\/tasks$/, (db,u,p,b) => service.createTask(db,u,b)],
  ['PUT', /^\/api\/tasks\/(\d+)$/, (db,u,p,b) => service.updateTask(db,u,+p[1],b)],
  ['PATCH', /^\/api\/tasks\/(\d+)\/status$/, (db,u,p,b) => service.changeTask(db,u,+p[1],b)],
  ['DELETE', /^\/api\/tasks\/(\d+)$/, (db,u,p,b) => service.deleteTask(db,u,+p[1],b)],
  ['GET', /^\/api\/activity$/, (db,u) => service.listAudit(db,u)],
  ['PUT', /^\/api\/users\/(\d+)\/role$/, (db,u,p,b) => service.changeUser(db,u,+p[1],b)]
];
async function jsonBody(req) {
  if (!['POST','PUT','PATCH','DELETE'].includes(req.method)) return {};
  if (!(req.headers['content-type']||'').startsWith('application/json')) throw new service.AppError(415,'JSON 형식으로 요청해주세요.');
  let data='';
  for await (const chunk of req) {
    data+=chunk;
    if (Buffer.byteLength(data)>32768) throw new service.AppError(413,'입력 내용이 너무 큽니다.');
  }
  try { const body=JSON.parse(data||'{}'); if (!body || Array.isArray(body) || typeof body!=='object') throw Error(); return body; }
  catch { throw new service.AppError(400,'JSON 요청 형식을 확인해주세요.'); }
}
export function makeServer({db=openDatabase(),origin=process.env.PUBLIC_ORIGIN,secure=process.env.COOKIE_SECURE==='true',
  formsSecret=process.env.FORMS_WEBHOOK_SECRET,formId=process.env.FORMS_ID,notion=notionConfiguration(process.env),
  figmaPreview=process.env.FIGMA_PREVIEW==='true',figmaPluginId=process.env.FIGMA_PLUGIN_ID,complaintPreview=null,logger=console}={}) {
  const attempts=new Map();
  const handleFigma = figmaPreview ? createFigmaPreview(origin) : null;
  const figmaBundle = Boolean(handleFigma && /^\d{10,25}$/.test(figmaPluginId || ''));
  const cookieName = complaintPreview?.keepSessionCookie || !complaintPreview ? 'campushub_session' : 'campushub_complaint_demo';
  const cookie=(token,age=28800)=>`${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure?'; Secure':''}`;
  const identify = token => {
    const user = council.withOffice(db,sessionUser(db,token));
    if (!user) return user;
    if (complaintPreview) user.complaint_preview=true;
    if (handleFigma && user.role==='manager' && user.department_name==='홍보국') {
      user.figma_bridge=true;
      user.figma_bundle=figmaBundle;
    }
    if (user.office || (user.role==='manager' && user.department_name==='소통운영국')) {
      user.intake_integrations={ forms:complaintPreview?.liveForms ?? Boolean(formId && formsSecret?.length>=24),
        notion:!complaintPreview && Boolean(notion?.destination) };
    }
    return user;
  };
  const dummyHash=hashPassword('timing-padding-password-never-an-account');
  const server=createServer(async(req,res)=>{
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    try {
      const path=new URL(req.url,'http://localhost').pathname;
      if (path === '/api/integrations/figma/plugin' && handleFigma) {
        const result = handleFigma(req,res,path,db,null,await jsonBody(req));
        if(result.preflight) { res.writeHead(204); return res.end(); }
        return send(200,result);
      }
      if (!path.startsWith('/api/')) {
        if(req.method!=='GET'&&req.method!=='HEAD')throw new service.AppError(405,'지원하지 않는 요청입니다.');
        const files={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/styles.css':['styles.css','text/css'],'/favicon.svg':['favicon.svg','image/svg+xml'],
          '/council-ui.js':['council-ui.js','text/javascript'],'/council-tools.js':['council-tools.js','text/javascript'],'/figma-card.js':['figma-card.js','text/javascript'],'/council.css':['council.css','text/css'],'/workspace.css':['workspace.css','text/css']};
        const file=files[path];if(!file)throw new service.AppError(404,'페이지를 찾을 수 없습니다.');
        res.writeHead(200,{'Content-Type':`${file[1]}; charset=utf-8`,'Cache-Control':'no-cache'});
        const data=await readFile(resolve(publicRoot,file[0]));res.end(req.method==='HEAD'?undefined:data);return;
      }
      if (!['GET','HEAD'].includes(req.method)) {
        const expected=origin||`http://${req.headers.host}`;
        if (req.headers.origin && req.headers.origin!==expected) throw new service.AppError(403,'허용되지 않은 요청 출처입니다.');
        if(req.headers['sec-fetch-site']==='cross-site')throw new service.AppError(403,'다른 사이트에서 보낸 요청은 허용되지 않습니다.');
      }
      const rawToken=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
      const user=identify(rawToken);
      if(req.method==='GET'&&path==='/api/health')return send(200,{status:'ok',database:db.prepare('SELECT 1 ok').get().ok===1});
      if(req.method==='GET'&&path==='/api/auth/me')return send(200,{user});
      if(req.method==='GET'&&path==='/api/integrations/figma/download') {
        if (!user?.figma_bundle) throw new service.AppError(404,'Figma 플러그인을 내려받을 수 없습니다.');
        const appOrigin = origin || 'http://localhost:3109';
        const bundleFiles = ['manifest.template.json','code.js','ui.html'];
        const [template,code,ui] = await Promise.all(bundleFiles.map(file=>readFile(new URL(file,pluginRoot),'utf8')));
        const manifest = JSON.parse(template);
        manifest.id = figmaPluginId;
        manifest.networkAccess = appOrigin.startsWith('https:')
          ? {allowedDomains:[appOrigin]} : {allowedDomains:['none'],devAllowedDomains:[appOrigin]};
        const bundle = zip({'manifest.json':JSON.stringify(manifest,null,2),'code.js':code,
          'ui.html':ui.replace('data-origin="http://localhost:3109"',`data-origin="${new URL(appOrigin).origin}"`)});
        res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="CampusHub-Figma.zip"','Cache-Control':'no-store'});
        return res.end(bundle);
      }
      const body=await jsonBody(req);
      if(handleFigma && /^\/api\/integrations\/figma\/session(?:\/[a-f0-9-]{36})?$/.test(path)) {
        return send(200,handleFigma(req,res,path,db,user,body));
      }
      if(req.method==='POST'&&path==='/api/integrations/forms') {
        return send(200,council.formIntake(db,req.headers.authorization,formsSecret,body,formId));
      }
      if (complaintPreview && path === '/api/council/complaint-preview') {
        if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) throw new service.AppError(404,'로컬 시연 전용입니다.');
        if (user?.role !== 'manager' || user.department_name !== '소통운영국') throw new service.AppError(403,'소통운영국장만 시연을 실행할 수 있습니다.');
        if (req.method === 'GET') return send(200,{ receipts:complaintPreview.receipts() });
        if (req.method === 'POST') {
          const result=complaintPreview.receive();
          if (result.cooldown) throw new service.AppError(429,'잠시 기다린 뒤 시연 응답을 다시 접수해주세요.');
          return send(201,result);
        }
      }
      if(req.method==='GET') {
        const match = /^\/api\/council\/(\d+)\/(docx|csv)$/.exec(path);
        if(match || path==='/api/council/notion.csv') {
          const word = match?.[2]==='docx';
          const data = word ? wordExport(db,user,+match[1]) : match ? budgetCsv(db,user,+match[1]) : notionCsv(db,user);
          const filename = match ? 'campushub-'+match[1]+'.'+match[2] : 'campushub-notion.csv';
          const contentType = word ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/csv; charset=utf-8';
          res.writeHead(200,{'Content-Type':contentType,'Content-Disposition':'attachment; filename="'+filename+'"','Cache-Control':'no-store'});
          return res.end(data);
        }
      }
      if(req.method==='POST'&&['/api/auth/register','/api/auth/register-member','/api/auth/login'].includes(path)) {
        const key=req.socket.remoteAddress||'unknown',time=Date.now();
        for(const [k,v] of attempts)if(v.until<=time)attempts.delete(k);
        const bucket=attempts.get(key)||{count:0,until:time+60000};
        if(bucket.count>=20)throw new service.AppError(429,'로그인 시도가 많습니다. 잠시 후 다시 시도해주세요.');
        bucket.count++;attempts.set(key,bucket);
        const memberSignup=path.endsWith('/register-member');
        if(memberSignup&&user) {
          return send(201,{request:membership.requestMembership(db,{
            name:user.name,email:user.email,departmentId:body.department_id,existingUser:user
          })});
        }
        const email=service.text(body.email,'이메일',5,150).toLowerCase();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new service.AppError(422,'이메일 형식을 확인해주세요.');
        const password=service.text(body.password,'비밀번호',8,128);
        let account;
        if(memberSignup||path.endsWith('/register')) {
          const name=service.text(body.name,'이름',2,30);
          membership.ensureEmailAvailable(db,email);
          const passwordHash=await hashPassword(password);
          if(memberSignup) {
            return send(201,{request:membership.requestMembership(db,{name,email,passwordHash,departmentId:body.department_id})});
          }
          account=transaction(db,()=>{
            membership.ensureEmailAvailable(db,email);
            const result=db.prepare("INSERT INTO users(email,name,password_hash,role,created_at) VALUES(?,?,?,'student',?)").run(email,name,passwordHash,service.now());
            return {id:Number(result.lastInsertRowid)};
          });
        } else {
          account=db.prepare('SELECT * FROM users WHERE email=?').get(email);
          const pending=account?null:membership.pendingRequest(db,email);
          const valid=await verifyPassword(password,account?.password_hash||pending?.password_hash||await dummyHash);
          if(valid&&pending?.password_hash) {
            const stage=pending.status==='manager_pending'?'지원 국장':'집행부 최종';
            throw new service.AppError(403,`국원 가입 신청이 ${stage} 승인 대기 중입니다.`);
          }
          if(!account||!valid)throw new service.AppError(401,'이메일 또는 비밀번호가 올바르지 않습니다.');
        }
        if(rawToken)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(rawToken));
        const token=createSession(db,account.id);res.setHeader('Set-Cookie',cookie(token));
        return send(path.endsWith('register')?201:200,{user:identify(token)});
      }
      if(req.method==='POST'&&path==='/api/auth/logout') {
        if(rawToken)db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(rawToken));
        res.setHeader('Set-Cookie',cookie('',0));return send(200,{ok:true});
      }
      for(const [method,pattern,handler] of routes) {
        const match=path.match(pattern);
        if(req.method===method&&match)return send(method==='POST'?201:200,handler(db,user,match,body,notion?.destination));
      }
      throw new service.AppError(404,'API를 찾을 수 없습니다.');
    }catch(error){
      const status=error instanceof service.AppError?error.status:500;
      if(status===500)logger.error(error);
      if(!res.headersSent)send(status,{error:status===500?'저장하지 못했습니다. 변경 사항은 반영되지 않았습니다. 잠시 후 다시 시도해주세요.':error.message});
      else res.end();
    }
  });
  server.requestTimeout=15000;server.headersTimeout=10000;
  const stopNotion = startNotionSync(server,db,notion,logger);
  return {server,db,stopNotion};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT||3000),host=process.env.HOST||'127.0.0.1';
  const {server,db,stopNotion}=makeServer();
  server.listen(port,host,()=>console.log(`CampusHub is running at http://${host}:${port}`));
  const stop=()=>{const pending = stopNotion();server.close(async()=>{await pending;db.close();process.exit(0);});};
  process.on('SIGTERM',stop);process.on('SIGINT',stop);
}
