import { councilUi } from './council-ui.js';

const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modal-content');
const toast = document.querySelector('#toast');

const state = {
  user: null,
  departments: [],
  events: [],
  applications: [],
  tasks: [],
  members: [],
  activity: [],
  council: [],
  memberRequests: [],
  view: 'home',
  eventFilter: 'all',
  taskFilter: 'all',
};

const labels = {
  role: { student: '학우', member: '부서원', manager: '부서장', admin: '총관리자' },
  event: { draft: '작성 중', open: '모집 중', closed: '모집 마감', completed: '행사 완료', cancelled: '취소됨' },
  application: { pending: '검토 중', approved: '승인', rejected: '미선발', cancelled: '취소', attended: '참여 완료' },
  task: { todo: '할 일', progress: '진행 중', review: '검토 요청', done: '완료' },
  priority: { normal: '보통', high: '중요', urgent: '긴급' },
};

const icons = {
  compass: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.1 4.9-4.9 2.1 2.1-4.9 4.9-2.1Z"/></svg>',
  grid: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>',
  ticket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4V7Z"/><path d="M13 8h3M13 12h3M13 16h3"/></svg>',
  users: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20"/><circle cx="10" cy="8" r="3"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 15.2a3.5 3.5 0 0 1 2 3.3V20"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  spark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/></svg>',
  logout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 5H5v14h5M14 8l4 4-4 4M8 12h10"/></svg>',
};

function esc(value = '') {
  return String(value).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}
function formatDate(value, withTime = true) {
  if (!value) return '-';
  const options = withTime
    ? { month: 'short', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' }
    : { month: 'short', day: 'numeric', weekday: 'short' };
  return new Intl.DateTimeFormat('ko-KR', options).format(new Date(value));
}
function dayGap(date) {
  const target = new Date(`${date}T23:59:59`);
  return Math.ceil((target - Date.now()) / 86400000);
}
function relativeDate(value) {
  const days = Math.ceil((new Date(value) - Date.now()) / 86400000);
  if (days === 0) return '오늘';
  if (days === 1) return '내일';
  if (days > 1) return `${days}일 뒤`;
  if (days === -1) return '어제';
  return `${Math.abs(days)}일 전`;
}
function isStaff() { return state.user && state.user.role !== 'student'; }
function isManager() { return ['manager', 'admin'].includes(state.user?.role); }
function canReviewMembership() { return state.user?.role === 'manager' || Boolean(state.user?.office); }
function canViewMembership() { return canReviewMembership() || state.user?.role === 'student'; }
function membershipReviewStage() { return state.user.office ? 'executive_pending' : 'manager_pending'; }
function canManageDepartment(id) { return state.user?.role === 'admin' || (state.user?.role === 'manager' && state.user.department_id === id); }
function findEvent(id) { return state.events.find(item => item.id === Number(id)); }
function findTask(id) { return state.tasks.find(item => item.id === Number(id)); }

async function api(path, options = {}) {
  const request = { ...options, headers: { ...(options.headers || {}) } };
  if (request.body && typeof request.body !== 'string') {
    request.headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify(request.body);
  }
  const response = await fetch(path, request);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || '요청을 처리하지 못했습니다.'), { status: response.status });
  return data;
}

function showToast(message, type = 'success') {
  toast.className = `show ${type}`;
  toast.innerHTML = `${type === 'success' ? icons.check : icons.close}<span>${esc(message)}</span>`;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.className = ''; }, 3400);
}
function openModal(content, wide = false) {
  modalContent.innerHTML = content;
  modal.className = wide ? 'wide' : '';
  modal.showModal();
  modalContent.querySelector('input, textarea, select, button')?.focus();
}
function closeModal() { if (modal.open) modal.close(); }
function modalHeader(kicker, title, description = '') {
  return `<header class="modal-head"><div><p class="eyebrow">${esc(kicker)}</p><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div><button class="icon-btn" data-close aria-label="닫기">${icons.close}</button></header>`;
}
function emptyState(title, copy, icon = icons.spark) {
  return `<div class="empty-state"><span class="empty-icon">${icon}</span><h3>${esc(title)}</h3><p>${esc(copy)}</p></div>`;
}

async function loadPublic() {
  [state.departments, state.events] = await Promise.all([api('/api/departments'), api('/api/events')]);
}
async function loadPrivate() {
  if (!state.user) return;
  const requests = [api('/api/applications/mine')];
  if (isStaff()) requests.push(api('/api/tasks'), api('/api/members'), api('/api/activity'), api('/api/council'));
  const [[applications, tasks = [], members = [], activity = [], council = []], memberRequests] = await Promise.all([
    Promise.all(requests),
    canViewMembership() ? api('/api/member-requests') : [],
  ]);
  Object.assign(state, { applications, tasks, members, activity, council, memberRequests });
}
async function refresh(message) {
  await Promise.all([loadPublic(), loadPrivate()]);
  render();
  if (message) showToast(message);
}

