const pageEndpoint = 'https://api.notion.com/v1/pages';
const notionVersion = '2025-09-03';
const requestTimeout = 10_000;

export function notionConfiguration(env) {
  const token = env.NOTION_TOKEN?.trim();
  const destination = env.NOTION_DATA_SOURCE_ID?.trim().toLowerCase();
  if (!token && !destination) return null;
  if (!token || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(destination || '')) {
    throw new Error('NOTION_TOKEN과 NOTION_DATA_SOURCE_ID를 함께 설정해주세요.');
  }
  return { token,destination };
}

export function enqueueNotion(db, destination, record) {
  const { safeTitle,summary } = record.data;
  if (destination && safeTitle && summary) {
    db.prepare("INSERT INTO notion_deliveries(record_id,destination,title,summary,state) VALUES(?,?,?,?,'queued')")
      .run(record.id,destination,safeTitle,summary);
  }
}

export async function deliverNextNotion(db, { token,destination,request=fetch }, time=Date.now()) {
  db.prepare("UPDATE notion_deliveries SET state='uncertain' WHERE destination=? AND state='sending' AND next_at<=?")
    .run(destination,time);
  const job = db.prepare(`UPDATE notion_deliveries SET state='sending',attempts=attempts+1,next_at=?
    WHERE record_id=(SELECT record_id FROM notion_deliveries
      WHERE destination=? AND state='queued' AND next_at<=? ORDER BY next_at,record_id LIMIT 1)
    RETURNING record_id,title,summary,attempts`).get(time + 60_000,destination,time);
  if (!job) return;

  const richText = content => [{ type:'text', text:{ content } }];
  let state = 'uncertain';
  let nextAt = 0;
  try {
    const response = await request(pageEndpoint,{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(requestTimeout),
      headers:{ Authorization:'Bearer '+token,'Notion-Version':notionVersion,'Content-Type':'application/json' },
      body:JSON.stringify({
        parent:{ type:'data_source_id',data_source_id:destination },
        properties:{
          '공유용 제목':{ title:richText(job.title) },
          '공유용 요약':{ rich_text:richText(job.summary) },
        },
      }),
    });
    if (response.ok) {
      if ((await response.json()).object === 'page') state = 'sent';
    } else if (response.status === 429 && job.attempts < 6) {
      const retryAfter = Number(response.headers.get('Retry-After')) || 0;
      state = 'queued';
      nextAt = Date.now() + Math.max(retryAfter,2 ** job.attempts) * 1000;
    } else if ([400,401,403,404,429].includes(response.status)) {
      state = 'failed';
    }
  } catch {
    // A timed-out create may have reached Notion. Verify the destination before retrying it.
  }
  db.prepare("UPDATE notion_deliveries SET state=?,next_at=? WHERE record_id=? AND state='sending' AND attempts=?")
    .run(state,nextAt,job.record_id,job.attempts);
}

export function startNotionSync(server, db, config, logger) {
  let timer;
  let running;
  if (config) {
    const tick = () => {
      if (running) return;
      running = deliverNextNotion(db,config)
        .catch(() => logger.error('Notion 전송 대기열을 업데이트하지 못했습니다.'))
        .finally(() => { running = null; });
    };
    server.once('listening',() => {
      timer = setInterval(tick,2000);
      timer.unref();
      tick();
    });
  }
  const stop = () => { clearInterval(timer); return running; };
  server.once('close',stop);
  return stop;
}
