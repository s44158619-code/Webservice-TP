import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { createFigmaPreview } from '../src/figma-preview.js';
import { seed } from '../scripts/seed.js';
import { cardLayout, paletteFromPixels } from '../public/figma-card.js';

test('Figma 로컬 연결은 홍보국장만 발급하고 한 행사에 한 번만 생성한다', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  await seed(db);
  const handler = createFigmaPreview();
  const response = {setHeader() {}};
  const base = '/api/integrations/figma/session';
  const endpoint = '/api/integrations/figma/plugin';
  const pr = {id:5,role:'manager',department_id:4,department_name:'홍보국'};
  const request = (path, body, {user=pr, method='POST', headers={}, address='127.0.0.1'}={}) =>
    handler({method,headers:{host:'127.0.0.1:3109',...headers},socket:{remoteAddress:address}},response,path,db,user,body);
  assert.throws(() => request(base,{}, {user:{id:4,role:'student'}}),{status:403});
  assert.throws(() => request(base,{}, {address:'192.0.2.1'}),{status:404});
  const pair = request(base,{});
  const path = base + '/' + pair.id;
  const connect = {action:'connect',code:pair.code};
  assert.throws(() => request(path,{eventId:1}),{status:409});
  assert.throws(() => request(endpoint,connect,{headers:{origin:'https://example.com'}}),{status:403});
  const {token} = request(endpoint,connect,{headers:{origin:'null'}});
  assert.throws(() => request(endpoint,connect),{status:404});
  const options = {headers:{authorization:'Bearer '+token,origin:'null'}};
  const queued = request(path,{eventId:1}).job;
  assert.equal(queued.state,'queued');
  assert.equal(request(path,{eventId:1}).job.id,queued.id);
  const {draft} = request(endpoint,{action:'poll'},options);
  assert.equal(draft.title,queued.title);
  assert.ok(draft.date && draft.place && draft.deadline);
  assert.equal(Object.hasOwn(draft,'application_count'),false);
  request(endpoint,{action:'created',jobId:draft.id},options);
  assert.equal(request(path,{}, {method:'GET'}).job.state,'created');
  assert.equal(request(endpoint,{action:'poll'},options).draft,null);
  assert.throws(() => request(path,{eventId:1}),{status:409});
});

test('공개 HTTPS의 홍보국 초안은 지정된 호스트에서만 플러그인으로 전달된다', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  await seed(db);
  const host = 'campushub.example.test';
  const handler = createFigmaPreview('https://' + host);
  const response = {setHeader() {}};
  const base = '/api/integrations/figma/session';
  const endpoint = '/api/integrations/figma/plugin';
  const pr = {id:5,role:'manager',department_id:4,department_name:'홍보국'};
  const call = (path,body,{user=pr,headers={},method='POST'}={}) =>
    handler({method,headers:{host,...headers},socket:{remoteAddress:'192.0.2.10'}},response,path,db,user,body);
  assert.throws(()=>call(base,{},{headers:{host:'other.example.test'}}),{status:404});
  assert.throws(()=>call(base,{},{user:{id:1,role:'admin'}}),{status:403});
  const session = call(base,{});
  const {token} = call(endpoint,{action:'connect',code:session.code},{headers:{origin:'null'}});
  const headers = {origin:'null',authorization:'Bearer '+token};
  const sessionPath = base + '/' + session.id;
  const card = {title:'겨울 필름 나이트',theme:'cinema',color:'#654392',teaser:'한 편의 영화가 있는 겨울밤',action:'CampusHub에서 신청'};
  assert.throws(()=>call(sessionPath,{card:{...card,color:'#oops'}}),{status:422});
  const first = call(sessionPath,{card}).job;
  const {draft} = call(endpoint,{action:'poll'},{headers});
  assert.equal(draft.color,card.color);
  assert.equal(draft.teaser,card.teaser);
  assert.equal(draft.theme,card.theme);
  assert.equal(draft.id,first.id);
  call(endpoint,{action:'created',jobId:draft.id},{headers});
  assert.throws(()=>call(sessionPath,{card}),{status:409});
  assert.equal(call(sessionPath,{card:{...card,color:'#8D3F22'}}).job.state,'queued');
});

test('레퍼런스 메모는 레이아웃을 선택하고 이미지에서 보이는 색만 추출한다', () => {
  assert.equal(cardLayout('신입국원 모집','레트로 포스터','auto'),'cinema');
  assert.equal(cardLayout('신입국원 모집','레트로 포스터','workshop'),'workshop');
  const pixels=Uint8ClampedArray.of(160,60,211,255,161,61,212,255,20,179,21,0,255,255,255,255);
  assert.deepEqual(paletteFromPixels(pixels),['#a13dd4']);
});