function brand() {
  return `<a href="#" class="brand" data-view="home" aria-label="CampusHub 홈"><span class="brand-mark"><i></i><i></i><i></i></span><span>Campus<strong>Hub</strong></span></a>`;
}
function landing() {
  const openEvents = state.events.filter(e => e.status === 'open').slice(0, 3);
  return `<main class="landing" id="main">
    <nav class="landing-nav">${brand()}<div class="landing-account"><button class="btn btn-ghost" data-auth="register-member">국원 가입</button><button class="btn btn-ghost" data-auth="login">로그인</button></div></nav>
    <section class="hero">
      <div class="hero-copy">
        <span class="hero-tag">학생자치 운영 플랫폼</span>
        <h1>좋은 학생회는,<br><em>일이 이어지는 방식</em>부터.</h1>
        <p>행사 모집부터 지원자 관리, 부서별 업무까지.<br>흩어진 학생회의 일을 하나의 흐름으로 연결합니다.</p>
        <div class="hero-actions"><button class="btn btn-primary btn-lg" data-auth="login">CampusHub 시작하기</button><button class="btn btn-text" data-scroll="events">지금 모집 중인 행사 보기</button></div>
        <div class="hero-proof"><span class="proof-faces"><i>기</i><i>집</i><i>문</i><i>홍</i></span><p><strong>${state.departments.length}개 부서가 함께</strong><br>더 나은 캠퍼스를 준비하고 있어요</p></div>
      </div>
      <div class="hero-visual" aria-label="CampusHub 업무 화면 미리보기">
        <div class="visual-orbit orbit-one"></div><div class="visual-orbit orbit-two"></div>
        <div class="preview-card preview-main">
          <div class="preview-top"><span class="mini-brand">C</span><div><small>오늘의 워크스페이스</small><strong>기획국</strong></div><span class="live-pill">● LIVE</span></div>
          <div class="preview-progress"><div><span>이번 주 진행률</span><strong>72%</strong></div><div class="progress"><i style="width:72%"></i></div></div>
          <div class="preview-tasks"><span>오늘의 업무</span><div><i class="done">✓</i><p>행사 운영안 검토<small>완료</small></p></div><div><i>2</i><p>면접 질문 정리<small>진행 중</small></p></div><div><i>3</i><p>예산 초안 작성<small>마감 D-3</small></p></div></div>
        </div>
        <div class="preview-card preview-float"><span class="float-icon">${icons.ticket}</span><div><small>신규 지원</small><strong>12명</strong></div><span class="up">+4</span></div>
        <div class="preview-card preview-event"><span class="event-art">JOIN<br>US</span><div><small>모집 중</small><strong>신입국원 모집</strong><span>마감까지 7일</span></div></div>
        <div class="spark-dot dot-a"></div><div class="spark-dot dot-b"></div>
      </div>
    </section>
    <section class="landing-events" id="events"><div class="section-heading"><div><p class="eyebrow">OPEN NOW</p><h2>캠퍼스에서<br>새로운 장면을 만나보세요.</h2></div><p>학생회가 준비한 행사와 모집을 한눈에 확인하고,<br>간편하게 참여할 수 있어요.</p></div>
      <div class="landing-event-grid">${openEvents.length ? openEvents.map((event, index) => landingEventCard(event, index)).join('') : emptyState('곧 새로운 소식을 가져올게요', '현재 모집 중인 행사가 없습니다.')}</div>
    </section>
    <section class="feature-strip"><div><span>01</span><h3>모집이 쉬워지고</h3><p>공고부터 신청, 승인과 출석까지<br>하나의 상태 흐름으로 관리해요.</p></div><div><span>02</span><h3>업무가 선명해지고</h3><p>담당자와 마감일을 정하고<br>부서의 진행 상황을 함께 봐요.</p></div><div><span>03</span><h3>기록이 남습니다</h3><p>누가 무엇을 바꿨는지<br>활동 기록으로 투명하게 확인해요.</p></div></section>
    <footer class="landing-footer">${brand()}<p>우리의 캠퍼스를 더 나은 방향으로.</p><button class="btn btn-ghost light" data-auth="login">로그인</button></footer>
  </main>`;
}
function landingEventCard(event, index) {
  return `<article class="landing-event-card tone-${index % 3}"><div class="event-poster"><span>${esc(event.category)}</span><strong>${esc(event.title.split(' ').slice(0, 3).join('\n'))}</strong><i style="background:${esc(event.color)}"></i></div><div class="landing-event-body"><span class="status status-open">모집 중</span><h3>${esc(event.title)}</h3><p>${icons.calendar}${formatDate(event.starts_at, false)} · ${icons.pin}${esc(event.location)}</p><button class="btn btn-text" data-auth="login">자세히 보기</button></div></article>`;
}

function showLogin(mode = 'login') {
  if (mode === 'register-member') {
    const applicant = state.user;
    openModal(`${modalHeader('COUNCIL MEMBERSHIP', '국원 가입 신청', '지원한 국의 국장과 집행부 3인 중 한 명이 차례로 승인하면 국원 권한이 열려요.')}
      <form id="auth-form" class="form-stack" data-mode="register-member">
        ${applicant ? `<p class="membership-applicant"><strong>${esc(applicant.name)}</strong><span>${esc(applicant.email)}</span></p>` : `
          <label>이름<input name="name" autocomplete="name" minlength="2" maxlength="30" required></label>
          <label>이메일<input type="email" name="email" autocomplete="email" maxlength="150" required></label>
          <label>비밀번호<input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="8자 이상 입력" required></label>`}
        <label>지원할 국<select name="department_id" required><option value="">국을 선택하세요</option>${state.departments.map(department => `<option value="${department.id}">${esc(department.name)}</option>`).join('')}</select></label>
        <button class="btn btn-primary btn-block" type="submit">가입 신청 보내기</button>
        ${applicant ? '' : '<p class="form-switch">이미 계정이 있나요? <button type="button" data-auth="login">로그인</button></p>'}
      </form>`);
    return;
  }
  const register = mode === 'register';
  openModal(`${modalHeader(register ? 'JOIN CAMPUSHUB' : 'WELCOME BACK', register ? '처음 오셨나요?' : '다시 만나 반가워요.', register ? '계정을 만들고 캠퍼스의 새로운 활동을 시작해보세요.' : '학교 활동과 학생회 업무를 한곳에서 이어가세요.')}
    <form id="auth-form" class="form-stack" data-mode="${register ? 'register' : 'login'}">
      ${register ? '<label>이름<input name="name" autocomplete="name" minlength="2" maxlength="30" placeholder="홍길동" required></label>' : ''}
      <label>이메일<input type="email" name="email" autocomplete="email" placeholder="name@example.edu" required></label>
      <label>비밀번호<input type="password" name="password" autocomplete="${register ? 'new-password' : 'current-password'}" minlength="8" placeholder="8자 이상 입력" required></label>
      <button class="btn btn-primary btn-block" type="submit">${register ? '계정 만들기' : '로그인'}</button>
      <p class="form-switch">${register ? '이미 계정이 있나요?' : 'CampusHub가 처음인가요?'} <button type="button" data-auth="${register ? 'login' : 'register'}">${register ? '로그인' : '회원가입'}</button></p>
      <p class="form-switch">학생회에 합류하시나요? <button type="button" data-auth="register-member">국원 가입 신청</button></p>
    </form>`);
}

