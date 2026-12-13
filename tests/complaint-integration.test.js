import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { openDatabase } from '../src/db.js';
import { seed } from '../scripts/seed.js';
import { makeServer } from '../src/server.js';
import { deliverNextNotion } from '../src/notion-sync.js';

test('Forms에서 접수한 민원을 완료하면 공유용 두 항목만 Notion으로 전송한다', async t => {
  const db = openDatabase(':memory:');
  const password = 'TestAccountsOnly!';
  await seed(db,{password});
  const formsSecret = 'dummy-forms-secret-for-local-tests';
  const formId = 'local-google-form';
  const destination = 'e2b8b456-a8ed-4115-a92d-35a9106d7d01';
  const deliveries = [];
  const notion = { token:'dummy-notion-test-token',destination,request:async (url,options) => {
    deliveries.push({ url,body:JSON.parse(options.body) });
    return Response.json({ object:'page' });
  } };
  const { server } = makeServer({db,formsSecret,formId,notion});
  t.after(() => db.close());
  const request = (url,method,body,headers={}) => new Promise(resolve => {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    Object.assign(req,{url,method,socket:{remoteAddress:'127.0.0.1'},headers:{
      'content-type':'application/json',...Object.fromEntries(Object.entries(headers).map(([key,value])=>[key.toLowerCase(),value])),
    }});
    const output = new Headers();
    const res = {
      statusCode:200, headersSent:false,
      setHeader(name,value) { output.set(name,value); },
      writeHead(code,values) {
        this.statusCode=code;
        this.headersSent=true;
        for (const [name,value] of Object.entries(values)) output.set(name,value);
      },
      end(payload) { resolve(new Response(payload,{status:this.statusCode,headers:output})); },
    };
    server.emit('request',req,res);
  });
  const login = await request('/api/auth/login','POST',{ email:'communication@campushub.test',password });
  assert.equal(login.status,200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const webhook = { Authorization:'Bearer '+formsSecret };
  const intake = { formId,responseId:'response-id-private',title:'내부 접수 제목',body:'외부로 전송하면 안 되는 원문',category:'시설' };
  assert.equal((await request('/api/integrations/forms','POST',{...intake,formId:'another-form'},webhook)).status,403);
  const sendForm = () => request('/api/integrations/forms','POST',intake,webhook).then(response => response.json());
  assert.equal((await sendForm()).duplicate,false);
  assert.equal((await sendForm()).duplicate,true);
  const read = () => request('/api/council','GET',undefined,{cookie}).then(response => response.json());
  const record = (await read()).find(item => item.source === 'Google Forms');
  assert.equal(record.status,'new');
  const data = {...record.data,owner:'소통운영국',next:'가상 안내 조치',safeTitle:'시설 안내 개선',summary:'안내 문구를 개선했습니다.'};
  const itemUrl = '/api/council/'+record.id;
  const edited = await request(itemUrl,'PUT',{title:record.title,version:record.version,data},{cookie}).then(response => response.json());
  const advance = (status,version) => request(itemUrl+'/status','PATCH',{status,version},{cookie}).then(response => response.json());
  const assigned = await advance('assigned',edited.version);
  await deliverNextNotion(db,notion);
  assert.equal(deliveries.length,0);
  const completed = await advance('resolved',assigned.version);
  assert.equal(completed.notion_status,'queued');
  await Promise.all([deliverNextNotion(db,notion),deliverNextNotion(db,notion)]);
  assert.equal((await read()).find(item => item.id === record.id).notion_status,'sent');
  assert.deepEqual(deliveries,[{
    url:'https://api.notion.com/v1/pages',
    body:{
      parent:{type:'data_source_id',data_source_id:destination},
      properties:{
        '공유용 제목':{title:[{type:'text',text:{content:data.safeTitle}}]},
        '공유용 요약':{rich_text:[{type:'text',text:{content:data.summary}}]},
      },
    },
  }]);
});

test('결과가 불확실한 Notion 요청은 중복 생성을 피하기 위해 재전송하지 않는다', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  await seed(db);
  const { id } = db.prepare("SELECT id FROM council_records WHERE status='resolved'").get();
  db.prepare("INSERT INTO notion_deliveries(record_id,destination,title,summary,state) VALUES(?,?,'예시','예시','queued')").run(id,'test');
  let requests = 0;
  const config = { token:'test',destination:'test',request:() => { requests++; throw new Error('timeout'); } };
  await deliverNextNotion(db,config);
  await deliverNextNotion(db,config);
  assert.equal(requests,1);
  assert.equal(db.prepare('SELECT state FROM notion_deliveries WHERE record_id=?').get(id).state,'uncertain');
});
