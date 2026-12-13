import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.js';
import { createFigmaPreview } from '../src/figma-preview.js';
import { seed } from '../scripts/seed.js';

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