function shell(content) {
  const staff = isStaff();
  return `<div class="app-shell">
    <aside class="sidebar">
      <div class="sidebar-brand">${brand()}</div>
      <nav class="side-nav" aria-label="주 메뉴">
        <p>MENU</p>
        ${navItem('home', icons.grid, staff ? '워크스페이스' : '홈')}
        ${staff ? navItem('council', icons.spark, state.user.office ? '집행부 운영' : '국별 운영') : ''}
        ${navItem('events', icons.compass, '행사 둘러보기')}
        ${navItem('applications', icons.ticket, '나의 신청')}
        ${staff ? navItem('team', icons.users, '부서 구성원') : ''}
        ${canViewMembership() ? navItem('membership', icons.users, staff ? '국원 가입 심사' : '국원 가입') : ''}
      </nav>
      <div class="sidebar-foot"><div class="user-mini"><span>${esc(state.user.name.slice(0, 1))}</span><div><strong>${esc(state.user.name)}</strong><small>${esc(state.user.department_name || labels.role[state.user.role])}</small></div></div><button class="icon-btn" data-action="logout" aria-label="로그아웃">${icons.logout}</button></div>
    </aside>
    <header class="mobile-head">${brand()}<button class="icon-btn" data-action="toggle-menu" aria-label="메뉴 열기">${icons.menu}</button></header>
    <button type="button" class="mobile-overlay" data-action="toggle-menu" aria-label="메뉴 닫기"></button>
    <main class="main-content" id="main">${content}</main>
  </div>`;
}
function navItem(view, icon, label) {
  const count = view === 'applications' ? state.applications.filter(a => a.status === 'pending').length
    : view === 'membership' && canReviewMembership() ? state.memberRequests.filter(request => request.status === membershipReviewStage()).length : 0;
  return `<button class="nav-item ${state.view === view ? 'active' : ''}" data-view="${view}">${icon}<span>${label}</span>${count ? `<b>${count}</b>` : ''}</button>`;
}

function render() {
  if (!state.user) { app.innerHTML = landing(); return; }
  const views = { home: isStaff() ? staffHome : studentHome, events: eventsView, applications: applicationsView, team: teamView, ...(isStaff() ? { council: operations.view } : {}) };
  if (canViewMembership()) views.membership = membershipView;
  if (!views[state.view]) state.view = 'home';
  app.innerHTML = shell(views[state.view]());
}

function pageHead(kicker, title, description, action = '') {
  return `<header class="page-head"><div><p class="eyebrow">${esc(kicker)}</p><h1>${title}</h1><p>${esc(description)}</p></div>${action}</header>`;
}
const membershipStates = {
  manager_pending: ['국장 승인 대기', 'pending'],
  executive_pending: ['집행부 승인 대기', 'pending'],
  approved: ['최종 승인', 'approved'],
  rejected: ['반려', 'rejected'],
};

function membershipView() {
  const reviewer = canReviewMembership();
  const stage = reviewer ? membershipReviewStage() : null;
  const requests = state.memberRequests;
  const waiting = requests.filter(request => request.status === stage);
  const history = requests.filter(request => request.status !== stage);
  const hasActive = requests.some(request => ['manager_pending', 'executive_pending'].includes(request.status));
  const scope = state.user.office ? '국장이 승인한 신청을 확인하고 최종 결정합니다.'
    : reviewer ? `${state.user.department_name} 지원자를 검토하고 집행부에 보냅니다.`
    : '가입을 신청하고 현재 승인 단계를 확인하세요.';
  const apply = !reviewer && !hasActive ? '<button class="btn btn-primary" data-auth="register-member">국원 가입 신청</button>' : '';
  return `${pageHead('COUNCIL MEMBERSHIP', reviewer ? '국원 가입 심사' : '국원 가입', scope,
    `<div class="head-actions"><button class="btn btn-secondary" data-action="refresh-membership">새로고침</button>${apply}</div>`)}
    <ol class="membership-flow" aria-label="국원 가입 절차">
      <li><span>1</span><div><strong>가입 신청</strong><small>지원할 국 선택</small></div></li>
      <li><span>2</span><div><strong>국장 승인</strong><small>지원 국의 국장이 심사</small></div></li>
      <li><span>3</span><div><strong>집행부 최종 승인</strong><small>집행부 3인 중 1명이 승인</small></div></li>
    </ol>
    ${reviewer ? membershipSection(`승인 대기 ${waiting.length}건`, waiting, true, '승인을 기다리는 신청이 없어요.') : ''}
    ${membershipSection(reviewer ? '처리 내역' : '나의 가입 신청', history, false, '아직 표시할 신청이 없어요.')}`;
}

function membershipSection(title, requests, actionable, empty) {
  return `<section class="section-block"><div class="section-title"><h2>${esc(title)}</h2></div>
    ${requests.length ? `<div class="membership-list">${requests.map(request => {
      const [label, tone] = membershipStates[request.status];
      const reviews = [request.manager_name && `국장 ${request.manager_name}`, request.executive_name && `집행부 ${request.executive_name}`].filter(Boolean);
      const approveLabel = state.user.office ? '최종 승인' : '국장 승인';
      return `<article class="membership-row"><div><span class="status status-${tone}">${label}</span>
        <h3>${esc(request.name)} <small>${esc(request.department)}</small></h3><p>${esc(request.email)} · ${formatDate(request.created_at, false)}</p>
        ${reviews.length ? `<p>심사 담당 · ${esc(reviews.join(' / '))}</p>` : ''}</div>
        ${actionable ? `<div class="head-actions">
          <button class="btn btn-secondary" data-action="member-decision" data-status="reject" data-id="${request.id}" data-version="${request.version}">반려</button>
          <button class="btn btn-primary" data-action="member-decision" data-status="approve" data-id="${request.id}" data-version="${request.version}">${approveLabel}</button>
        </div>` : ''}</article>`;
    }).join('')}</div>` : emptyState(empty, '', icons.users)}</section>`;
}
function studentHome() {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? '좋은 아침이에요' : hour < 18 ? '오늘도 반가워요' : '편안한 저녁이에요';
  const open = state.events.filter(e => e.status === 'open');
  const upcoming = open.slice(0, 3);
  const active = state.applications.filter(a => ['pending', 'approved'].includes(a.status));
  return `${pageHead('MY CAMPUS', `${esc(state.user.name)}님, ${greeting}.`, '새로운 경험을 발견하고, 신청한 활동의 흐름을 확인하세요.', `<button class="btn btn-primary" data-view="events">${icons.compass} 행사 둘러보기</button>`)}
    <section class="student-hero"><div><span class="hero-chip">${icons.spark} 오늘의 CampusHub</span><h2>이번 주, 캠퍼스에<br><em>${open.length}개의 새로운 기회</em>가 열려 있어요.</h2><p>관심 있던 활동이 있다면 마감 전에 살펴보세요.</p><button class="btn btn-light" data-view="events">모집 중인 행사 보기</button></div><div class="student-hero-art"><i></i><i></i><span>MAKE<br>YOUR<br>MOMENT</span></div></section>
    <section class="section-block"><div class="section-title"><div><p class="eyebrow">FOR YOU</p><h2>지금 참여할 수 있어요</h2></div><button class="btn btn-text" data-view="events">전체 보기</button></div><div class="event-grid">${upcoming.length ? upcoming.map(eventCard).join('') : emptyState('열린 모집이 없어요', '새로운 행사가 등록되면 이곳에서 바로 만날 수 있어요.')}</div></section>
    <section class="section-block"><div class="section-title"><div><p class="eyebrow">MY JOURNEY</p><h2>나의 활동</h2></div><button class="btn btn-text" data-view="applications">신청 내역 전체 보기</button></div>${active.length ? `<div class="journey-list">${active.slice(0, 3).map(applicationRow).join('')}</div>` : emptyState('첫 활동을 기다리고 있어요', '관심 있는 행사에 신청하면 진행 상태를 여기서 확인할 수 있어요.', icons.ticket)}</section>`;
}

