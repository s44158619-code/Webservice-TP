import { randomBytes, randomUUID } from 'node:crypto';
import { AppError, listEvents, requireUser } from './service.js';
import { cardLayouts, colorHex } from '../public/figma-card.js';

const lifetime = 20 * 60_000;
const pluginPath = '/api/integrations/figma/plugin';
const appPath = '/api/integrations/figma/session';
const allowedHosts = new Set(['127.0.0.1:3109', 'localhost:3109']);
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const formatter = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul',
});

function designCard(value) {
  if (!value || typeof value !== 'object') throw new AppError(422,'카드 초안을 확인해주세요.');
  const limits = {title:100,date:100,place:120,deadline:100,audience:120,action:180,teaser:120};
  const card = {};
  for (const [key,limit] of Object.entries(limits)) {
    const text = value[key] ?? '';
    if (typeof text !== 'string' || text.length > limit) throw new AppError(422,'카드에 담을 문구를 짧게 줄여주세요.');
    card[key] = text.trim();
  }
  if (!card.title || !Object.hasOwn(cardLayouts,value.theme) || (value.color && !colorHex.test(value.color))) {
    throw new AppError(422,'제목과 디자인 설정을 확인해주세요.');
  }
  return {...card,theme:value.theme,color:value.color || ''};
}

export function createFigmaPreview(origin) {
  const publicHost = typeof origin === 'string' && origin.startsWith('https:') ? new URL(origin).host : null;
  const sessions = new Map();
  function prune() {
    for (const [id, session] of sessions) {
      if (session.expiresAt <= Date.now()) sessions.delete(id);
    }
  }

  function appSession(id, user) {
    const session = sessions.get(id);
    if (!session || session.owner !== user.id) throw new AppError(404, '연결 시간이 지났습니다. 새 연결 코드를 만들어주세요.');
    return session;
  }

  function status(session) {
    return {
      id: session.id, expiresAt: session.expiresAt, connected: Boolean(session.receiver),
      job: session.job && { id: session.job.id, eventId: session.job.eventId, title: session.job.title, state: session.job.state },
    };
  }

  return (req, res, path, db, user, body) => {
    const host = req.headers.host;
    if (!(allowedHosts.has(host) && loopback.has(req.socket.remoteAddress)) && host !== publicHost) {
      throw new AppError(404, '이 주소에서는 Figma 연결을 사용할 수 없습니다.');
    }
    const origin = req.headers.origin;
    const plugin = path === pluginPath;
    if (plugin) {
      if (origin && !['null','https://www.figma.com','https://figma.com'].includes(origin)) {
        throw new AppError(403, 'Figma 플러그인에서 연결해주세요.');
      }
      if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        if (allowedHosts.has(host) && req.headers['access-control-request-private-network'] === 'true') {
          res.setHeader('Access-Control-Allow-Private-Network', 'true');
        }
        return { preflight: true };
      }
    }

    prune();
    if (plugin && req.method === 'POST' && body.action === 'connect') {
      const code = typeof body.code === 'string' ? body.code.toUpperCase() : '';
      const session = /^[0-9A-F]{16}$/.test(code) && [...sessions.values()].find(item => item.code === code);
      if (!session) throw new AppError(404, '코드가 만료되었거나 이미 사용되었습니다.');
      session.receiver = randomBytes(24).toString('base64url');
      session.code = null;
      return { token: session.receiver };
    }
    if (plugin && req.method === 'POST') {
      const auth = req.headers.authorization;
      const session = [...sessions.values()].find(item => item.receiver && auth === 'Bearer ' + item.receiver);
      if (!session) throw new AppError(401, '연결 시간이 지났습니다. CampusHub에서 새 코드를 만들어주세요.');
      if (body.action === 'poll') {
        return { draft: session.job?.state === 'queued' ? session.job : null };
      }
      if (['created','failed'].includes(body.action) && session.job?.id === body.jobId) {
        session.job.state = body.action;
        if (body.action === 'created') session.completedEvents.add(session.job.key);
        return { received: true };
      }
      throw new AppError(409, '현재 카드 요청과 일치하지 않습니다.');
    }
    if (plugin) throw new AppError(405, '지원하지 않는 요청입니다.');

    requireUser(user);
    if (user.role !== 'manager' || user.department_name !== '홍보국') {
      throw new AppError(403, '홍보국장만 테스트 카드를 보낼 수 있습니다.');
    }
    if (path === appPath && req.method === 'POST') {
      for (const [id, session] of sessions) if (session.owner === user.id) sessions.delete(id);
      if (sessions.size >= 64) throw new AppError(429, '테스트 연결이 많습니다. 잠시 후 다시 시도해주세요.');
      const session = { id: randomUUID(), code: randomBytes(8).toString('hex').toUpperCase(),
        owner: user.id, expiresAt: Date.now() + lifetime, receiver: null, job: null, completedEvents: new Set() };
      sessions.set(session.id, session);
      return { ...status(session), code: session.code };
    }
    const id = path.slice(appPath.length + 1);
    const session = appSession(id, user);
    if (req.method === 'GET') return status(session);
    if (req.method === 'DELETE') {
      sessions.delete(id);
      return { disconnected: true };
    }
    if (req.method !== 'POST') throw new AppError(405, '지원하지 않는 요청입니다.');
    if (!session.receiver) throw new AppError(409, '테스트 파일의 Figma 플러그인부터 연결해주세요.');
    const event = body.eventId && listEvents(db, user).find(item => item.id === body.eventId && item.status === 'open' && Date.parse(item.deadline) > Date.now());
    if ((body.eventId && !event) || (!event && !body.card)) throw new AppError(422, '모집 중인 행사 또는 카드 초안이 필요합니다.');
    const card = body.card ? designCard(body.card) : {
      title:event.title, date:formatter.format(new Date(event.starts_at)), place:event.location,
      deadline:formatter.format(new Date(event.deadline)), department:event.department_name,
      action:'CampusHub 행사 둘러보기에서 신청',
    };
    const key = body.card ? JSON.stringify(card) : event.id;
    if (session.job?.state === 'queued') {
      if (session.job.key === key) return status(session);
      throw new AppError(409, '이전 카드가 생성 중입니다. 잠시 후 다시 선택해주세요.');
    }
    if (session.completedEvents.has(key)) throw new AppError(409, '같은 초안이 이미 생성됐습니다. Figma에서 편집할 수 있습니다.');
    session.job = {
      ...card, id:randomUUID(), eventId:event?.id ?? null, key, state:'queued',
    };
    return status(session);
  };
}
