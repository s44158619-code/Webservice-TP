import { randomBytes, randomUUID } from 'node:crypto';
import { openDatabase } from '../src/db.js';
import { formIntake } from '../src/council.js';
import { makeServer } from '../src/server.js';
import { seed } from './seed.js';

const port = Number(process.env.CAMPUSHUB_DEMO_PORT || 3111);
const host = '127.0.0.1';
const origin = process.env.CAMPUSHUB_DEMO_ORIGIN || 'http://' + host + ':' + port;
const demoDatabase = process.env.CAMPUSHUB_DEMO_DB;
if (origin.startsWith('https:') && !demoDatabase) throw new Error('HTTPS 데모 전용 DB 경로가 필요합니다.');
const db = openDatabase(demoDatabase || './data/complaint-local-demo.sqlite');
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  await seed(db,{ password:'CampusDemo!2026' });
}
db.exec(`CREATE TABLE IF NOT EXISTS demo_notion_receipts (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL
)`);

const formsSecret = randomBytes(24).toString('hex');
const formId = 'campushub-local-preview';
const liveFormId = process.env.FORMS_ID;
const liveFormsSecret = process.env.FORMS_WEBHOOK_SECRET;
const liveForms = Boolean(liveFormId && liveFormsSecret?.length >= 24);
const destination = 'c3449d24-be00-4a69-a396-f6ad75cbb648';
const token = randomBytes(24).toString('hex');
const notion = {
  destination,token,
  request:async (url,options) => {
    const payload = JSON.parse(options.body);
    const properties = payload.properties;
    const title = properties?.['공유용 제목']?.title?.[0]?.text?.content;
    const summary = properties?.['공유용 요약']?.rich_text?.[0]?.text?.content;
    const matches = url === 'https://api.notion.com/v1/pages' && options.headers.Authorization === 'Bearer '+token &&
      Object.keys(payload).length === 2 && Object.keys(properties || {}).length === 2 &&
      payload.parent?.data_source_id === destination && typeof title === 'string' && typeof summary === 'string';
    if (!matches) return Response.json({ object:'error' },{ status:400 });
    db.prepare('INSERT INTO demo_notion_receipts(title,summary) VALUES(?,?)').run(title,summary);
    return Response.json({ object:'page' },{ status:201 });
  },
};
const complaintPreview = {
  keepSessionCookie:origin.startsWith('https:'),
  liveForms,
  canReceiveAfter:0,
  receive() {
    if (Date.now() < this.canReceiveAfter) return { cooldown:true };
    const id = randomUUID();
    const received = formIntake(db,'Bearer '+formsSecret,formsSecret,{
      formId,responseId:id,title:'[합성] 도서관 좌석 안내 개선 · '+id.slice(0,6),
      category:'시설·이용',body:'시연용 접수 원문입니다. 좌석 안내를 입구에서도 확인할 수 있게 해주세요.',
    },formId,{demo:true});
    this.canReceiveAfter=Date.now()+5_000;
    return received;
  },
  receipts() {
    return db.prepare('SELECT title,summary FROM demo_notion_receipts ORDER BY id DESC LIMIT 5').all();
  },
};
const { server,stopNotion } = makeServer({ db,origin,formsSecret:liveForms ? liveFormsSecret : formsSecret,
  formId:liveForms ? liveFormId : formId,notion,complaintPreview,secure:origin.startsWith('https:') });
server.listen(port,host,()=>console.log('CampusHub 민원 시연 '+origin));
const stop = () => {
  const pending = stopNotion();
  server.close(async()=>{ await pending; db.close(); process.exit(0); });
};
process.on('SIGINT',stop);
process.on('SIGTERM',stop);