function staffHome() {
  const activeTasks = state.tasks.filter(t => t.status !== 'done');
  const done = state.tasks.filter(t => t.status === 'done').length;
  const progress = state.tasks.length ? Math.round(done / state.tasks.length * 100) : 0;
  const pendingEvents = state.events.filter(e => e.can_manage && e.status === 'open').reduce((sum, e) => sum + e.application_count, 0);
  const action = isManager() ? `<div class="head-actions"><button class="btn btn-secondary" data-action="new-event">${icons.plus} 행사 만들기</button><button class="btn btn-primary" data-action="new-task">${icons.plus} 업무 추가</button></div>` : '';
  return `${pageHead('COUNCIL WORKSPACE', `${esc(state.user.department_name || '전체 학생회')}의 오늘`, '부서의 목표와 진행 상황을 한눈에 확인하고, 다음 일을 이어가세요.', action)}
    <section class="metrics-grid"><article class="metric primary"><span>${icons.check}</span><div><small>전체 진행률</small><strong>${progress}<em>%</em></strong><p>완료 ${done} · 진행 ${activeTasks.length}</p></div><div class="metric-ring" style="--value:${progress}"></div></article><article class="metric"><span>${icons.ticket}</span><div><small>행사 지원 현황</small><strong>${pendingEvents}<em>명</em></strong><p>모집 중 행사 기준</p></div></article><article class="metric"><span>${icons.clock}</span><div><small>검토 대기 업무</small><strong>${state.tasks.filter(t => t.status === 'review').length}<em>건</em></strong><p>확인이 필요해요</p></div></article></section>
    <section class="workspace-grid"><div class="workspace-main"><div class="section-title compact"><div><p class="eyebrow">TASK FLOW</p><h2>부서 업무 보드</h2></div><div class="filter-pills"><button class="${state.taskFilter === 'all' ? 'active' : ''}" data-task-filter="all">전체</button><button class="${state.taskFilter === 'mine' ? 'active' : ''}" data-task-filter="mine">내 업무</button></div></div>${taskBoard()}</div><aside class="activity-panel"><div class="section-title compact"><div><p class="eyebrow">LIVE LOG</p><h2>최근 활동</h2></div></div><div class="activity-list">${state.activity.length ? state.activity.slice(0, 8).map(activityItem).join('') : emptyState('아직 기록이 없어요', '업무를 시작하면 활동 내역이 쌓입니다.')}</div></aside></section>
    <section class="section-block"><div class="section-title"><div><p class="eyebrow">UPCOMING</p><h2>운영 중인 행사</h2></div><button class="btn btn-text" data-view="events">전체 행사 관리</button></div><div class="event-grid">${state.events.filter(e => e.can_manage && !['completed','cancelled'].includes(e.status)).slice(0,3).map(eventCard).join('') || emptyState('운영 중인 행사가 없어요', '새 행사를 만들고 모집을 시작해보세요.')}</div></section>`;
}

function taskBoard() {
  const tasks = state.taskFilter === 'mine' ? state.tasks.filter(t => t.assignee_id === state.user.id) : state.tasks;
  return `<div class="kanban">${['todo', 'progress', 'review', 'done'].map(status => `<section class="kanban-col"><header><span class="task-dot ${status}"></span><h3>${labels.task[status]}</h3><b>${tasks.filter(t => t.status === status).length}</b></header><div class="kanban-stack">${tasks.filter(t => t.status === status).map(taskCard).join('') || '<p class="kanban-empty">아직 업무가 없어요</p>'}</div></section>`).join('')}</div>`;
}
function taskCard(task) {
  const gap = dayGap(task.due_date);
  const next = { todo: 'progress', progress: 'review', review: 'done' }[task.status];
  const allowed = next && (task.assignee_id === state.user.id || isManager());
  const reviewActions = task.status === 'review' && isManager()
    ? `<div class="task-next-group"><button class="task-next return" data-action="advance-task" data-id="${task.id}" data-status="progress">수정 요청</button><button class="task-next" data-action="advance-task" data-id="${task.id}" data-status="done">완료 승인 ${icons.check}</button></div>`
    : allowed ? `<button class="task-next" data-action="advance-task" data-id="${task.id}" data-status="${next}">${next === 'progress' ? '업무 시작' : '검토 요청'} ${icons.check}</button>` : '';
  return `<article class="task-card priority-${task.priority}" data-task-id="${task.id}"><div class="task-card-top"><span class="priority">${labels.priority[task.priority]}</span>${isManager() ? `<button class="more-btn" data-action="edit-task" data-id="${task.id}" aria-label="업무 수정">•••</button>` : ''}</div><h4>${esc(task.title)}</h4><p>${esc(task.description)}</p><div class="task-meta"><span class="avatar tiny">${esc((task.assignee_name || '?').slice(0,1))}</span><span>${esc(task.assignee_name || '미배정')}</span><time class="${gap < 0 && task.status !== 'done' ? 'overdue' : ''}">${task.status === 'done' ? '완료됨' : gap < 0 ? `${Math.abs(gap)}일 지남` : gap === 0 ? '오늘 마감' : `D-${gap}`}</time></div>${reviewActions}</article>`;
}
function activityItem(item) {
  return `<div class="activity-item"><span class="avatar">${esc(item.actor_name.slice(0,1))}</span><div><p><strong>${esc(item.actor_name)}</strong> · ${esc(item.detail)}</p><time>${relativeDate(item.created_at)} · ${formatDate(item.created_at)}</time></div></div>`;
}

function eventsView() {
  const filters = ['all', 'open', '모집', '행사', '교육', '봉사'];
  const visible = state.events.filter(e => state.eventFilter === 'all' || (state.eventFilter === 'open' ? e.status === 'open' : e.category === state.eventFilter));
  return `${pageHead('DISCOVER', '캠퍼스의 새로운 기회', '모집과 행사, 교육과 봉사까지. 지금 나에게 맞는 경험을 찾아보세요.', isManager() ? `<button class="btn btn-primary" data-action="new-event">${icons.plus} 행사 만들기</button>` : '')}
    <div class="toolbar"><div class="filter-tabs">${filters.map(f => `<button class="${state.eventFilter === f ? 'active' : ''}" data-event-filter="${f}">${f === 'all' ? '전체' : f === 'open' ? '모집 중' : f}</button>`).join('')}</div><span class="result-count">${visible.length}개의 결과</span></div>
    <div class="event-grid large">${visible.length ? visible.map(eventCard).join('') : emptyState('조건에 맞는 행사가 없어요', '다른 분류를 선택해보세요.')}</div>`;
}
function eventCard(event) {
  const mine = state.applications.find(a => a.event_id === event.id);
  const percent = Math.min(100, Math.round(event.approved_count / event.capacity * 100));
  return `<article class="event-card"><div class="event-card-visual category-${event.category}"><span class="event-category">${esc(event.category)}</span><span class="poster-word">${event.category === '모집' ? 'JOIN' : event.category === '교육' ? 'LEARN' : event.category === '봉사' ? 'TOGETHER' : 'PLAY'}</span><div class="poster-shape"></div><span class="dept-label">${esc(event.department_name)}</span></div><div class="event-card-body"><div class="event-status-row"><span class="status status-${event.status}">${labels.event[event.status]}</span>${mine ? `<span class="mine-badge">${labels.application[mine.status]}</span>` : ''}</div><h3>${esc(event.title)}</h3><p class="event-description">${esc(event.description)}</p><div class="event-details"><span>${icons.calendar}${formatDate(event.starts_at, false)}</span><span>${icons.pin}${esc(event.location)}</span></div><div class="capacity"><div><span>참여 현황</span><b>${event.approved_count} / ${event.capacity}명</b></div><div class="progress"><i style="width:${percent}%"></i></div></div><div class="card-actions"><button class="btn btn-secondary" data-action="event-detail" data-id="${event.id}">자세히</button>${event.can_manage ? `<button class="btn btn-primary" data-action="manage-event" data-id="${event.id}">관리 <b>${event.application_count}</b></button>` : event.status === 'open' && !mine ? `<button class="btn btn-primary" data-action="apply-event" data-id="${event.id}">신청하기</button>` : ''}</div></div></article>`;
}

function applicationsView() {
  return `${pageHead('MY APPLICATIONS', '나의 신청과 활동', '신청부터 승인, 참여 완료까지 모든 진행 상태를 확인할 수 있어요.', `<button class="btn btn-secondary" data-view="events">${icons.compass} 행사 찾기</button>`)}
    <section class="application-summary"><div><span>${state.applications.length}</span><p>전체 신청</p></div><div><span>${state.applications.filter(a => a.status === 'pending').length}</span><p>검토 중</p></div><div><span>${state.applications.filter(a => ['approved','attended'].includes(a.status)).length}</span><p>승인된 활동</p></div></section>
    <section class="application-list"><div class="section-title"><div><p class="eyebrow">HISTORY</p><h2>신청 내역</h2></div></div>${state.applications.length ? state.applications.map(applicationRow).join('') : emptyState('아직 신청한 활동이 없어요', '행사 둘러보기에서 나에게 맞는 활동을 찾아보세요.', icons.ticket)}</section>`;
}
function applicationRow(item) {
  const steps = ['pending', 'approved', 'attended'];
  const current = steps.indexOf(item.status);
  const closed = ['rejected', 'cancelled'].includes(item.status);
  return `<article class="application-row"><div class="application-date"><strong>${new Date(item.starts_at).getDate()}</strong><span>${new Intl.DateTimeFormat('ko-KR',{month:'short'}).format(new Date(item.starts_at))}</span></div><div class="application-info"><span>${esc(item.department_name)}</span><h3>${esc(item.event_title)}</h3><p>${formatDate(item.starts_at)} · ${esc(item.note)}</p></div><div class="application-flow ${closed ? 'closed' : ''}">${steps.map((s, i) => `<div class="${i <= current && !closed ? 'active' : ''}"><i>${i < current && !closed ? '✓' : i + 1}</i><span>${labels.application[s]}</span></div>`).join('')}${closed ? `<b>${labels.application[item.status]}</b>` : ''}</div>${['pending','approved'].includes(item.status) && new Date(item.starts_at) > new Date() ? `<button class="btn btn-danger-soft" data-action="cancel-application" data-id="${item.id}" data-version="${item.version}">신청 취소</button>` : ''}</article>`;
}

function teamView() {
  if (!isStaff()) return '';
  return `${pageHead('OUR TEAM', `${esc(state.user.department_name || '학생회')} 구성원`, '함께 일하는 사람과 역할을 확인하고, 관리자 권한으로 접근 범위를 관리하세요.')}
    <section class="team-layout"><div class="team-main"><div class="team-grid">${state.members.map(memberCard).join('')}</div></div><aside class="team-guide"><span>${icons.users}</span><p class="eyebrow">ROLE GUIDE</p><h2>역할마다 필요한 만큼만</h2><dl><div><dt>부서원</dt><dd>배정된 업무를 진행하고 검토를 요청합니다.</dd></div><div><dt>부서장</dt><dd>행사와 업무를 만들고 부서 상태를 관리합니다.</dd></div><div><dt>총관리자</dt><dd>전체 부서와 사용자 권한을 관리합니다.</dd></div></dl></aside></section>`;
}
function memberCard(member) {
  return `<article class="member-card"><span class="avatar large">${esc(member.name.slice(0,1))}</span><div><span class="role-badge role-${member.role}">${labels.role[member.role]}</span><h3>${esc(member.name)}</h3><p>${esc(member.email)}</p><small>${esc(member.department_name || state.user.department_name || '소속 없음')}</small></div>${state.user.role === 'admin' && member.id !== state.user.id ? `<button class="more-btn" data-action="edit-role" data-id="${member.id}" aria-label="권한 변경">•••</button>` : ''}</article>`;
}

function eventDetail(event) {
  const mine = state.applications.find(a => a.event_id === event.id);
  openModal(`${modalHeader(event.department_name, event.title)}<div class="detail-hero category-${event.category}"><span>${esc(event.category)}</span><strong>${event.category === '모집' ? 'JOIN US' : event.category === '교육' ? 'LEARN & GROW' : event.category === '봉사' ? 'BETTER TOGETHER' : 'NEW MOMENT'}</strong></div><div class="detail-content"><p class="detail-copy">${esc(event.description)}</p><dl class="detail-list"><div><dt>${icons.calendar} 일시</dt><dd>${formatDate(event.starts_at)}</dd></div><div><dt>${icons.pin} 장소</dt><dd>${esc(event.location)}</dd></div><div><dt>${icons.clock} 신청 마감</dt><dd>${formatDate(event.deadline)}</dd></div><div><dt>${icons.users} 모집 인원</dt><dd>${event.capacity}명</dd></div></dl><div class="detail-callout"><span class="status status-${event.status}">${labels.event[event.status]}</span><p>${event.status === 'open' ? `현재 ${event.approved_count}명이 함께할 예정이에요.` : '현재 신청을 받고 있지 않습니다.'}</p></div><div class="modal-actions"><button class="btn btn-secondary" data-close>닫기</button>${event.status === 'open' && !mine && state.user ? `<button class="btn btn-primary" data-action="apply-event" data-id="${event.id}">이 활동 신청하기</button>` : ''}</div></div>`, true);
}
function applyEvent(event) {
  openModal(`${modalHeader('APPLICATION', event.title, '지원 동기나 기대하는 점을 편하게 들려주세요.')}<form id="apply-form" class="form-stack" data-id="${event.id}"><label>신청 내용<textarea name="note" minlength="2" maxlength="1000" rows="6" placeholder="이 활동에 참여하고 싶은 이유를 적어주세요." required></textarea><small><span data-count>0</span> / 1000</small></label><div class="form-info">신청 후에는 내용 수정이나 재신청이 어렵습니다. 제출 전 한 번 더 확인해주세요.</div><div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" type="submit">신청서 제출</button></div></form>`);
}

function eventForm(event = null) {
  const deptId = event?.department_id || state.user.department_id || state.departments[0]?.id;
  const local = value => value ? new Date(new Date(value).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0,16) : '';
  openModal(`${modalHeader('EVENT BUILDER', event ? '행사 정보 수정' : '새 행사를 준비해볼까요?', event ? '공개된 정보가 정확한지 확인해주세요.' : '먼저 초안으로 저장한 뒤 준비가 되면 모집을 시작할 수 있어요.')}<form id="event-form" class="form-grid" data-id="${event?.id || ''}" data-version="${event?.version || ''}"><label class="span-2">행사명<input name="title" minlength="2" maxlength="100" value="${esc(event?.title || '')}" placeholder="학우에게 보일 행사 이름" required></label><label>분류<select name="category">${['행사','모집','교육','봉사'].map(x => `<option ${event?.category === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label><label>담당 부서<select name="department_id" ${event ? 'disabled' : ''}>${state.departments.filter(d => state.user.role === 'admin' || d.id === state.user.department_id).map(d => `<option value="${d.id}" ${d.id === deptId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label><label class="span-2">소개<textarea name="description" minlength="2" maxlength="3000" rows="5" placeholder="어떤 활동인지 구체적으로 소개해주세요." required>${esc(event?.description || '')}</textarea></label><label>장소<input name="location" maxlength="100" value="${esc(event?.location || '')}" placeholder="학생회관 소극장" required></label><label>정원<input type="number" name="capacity" min="1" max="10000" value="${event?.capacity || 20}" required></label><label>신청 마감<input type="datetime-local" name="deadline" value="${local(event?.deadline)}" required></label><label>행사 시작<input type="datetime-local" name="starts_at" value="${local(event?.starts_at)}" required></label><div class="modal-actions span-2"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" type="submit">${event ? '변경 저장' : '초안 저장'}</button></div></form>`, true);
}

async function manageEvent(event) {
  let applications = [];
  try { applications = await api(`/api/events/${event.id}/applications`); } catch (error) { showToast(error.message, 'error'); return; }
  const transitions = { draft: [['open','모집 시작'],['cancelled','행사 취소']], open: [['closed','모집 마감'],['cancelled','행사 취소']], closed: [['completed','행사 완료'],['cancelled','행사 취소']] }[event.status] || [];
  openModal(`${modalHeader('EVENT CONTROL', event.title, `${event.department_name} · ${labels.event[event.status]}`)}<div class="manage-toolbar"><div><span>전체 지원</span><strong>${applications.length}<em>명</em></strong></div><div><span>승인</span><strong>${applications.filter(a => ['approved','attended'].includes(a.status)).length}<em>명</em></strong></div><div><span>검토 대기</span><strong>${applications.filter(a => a.status === 'pending').length}<em>명</em></strong></div><div class="manage-actions">${['draft','open','closed'].includes(event.status) && new Date(event.starts_at) > new Date() ? `<button class="btn btn-secondary" data-action="edit-event" data-id="${event.id}">정보 수정</button>` : ''}${transitions.map(([status,label]) => `<button class="btn ${status === 'cancelled' ? 'btn-danger-soft' : 'btn-primary'}" data-action="event-status" data-id="${event.id}" data-version="${event.version}" data-status="${status}">${label}</button>`).join('')}</div></div><div class="applicant-list">${applications.length ? applications.map(applicantRow).join('') : emptyState('아직 지원자가 없어요', '모집 링크를 공유하고 첫 지원자를 기다려보세요.', icons.users)}</div>`, true);
}
function applicantRow(item) {
  const future = new Date(item.starts_at) > new Date();
  return `<article class="applicant-row"><span class="avatar">${esc(item.user_name.slice(0,1))}</span><div class="applicant-person"><h3>${esc(item.user_name)}</h3><p>${esc(item.email)}</p></div><p class="applicant-note">${esc(item.note)}</p><span class="status status-${item.status}">${labels.application[item.status]}</span><div class="applicant-actions">${item.status === 'pending' && future ? `<button class="btn btn-small btn-secondary" data-action="application-status" data-id="${item.id}" data-version="${item.version}" data-status="rejected">미선발</button><button class="btn btn-small btn-primary" data-action="application-status" data-id="${item.id}" data-version="${item.version}" data-status="approved">승인</button>` : ''}${item.status === 'approved' && !future ? `<button class="btn btn-small btn-primary" data-action="application-status" data-id="${item.id}" data-version="${item.version}" data-status="attended">출석 확인</button>` : ''}</div></article>`;
}

function taskForm(task = null) {
  const deptId = task?.department_id || state.user.department_id || state.departments[0]?.id;
  const memberOptions = state.members.filter(m => m.department_id === Number(deptId) && ['member','manager'].includes(m.role));
  openModal(`${modalHeader('TASK BUILDER', task ? '업무 정보 수정' : '새 업무를 연결하세요', '담당자와 마감일을 분명하게 정하면 일이 더 자연스럽게 이어져요.')}<form id="task-form" class="form-grid" data-id="${task?.id || ''}" data-version="${task?.version || ''}"><label class="span-2">업무명<input name="title" minlength="2" maxlength="100" value="${esc(task?.title || '')}" placeholder="해야 할 일을 한 문장으로" required></label><label>담당 부서<select name="department_id" ${task ? 'disabled' : ''}>${state.departments.filter(d => state.user.role === 'admin' || d.id === state.user.department_id).map(d => `<option value="${d.id}" ${d.id === deptId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label><label>담당자<select name="assignee_id"><option value="">담당자 미정</option>${memberOptions.map(m => `<option value="${m.id}" ${m.id === task?.assignee_id ? 'selected' : ''}>${esc(m.name)} · ${labels.role[m.role]}</option>`).join('')}</select></label><label>중요도<select name="priority">${['normal','high','urgent'].map(x => `<option value="${x}" ${task?.priority === x ? 'selected' : ''}>${labels.priority[x]}</option>`).join('')}</select></label><label>마감일<input type="date" name="due_date" value="${task?.due_date || ''}" required></label><label class="span-2">상세 내용<textarea name="description" maxlength="3000" rows="5" placeholder="완료 기준과 필요한 내용을 적어주세요.">${esc(task?.description || '')}</textarea></label><div class="modal-actions span-2">${task?.status === 'todo' ? `<button type="button" class="btn btn-danger-soft push-left" data-action="delete-task" data-id="${task.id}" data-version="${task.version}">업무 삭제</button>` : ''}<button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" type="submit">${task ? '변경 저장' : '업무 등록'}</button></div></form>`, true);
}

function roleForm(member) {
  openModal(`${modalHeader('ACCESS CONTROL', `${member.name}님의 역할`, '역할 변경 시 기존 로그인 세션은 안전하게 종료됩니다.')}<form id="role-form" class="form-stack" data-id="${member.id}"><label>역할<select name="role" id="role-select">${['student','member','manager','admin'].map(x => `<option value="${x}" ${member.role === x ? 'selected' : ''}>${labels.role[x]}</option>`).join('')}</select></label><label id="department-field">소속 부서<select name="department_id">${state.departments.map(d => `<option value="${d.id}" ${member.department_id === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label><div class="modal-actions"><button type="button" class="btn btn-secondary" data-close>취소</button><button class="btn btn-primary" type="submit">권한 변경</button></div></form>`);
  toggleDepartmentField();
}
function toggleDepartmentField() {
  const role = document.querySelector('#role-select')?.value;
  const field = document.querySelector('#department-field');
  if (field) field.hidden = !['member','manager'].includes(role);
}

function formObject(form) {
  return Object.fromEntries(new FormData(form).entries());
}
async function handleForm(form) {
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  const original = button.textContent;
  button.textContent = '처리 중...';
  try {
    const body = formObject(form);
    if (form.id === 'auth-form') {
      if (form.dataset.mode === 'register-member') {
        body.department_id = Number(body.department_id);
        const { request } = await api('/api/auth/register-member', { method: 'POST', body });
        closeModal();
        if (state.user) {
          state.view = 'membership';
          await refresh('국원 가입 신청을 접수했어요.');
        } else {
          openModal(`${modalHeader('APPLICATION RECEIVED', '국원 가입을 접수했어요', `${request.department} 국장 승인 단계입니다. 집행부 최종 승인 후 가입할 때 입력한 이메일과 비밀번호로 로그인할 수 있어요.`)}
            <div class="form-stack"><button type="button" class="btn btn-primary btn-block" data-auth="login">로그인 화면으로</button></div>`);
        }
        return;
      }
      const data = await api(`/api/auth/${form.dataset.mode}`, { method: 'POST', body });
      state.user = data.user; operations.reset(); state.view = data.user.office || data.user.department_name ? 'council' : 'home'; closeModal(); await refresh(form.dataset.mode === 'register' ? 'CampusHub에 오신 걸 환영해요!' : `${state.user.name}님, 다시 만나 반가워요.`);
    } else if (form.id === 'apply-form') {
      await api(`/api/events/${form.dataset.id}/applications`, { method: 'POST', body }); closeModal(); await refresh('신청이 완료되었습니다. 진행 상태를 알려드릴게요.');
    } else if (form.id === 'event-form') {
      body.department_id = Number(body.department_id || findEvent(form.dataset.id)?.department_id);
      body.capacity = Number(body.capacity); body.deadline = new Date(body.deadline).toISOString(); body.starts_at = new Date(body.starts_at).toISOString();
      if (form.dataset.id) { body.version = Number(form.dataset.version); await api(`/api/events/${form.dataset.id}`, { method: 'PUT', body }); }
      else await api('/api/events', { method: 'POST', body });
      closeModal(); await refresh(form.dataset.id ? '행사 정보를 수정했습니다.' : '행사 초안을 저장했습니다.');
    } else if (form.id === 'task-form') {
      body.department_id = Number(body.department_id || findTask(form.dataset.id)?.department_id); body.assignee_id = body.assignee_id ? Number(body.assignee_id) : null;
      if (form.dataset.id) { body.version = Number(form.dataset.version); await api(`/api/tasks/${form.dataset.id}`, { method: 'PUT', body }); }
      else await api('/api/tasks', { method: 'POST', body });
      closeModal(); await refresh(form.dataset.id ? '업무 정보를 수정했습니다.' : '새 업무를 등록했습니다.');
    } else if (form.id === 'role-form') {
      body.department_id = ['member','manager'].includes(body.role) ? Number(body.department_id) : null;
      await api(`/api/users/${form.dataset.id}/role`, { method: 'PUT', body }); closeModal(); await refresh('사용자 권한을 변경했습니다.');
    }
  } catch (error) { showToast(error.message, 'error'); }
  finally { button.disabled = false; button.textContent = original; }
}

document.addEventListener('click', async event => {
  const target = event.target.closest('button, a');
  if (!target) return;
  if (target.matches('[data-close]')) { closeModal(); return; }
  if (target.dataset.auth) { closeModal(); showLogin(target.dataset.auth); return; }
  if (target.dataset.scroll) { document.querySelector(`#${target.dataset.scroll}`)?.scrollIntoView({ behavior: 'smooth' }); return; }
  if (target.dataset.view) {
    event.preventDefault();
    state.view = target.dataset.view;
    document.body.classList.remove('menu-open');
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (state.view === 'membership') {
      try { await refresh(); }
      catch (error) { showToast(error.message, 'error'); }
    }
    return;
  }
  if (target.dataset.eventFilter) { state.eventFilter = target.dataset.eventFilter; render(); return; }
  if (target.dataset.taskFilter) { state.taskFilter = target.dataset.taskFilter; render(); return; }
  const { action, id, status, version } = target.dataset;
  if (!action) return;
  try {
    if (action === 'toggle-menu') document.body.classList.toggle('menu-open');
    if (action === 'logout') { await api('/api/auth/logout', { method: 'POST', body: {} }); document.body.classList.remove('menu-open'); state.user = null; state.view = 'home'; state.applications = []; state.tasks = []; state.council = []; state.memberRequests = []; operations.reset(); render(); showToast('안전하게 로그아웃했습니다.'); }
    if (action === 'refresh-membership') await refresh();
    if (action === 'member-decision') {
      if (status === 'reject' && !confirm('이 가입 신청을 반려할까요? 신청자는 다시 신청할 수 있습니다.')) return;
      const buttons = target.closest('.membership-row').querySelectorAll('button');
      buttons.forEach(button => { button.disabled = true; });
      try {
        const result = await api(`/api/member-requests/${id}`, { method: 'PATCH', body: { decision: status, version: Number(version) } });
        const messages = { approved:'최종 승인했습니다. 국원 계정이 활성화됐어요.', executive_pending:'국장 승인을 완료하고 집행부로 보냈어요.', rejected:'가입 신청을 반려했습니다.' };
        await refresh(messages[result.status]);
      } catch (error) {
        if (error.status === 409) await refresh();
        throw error;
      } finally {
        buttons.forEach(button => { button.disabled = false; });
      }
    }
    if (action === 'event-detail') eventDetail(findEvent(id));
    if (action === 'apply-event') applyEvent(findEvent(id));
    if (action === 'new-event') eventForm();
    if (action === 'edit-event') eventForm(findEvent(id));
    if (action === 'manage-event') await manageEvent(findEvent(id));
    if (action === 'new-task') taskForm();
    if (action === 'edit-task') taskForm(findTask(id));
    if (action === 'edit-role') roleForm(state.members.find(m => m.id === Number(id)));
    if (action === 'advance-task') { await api(`/api/tasks/${id}/status`, { method: 'PATCH', body: { status, version: findTask(id).version } }); await refresh(status === 'done' ? '업무를 완료 처리했습니다.' : status === 'review' ? '검토를 요청했습니다.' : '업무를 시작했습니다.'); }
    if (action === 'delete-task') { if (confirm('이 업무를 삭제할까요? 삭제 후에는 복구할 수 없습니다.')) { await api(`/api/tasks/${id}`, { method: 'DELETE', body: { version: Number(version) } }); closeModal(); await refresh('업무를 삭제했습니다.'); } }
    if (action === 'event-status') { if (status !== 'cancelled' || confirm('행사를 취소할까요? 대기 및 승인된 신청도 함께 취소됩니다.')) { await api(`/api/events/${id}/status`, { method: 'PATCH', body: { status, version: Number(version) } }); closeModal(); await refresh(status === 'open' ? '모집을 시작했습니다!' : '행사 상태를 변경했습니다.'); } }
    if (action === 'application-status') { await api(`/api/applications/${id}`, { method: 'PATCH', body: { status, version: Number(version) } }); closeModal(); await refresh(status === 'approved' ? '지원자를 승인했습니다.' : status === 'attended' ? '출석을 확인했습니다.' : '지원 결과를 반영했습니다.'); }
    if (action === 'cancel-application') { if (confirm('신청을 취소할까요? 같은 행사에는 다시 신청할 수 없습니다.')) { await api(`/api/applications/${id}`, { method: 'PATCH', body: { status: 'cancelled', version: Number(version) } }); await refresh('신청을 취소했습니다.'); } }
  } catch (error) { showToast(error.message, 'error'); }
});

const operations = councilUi({ state, api, esc, render, openModal, closeModal, modalHeader, showToast });
document.addEventListener('submit', event => {
  event.preventDefault();
  if (event.target.id === 'ops-form') operations.submit(event.target);
  else handleForm(event.target);
});
document.addEventListener('input', event => { if (event.target.matches('textarea[maxlength]')) { const counter = event.target.parentElement.querySelector('[data-count]'); if (counter) counter.textContent = event.target.value.length; } });
document.addEventListener('change', event => { if (event.target.id === 'role-select') toggleDepartmentField(); });
modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });

async function init() {
  try {
    const [{ user }] = await Promise.all([api('/api/auth/me'), loadPublic()]);
    state.user = user;
    if (user?.office || user?.department_name) state.view = 'council';
    if (user) await loadPrivate();
    render();
  } catch (error) {
    app.innerHTML = `<main class="fatal"><span>!</span><h1>CampusHub를 불러오지 못했어요.</h1><p>${esc(error.message)}</p><button class="btn btn-primary" onclick="location.reload()">다시 시도</button></main>`;
  }
}

init();
