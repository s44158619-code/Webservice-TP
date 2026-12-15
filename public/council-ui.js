import { tools, offices, documentKinds, statusNames, budgetTotals, eventIdeas, postDraft, measurementFields, operatingFacts, letterSections } from './council-tools.js';
import { cardLayout, cardLayouts, colorHex, paletteFromPixels } from './figma-card.js';

const money = amount => new Intl.NumberFormat('ko-KR').format(amount) + '원';
const editableStatuses = ['draft', 'new', 'assigned'];
const transitions = {
  draft: [['review','검토 요청']],
  review: [['draft','수정 요청'],['done','승인']],
  new: [['assigned','처리 시작']],
  assigned: [['resolved','처리 완료']],
};
const departmentOrder = ['기획국','대외협력국','문화예술국','사무국','소통운영국','정책국','학생복지국','홍보국'];
const marks = { plan:'PL', letter:'CO', idea:'AR', budget:'OP', report:'OP', complaint:'CX', policy:'PO', welfare:'WE', post:'PR' };
const officeStatuses = ['draft','review','done'];
const intakeStatuses = ['new','assigned','resolved'];
const stepNotes = {
  draft:'세부 내용을 채우고 검토를 요청하세요.',
  review:'집행부 검토를 기다리는 기록이에요.',
  done:'승인된 기록을 확인할 수 있어요.',
  new:'담당 부서를 정해 처리를 시작하세요.',
  assigned:'조치 내용과 다음 확인 계획을 기록하세요.',
  resolved:'공유용 요약을 작성한 건은 CSV에 포함돼요.',
};
const dateFormat = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'});
const shareable = row => row.status === 'resolved' && Boolean(row.data.safeTitle && row.data.summary);
const notionStates = {
  queued:'Notion 전송 대기', sending:'Notion 전송 중', sent:'Notion 공유 완료',
  failed:'Notion 전송 실패', uncertain:'Notion 등록 여부 확인 필요',
};
const fieldHints = {
  plan:{ program:'진행 순서, 회차별 책임자, 필요한 물품',risk:'현장에서 일어날 수 있는 문제와 대체 운영 방식' },
  letter:{ recipient:'예시 · 학생공간 운영팀',request:'요청하는 사항과 협조가 필요한 이유',due:'회신 날짜·시간과 답변 방법',contact:'외부에 안내해도 되는 공용 이메일 또는 연락 창구' },
  idea:{ constraints:'예시 · 운영진 4명, 45분, 실내 공간' },
  budget:{ purpose:'어떤 행사나 업무에 필요한 예산인지 적어주세요.' },
  report:{ results:'운영 횟수, 참여 인원, 확인한 결과',followup:'다음 운영에서 바꿀 사항과 확인 방법' },
  policy:{ evidence:'출처, 확인 날짜, 표본 범위와 주요 관찰 결과',metric:'예시 · 이용시간을 확인할 수 있는 공간 수',pilot:'측정 날짜, 대상 범위, 같은 기준으로 재는 방법' },
  welfare:{ eligibility:'지원 대상과 우선순위의 기준',contingency:'예시 · 대기 순번 안내, 미수령분 재배정 시점' },
  post:{ action:'신청 경로와 마감 시각', referenceBrief:'예: 레트로 영화 포스터, 보라색 #8458AF, 큼직한 제목', teaser:'예: 스크린을 함께 밝힐 저녁' },
};

export function councilUi({ state, api, esc, render, openModal, closeModal, modalHeader, showToast }) {
  let active = '';
  let filter = '';
  let current = null;
  let formKind = '';
  let bridge = null;
  let bridgeTimer;
  let receiptTimer;
  let receipts = [];
  let intakeQuery = '';
  let intakeSource = '';
  let intakeStage = '';
  const bridgeUrl = '/api/integrations/figma/session';
  const available = () => Object.entries(tools).filter(([kind,meta]) => state.user?.office ||
    (state.user?.department_name === meta.department && (kind !== 'complaint' || state.user.role === 'manager')));
  const isDirector = kind => state.user?.role === 'manager' && state.user.department_name === tools[kind]?.department;
  const canEdit = (kind,record) => isDirector(kind) || (kind !== 'complaint' && state.user?.role === 'member' &&
    state.user.department_name === tools[kind]?.department && (!record || record.created_by === state.user.id));
  const localPreview = () => state.user?.complaint_preview && isDirector('complaint');
  const receiptLabel = status => status === 'sent' && state.user.complaint_preview ? '모의 수신 완료' : notionStates[status];
  const card = (kind, meta) => '<button class="ops-dept" data-ops="select" data-kind="' + kind + '"><span class="ops-code">' +
    marks[kind] + '</span><span><strong>' + meta.department + '</strong><small>' + meta.title + '</small></span></button>';
  const action = (key, label, attr = '', primary = false) =>
    '<button type="button" class="btn ' + (primary ? 'btn-primary' : 'btn-secondary') + '" data-ops="' + key + '" ' + attr + '>' + label + '</button>';
  const download = (href, label) => '<a class="btn btn-secondary" href="' + href + '" download>' + label + '</a>';

  function view() {
    const allowed = available();
    if (!allowed.length) return '<section class="empty-state"><h2>국별 운영</h2><p>담당 부서를 배정받으면 국별 업무를 볼 수 있어요.</p></section>';
    const executive = Boolean(state.user.office);
    if (!allowed.some(([kind]) => kind === active) && active !== 'review') active = executive ? 'review' : allowed[0][0];
    if (!executive && active === 'review') active = allowed[0][0];
    const selected = tools[active];
    const rows = state.council.filter(row => selected ? row.kind === active : row.status === 'review');
    const visibleRows = filter === 'mine' ? rows.filter(row=>row.created_by===state.user.id)
      : filter ? rows.filter(row => row.status === filter) : rows;
    const count = state.council.filter(row => row.status === 'review').length;
    const heading = executive ? '집행부 운영 현황' : esc(state.user.department_name) + ' 워크스페이스';
    const departments = departmentOrder.flatMap(department => allowed.filter(([kind, meta]) => meta.department === department && kind !== 'report'));
    return '<section class="ops-page" data-ops-tool="' + active + '"><header class="ops-hero"><div><p>' +
      (executive ? offices[state.user.office] : '국별 운영') + '</p><h1>' + heading + '</h1><p>' +
      (executive ? '각 국의 업무와 검토 요청을 한곳에서 확인합니다.' : state.user.role==='member'
        ? '우리 국의 기록을 참고하고 내 초안을 작성합니다. 국장이 검토 요청을 보냅니다.' : '담당 업무를 작성하고 검토 결과를 확인합니다.') +
      '</p></div><div class="ops-hero-stat"><small>' + (executive ? '검토 대기' : '내 부서 기록') + '</small><strong>' +
      (executive ? count : state.council.length) + '</strong><span>건</span></div></header>' +
      (executive ? '<div class="ops-depts">' + departments.map(([kind, meta]) => card(kind,meta)).join('') + '</div>' : '') +
      '<nav class="ops-tabs" aria-label="국별 업무 도구">' +
      (executive ? tab('review','검토함') : '') +
      allowed.map(([kind,meta]) => tab(kind,meta.title)).join('') +
      '</nav><section class="ops-panel"><header><div><h2>' + (selected?.title || '검토함') + '</h2><p>' +
      (selected?.hint || '국장이 요청한 문서를 열어 승인하거나 수정을 요청할 수 있어요.') + '</p></div><div class="ops-actions">' +
      (active === 'complaint' ? action('refresh-intake','새 접수 확인') +
        download('/api/council/notion.csv','Notion용 CSV · ' + rows.filter(shareable).length + '건') : '') +
      (canEdit(active) ? action('new', active === 'complaint' ? '직접 접수' : '새로 작성','',true) : '') +
      '</div></header>' + (active === 'complaint' ? intakeOverview(rows) + (localPreview() ? previewPanel() : '') +
        '<div class="intake-controls">' +
        '<label class="ops-intake-search"><span>민원 검색</span><input type="search" data-intake-search maxlength="100" placeholder="제목, 분류, 담당 부서" value="' +
        esc(intakeQuery) + '"></label><label class="workspace-field">접수 경로<select data-intake-source>' +
        [['','전체 경로'],['Google Forms','Google Forms'],['직접 등록','직접 등록'],...(state.user.complaint_preview?[['시연 응답','시연 응답']]:[])].map(([value,label])=>'<option value="' + value + '"' + (value===intakeSource?' selected':'') + '>' + label + '</option>').join('') + '</select></label></div>' +
        '<div class="intake-stage filter-tabs" aria-label="민원 처리 단계">' + ['' ,...intakeStatuses].map(status=>'<button type="button" data-ops="intake-stage" data-status="' +
        status + '" class="' + (status===intakeStage?'active':'') + '" aria-pressed="' + (status===intakeStage) + '">' + (statusNames[status] || '전체 단계') + '</button>').join('') + '</div>' + intakeBoard(rows) :
        (selected ? statusFilters(rows) : '') + (visibleRows.length ? '<div class="ops-list">' + visibleRows.map(recordRow).join('') + '</div>' :
          '<div class="ops-empty">' + (filter ? '이 상태의 기록이 없어요.' : '표시할 기록이 아직 없어요.') + '</div>')) +
      '</section></section>';
  }

  function intakeOverview(rows) {
    const connection=state.user.intake_integrations || {};
    const sync = rows.filter(row=>['queued','sending','failed','uncertain'].includes(row.notion_status));
    return '<section class="intake-overview" aria-label="민원 연동과 확인 필요 항목">' +
      '<div><strong>Google Forms</strong><span>' + (connection.forms ? '수신 설정됨' : state.user.complaint_preview?'합성 응답 시연':'수신 미설정') + '</span></div>' +
      '<div><strong>Notion 공유</strong><span>' + (connection.notion ? '공유 설정됨' : state.user.complaint_preview?'모의 수신함 · CSV':'공유 미설정 · CSV 사용 가능') + '</span></div>' +
      '<div><strong>전송 확인 필요</strong><span>' + sync.length + '건</span></div></section>';
  }

  function previewPanel() {
    return '<section class="ops-local-preview"><div><h3>민원 접수·공유 시연</h3>' +
      '<p>합성 응답을 접수한 뒤 처리 완료하면, 공유용 두 항목이 이 화면의 모의 수신함에 표시돼요.</p></div>' +
      action('sample-intake','합성 응답 접수') + '<details><summary>모의 수신함</summary><div data-ops-receipts>' +
      receiptRows() + '</div></details></section>';
  }

  function receiptRows() {
    return receipts.length ? '<dl>' + receipts.map(({title,summary}) =>
      '<div><dt>공유용 제목</dt><dd>' + esc(title) + '</dd><dt>공유용 요약</dt><dd>' + esc(summary) + '</dd></div>')
      .join('') + '</dl>' : '<p>수신한 공유용 데이터가 아직 없어요.</p>';
  }

  async function updateReceipts() {
    const user = state.user;
    if (!localPreview()) return;
    const result = await api('/api/council/complaint-preview');
    if (state.user !== user) return;
    receipts = result.receipts;
    const target = document.querySelector('[data-ops-receipts]');
    if (target) target.innerHTML = receiptRows();
  }

  function statusFilters(rows) {
    return '<div class="ops-status-filters" role="group" aria-label="기록 상태별 보기">' +
      ['', ...officeStatuses, ...(!state.user.office?['mine']:[])].map(status => '<button type="button" data-ops="filter" data-status="' + status + '" aria-pressed="' +
        (filter === status) + '"><span>' + (status==='mine'?'내 기록':statusNames[status] || '전체') + '</span><strong>' +
        (status==='mine'?rows.filter(row=>row.created_by===state.user.id).length:status ? rows.filter(row => row.status === status).length : rows.length) + '</strong></button>').join('') + '</div>';
  }

  function intakeBoard(rows) {
    const query = intakeQuery.trim().toLocaleLowerCase('ko-KR');
    const matches = rows.filter(row => (!intakeSource || row.source===intakeSource) && (!query ||
      [row.title,row.data.category,row.data.owner,'C-'+row.id].some(value=>value?.toLocaleLowerCase('ko-KR').includes(query))));
    return '<div class="ops-intake">' + intakeStatuses.filter(status=>!intakeStage || intakeStage===status).map(status => {
      const requests = matches.filter(row => row.status === status);
      return '<section class="ops-lane ' + status + '"><header><h3>' + statusNames[status] + ' <span>' +
        requests.length + '</span></h3><p>' + stepNotes[status] + '</p></header>' +
        (requests.length ? requests.map(recordRow).join('') : '<p class="ops-lane-empty">' +
          (query ? '검색어와 일치하는 기록이 없어요.' : '이 단계에 접수된 건이 없어요.') + '</p>') + '</section>';
    }).join('') + '</div>';
  }

  function tab(kind,label) {
    return '<button data-ops="select" data-kind="' + kind + '" aria-pressed="' + (active === kind) + '">' + label + '</button>';
  }

  function recordRow(row) {
    const sub = row.kind === 'complaint'
      ? [row.source, 'C-' + row.id, row.data.category, row.data.owner].filter(Boolean).join(' · ')
      : [tools[row.kind].department,tools[row.kind].title,row.author_name].filter(Boolean).join(' · ');
    return '<button class="ops-row" data-ops="open" data-id="' + row.id + '"><span><strong>' + esc(row.title) +
      '</strong><small>' + esc(sub) + '</small></span><span class="ops-state ' + row.status + '">' +
      (row.kind === 'complaint' ? (receiptLabel(row.notion_status) || (shareable(row) ? 'CSV 포함' : '상세 보기')) : statusNames[row.status]) +
      '</span><span class="ops-row-open">열기</span></button>';
  }

  function rowFields(line = {}) {
    return '<div class="ops-budget-row"><label>항목<input name="line-label" maxlength="100" value="' + esc(line.label || '') + '" required></label>' +
      '<label>구분<select name="line-direction"><option value="expense">지출</option><option value="income"' + (line.direction === 'income' ? ' selected' : '') + '>수입</option></select></label>' +
      [['quantity','수량',1,100000],['unitPrice','단가(원)',0,100000000],['actual','실제액(원)',0,1000000000]].map(([key,label,fallback,max]) =>
        '<label>' + label + '<input name="line-' + key + '" type="number" min="0" step="1" max="' + max + '" value="' + (line[key] ?? fallback) + '" required></label>').join('') +
      '<label>증빙 참조<input name="line-receipt" maxlength="100" value="' + esc(line.receipt || '') + '"></label>' +
      '<p class="ops-line-calculation">예산액 <strong data-line-plan></strong></p>' +
      action('remove-line','삭제') + '</div>';
  }

  function readForm(form) {
    const field = name => form.elements.namedItem(name).value.trim();
    const data = Object.fromEntries(tools[formKind].fields.map(([key]) => [key, field(key)]));
    if (formKind === 'budget') data.lines = Array.from(form.querySelectorAll('.ops-budget-row'), row => {
      const value = key => row.querySelector('[name="line-' + key + '"]').value;
      return { label: value('label'), direction: value('direction'), quantity: Number(value('quantity')),
        unitPrice: Number(value('unitPrice')), actual: Number(value('actual')), receipt: value('receipt') };
    });
    return { title: field('title'), kind: formKind, data, version: current?.version };
  }

  function refreshTotals(form) {
    const target = form.querySelector('[data-ops-totals]');
    if (!target) return;
    const { lines } = readForm(form).data;
    const { plannedIncome, plannedExpense, income, expense } = budgetTotals(lines);
    const missing = lines.filter(line => line.actual > 0 && !line.receipt.trim()).length;
    const used = plannedExpense ? Math.round(100 * expense / plannedExpense) : null;
    const balance = income - expense;
    const cards = [
      ['수입',money(income),'계획 ' + money(plannedIncome)],
      ['지출',money(expense),'계획 ' + money(plannedExpense)],
      ['실제 수지',money(balance),balance < 0 ? '지출이 실제 수입을 초과했어요' : '실제 수입 − 실제 지출'],
      ['증빙 확인',missing + '건', '실제액이 있고 증빙 참조가 비어 있는 항목'],
    ];
    target.innerHTML = '<dl class="ops-finance">' + cards.map(([label,value,detail]) => '<div><dt>' + label + '</dt><dd>' +
      value + '<small>' + detail + '</small></dd></div>').join('') + '</dl>' +
      '<div class="ops-spend"><span>계획 대비 지출</span><strong>' + (used === null ? '지출 예산 미편성' : used + '%') + '</strong>' +
      (used === null ? '' : '<progress aria-label="계획 대비 지출" max="100" value="' + Math.min(used,100) + '"></progress>') + '</div>';
    form.querySelectorAll('[data-line-plan]').forEach((cell,index) => {
      cell.textContent = money(lines[index].quantity * lines[index].unitPrice);
    });
  }

  function documentPreview(form) {
    const preview = form.querySelector('[data-doc-preview]');
    if (!preview) return;
    const { title, data } = readForm(form);
    const { department, fields } = tools[formKind];
    const completed = fields.filter(([key]) => data[key]).length;
    const sections = formKind === 'letter' ? letterSections(data).map(section =>
      '<section class="ops-letter-section"><h4>' + section.title + '</h4>' + (section.fields
        ? '<dl>' + section.fields.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+esc(value || '미작성')+'</dd></div>').join('') + '</dl>'
        : '<p>' + esc(section.body || '미작성') + '</p>') + '</section>').join('') :
      '<dl>' + fields.map(([key,label]) => '<div><dt>' + label + '</dt><dd>' + esc(data[key] || '미작성') + '</dd></div>').join('') + '</dl>';
    preview.innerHTML = '<div class="ops-paper-head"><small>' + department + '</small><h3>' + esc(title || '제목을 입력하세요') + '</h3></div>' +
      '<p class="ops-paper-progress">작성한 항목 <strong>' + completed + ' / ' + fields.length + '</strong></p>' + sections;
  }

  function refreshOperatingFacts(form) {
    const output = form.querySelector('[data-ops-facts]');
    if (!output) return;
    const facts = operatingFacts(formKind,readForm(form).data);
    output.innerHTML = facts.map(([label,value])=>'<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>').join('');
  }

  function showRecord(kind, record = null) {
    const meta = tools[kind];
    current = record;
    formKind = kind;
    const edit = canEdit(kind,record) && (!record || editableStatuses.includes(record.status));
    const data = record?.data ?? {};
    const readonly = edit ? '' : ' readonly';
    const rowActions = record && (record.status === 'review' ? state.user.office : isDirector(kind))
      ? (transitions[record.status] || []).map(([status,label]) => action('status',label,'data-status="' + status + '"',true)).join('')
      : '';
    const field = ([key,label]) => {
      if (key === 'designLayout') {
        const options = Object.entries({auto:'레퍼런스에 맞춰 선택',...cardLayouts});
        return '<label>' + label + '<select name="' + key + '"' + (edit ? '' : ' disabled') + '>' +
          options.map(([value,title])=>'<option value="' + value + '"' + (value === data[key] ? ' selected' : '') + '>' + title + '</option>').join('') +
          '</select></label>';
      }
      const protectedBody = key === 'body' && record && record.source !== '직접 등록';
      const measurement = measurementFields[key];
      if (measurement) {
        const {min,max,step} = measurement;
        return '<label>' + label + '<input type="number" name="' + key + '" min="' + min + '" max="' + max +
          '" step="' + step + '" value="' + esc(data[key] || '') + '"' + readonly + '></label>';
      }
      const hint = fieldHints[kind]?.[key];
      return '<label' + (key === 'body' ? ' class="span-2"' : '') + '>' + label + '<textarea name="' + key + '" rows="' +
        (key === 'body' ? 4 : 2) + '" maxlength="' + ({safeTitle:100,teaser:120,designColor:7}[key] || 1500) +
        '"' + (hint ? ' placeholder="' + esc(hint) + '"' : '') + (protectedBody ? ' readonly' : readonly) + '>' +
        esc(data[key] || '') + '</textarea></label>';
    };
    const factsAfter = { policy:'target', welfare:'supply' }[kind];
    const facts = '<dl class="ops-facts span-2" data-ops-facts></dl>';
    const syncStatus = receiptLabel(record?.notion_status);
    const fields = kind === 'complaint'
      ? '<fieldset class="ops-fields span-2"><legend>접수 내용 및 처리</legend>' + meta.fields.slice(0,4).map(field).join('') + '</fieldset>' +
        '<fieldset class="ops-fields span-2"><legend>Notion 공유용</legend><p class="span-2">개인을 식별할 수 없는 제목과 요약을 작성하세요. 두 항목이 채워진 처리 완료 건만 CSV에 포함됩니다.</p>' +
        meta.fields.slice(4).map(field).join('') + (syncStatus ? '<p class="span-2" role="status">' + syncStatus +
          (record.notion_status === 'uncertain' ? ' · 테스트 DB에서 등록 여부를 확인해주세요.' : '') + '</p>' : '') + '</fieldset>'
      : meta.fields.map(entry => field(entry) + (entry[0] === factsAfter ? facts : '')).join('');
    const budget = kind === 'budget' ? '<section class="ops-spread span-2"><div class="ops-budget-head"><h3>수입·지출 항목</h3>' +
      (edit ? action('add-line','항목 추가') : '') + '</div><div data-ops-totals></div><div class="ops-lines">' +
      (data.lines || []).map(rowFields).join('') + '</div></section>' : '';
    const captionMode = kind === 'post' && edit ? '<label>문구 유형<select name="caption-mode"><option value="announcement">모집 안내</option><option value="reminder">일정 리마인드</option></select></label>' : '';
    const reference = kind === 'post' && edit ? '<label class="span-2">참고 이미지에서 색상 추출<input name="reference-image" type="file" accept="image/png,image/jpeg,image/webp"><small>이미지는 브라우저에서만 분석하고 선택한 색상만 저장합니다.</small></label><div class="ops-palette span-2" data-reference-palette aria-live="polite"></div>' : '';
    const creative = ['post','idea'].includes(kind) ? '<section class="ops-spread span-2"><div class="ops-actions">' + captionMode +
      (edit ? action('compose',kind === 'post' ? '게시 문구 만들기' : '아이디어 비교하기') : '') +
      (kind === 'post' ? action('copy-caption','게시 문구 복사') + action('figma','Figma 카드 데이터 저장') : '') +
      '</div><div data-ops-preview></div></section>' : '';
    const track = kind === 'complaint' ? intakeStatuses : officeStatuses;
    const currentStep = record?.status || track[0];
    const timeline = kind === 'post' ? '' : '<div class="ops-timeline span-2"><ol aria-label="업무 단계">' +
      track.map(status => '<li' + (status === currentStep ? ' aria-current="step"' : '') + '>' + statusNames[status] + '</li>').join('') +
      '</ol><p>' + stepNotes[currentStep] + '</p></div>';
    const matchingEvents = kind === 'plan' && edit ? state.events.filter(event =>
      event.department_id === state.user.department_id && event.status !== 'cancelled') : [];
    const planImport = matchingEvents.length ? '<div class="ops-intake-picker span-2"><label>내 부서 행사 정보 가져오기' +
      '<select name="plan-event"><option value="">행사 선택</option>' + matchingEvents.map(event =>
        '<option value="' + event.id + '">' + esc(event.title) + '</option>').join('') + '</select></label>' +
      action('plan-import','빈 항목 채우기') + '</div>' : '';
    const budgets = kind === 'report' && edit ? state.council.filter(row => row.kind === 'budget') : [];
    const reportImport = budgets.length ? '<div class="ops-intake-picker span-2"><label>예산 기록에서 집행 요약 가져오기' +
      '<select name="report-budget"><option value="">예산 기록 선택</option>' + budgets.map(row =>
        '<option value="' + row.id + '">' + esc(row.title) + '</option>').join('') + '</select></label>' +
      action('report-import','빈 항목 채우기') + '</div>' : '';
    const paper = documentKinds.includes(kind) && kind !== 'budget'
      ? '<details class="ops-doc span-2"' + (['plan','letter'].includes(kind) ? ' open' : '') +
        '><summary>문서 미리보기</summary><article class="ops-paper" data-doc-preview></article></details>' : '';
    const review = record?.status === 'review' && state.user.office ? '<label class="span-2">검토 의견<textarea name="review-note" rows="3" maxlength="1000" placeholder="승인 판단이나 보완할 항목을 기록하세요."></textarea></label>' : '';
    const feedback = record?.review_note ? '<div class="ops-review-note span-2"><strong>최근 집행부 의견</strong><p>' +
      esc(record.review_note) + '</p></div>' : '';
    const events = kind === 'post' && !record && edit ? state.events.filter(event => event.status === 'open' && Date.parse(event.deadline) > Date.now()) : [];
    const eventPicker = events.length ? '<label class="span-2">모집 중인 행사에서 가져오기<select name="source-event"><option value="">행사 선택</option>' +
      events.map(event => '<option value="' + event.id + '">' + esc(event.title) + '</option>').join('') + '</select></label>' : '';
    const pairing = kind === 'post' && edit && state.user.figma_bridge ? '<section class="ops-note span-2"><div class="ops-actions">' +
      (state.user.figma_bundle ? download('/api/integrations/figma/download','Figma 플러그인 ZIP') : '') +
      action('figma-connect','연결 코드 만들기') + action('figma-send','Figma로 카드 2장 보내기','',true) +
      '</div><p data-figma-status role="status"></p></section>' : '';
    openModal(modalHeader(meta.department, record ? meta.title + ' 보기' : meta.title + ' 작성', record ? statusNames[record.status] : meta.hint) +
      '<form id="ops-form" class="form-grid">' + timeline + pairing + eventPicker + planImport + reportImport + '<label class="span-2">제목<input name="title" minlength="2" maxlength="100" value="' +
      esc(record?.title || '') + '" required' + readonly + '></label>' + feedback + fields + reference + budget + creative + paper + review +
      '<p class="ops-error span-2" role="alert" hidden></p><div class="modal-actions span-2">' +
      (record && documentKinds.includes(kind) ? download('/api/council/' + record.id + '/docx',kind === 'budget' ? '회계보고서 DOCX' : 'DOCX 다운로드') : '') +
      (record && kind === 'budget' ? download('/api/council/' + record.id + '/csv','예산 CSV') : '') + rowActions +
      (record?.notion_status === 'failed' && canEdit(kind) ? action('retry-notion','Notion 다시 전송') : '') +
      (edit ? '<button type="submit" class="btn btn-primary">' + (state.user.role==='member'?'내 초안 저장':'저장') + '</button>' : '') + '</div></form>', true);
    const form = document.querySelector('#ops-form');
    refreshTotals(form);
    documentPreview(form);
    refreshOperatingFacts(form);
    if (!edit) form.querySelectorAll('.ops-budget-row input,.ops-budget-row select,.ops-budget-row button').forEach(node => { node.disabled = true; });
    if (kind === 'post') previewPost(form, readForm(form));
    if (pairing) watchBridge(form);
  }

  function bridgeLabel(form, message) {
    const status = form.querySelector('[data-figma-status]');
    if (!status) return;
    status.textContent = message || (bridge?.connected
      ? ({queued:'Figma로 보내는 중',created:'Figma에서 카드뉴스 2장을 편집할 수 있어요.',failed:'Figma 플러그인에 표시된 오류를 확인해주세요.'}[bridge.job?.state] || '연결됐어요. 초안을 확인한 뒤 Figma로 보내세요.')
      : bridge?.code ? 'Figma 플러그인에 연결 코드 ' + bridge.code + ' 입력 (20분 유효)' : 'ZIP 압축을 풀고 Figma 데스크톱에서 manifest.json을 불러오세요. CampusHub 테스트 페이지에서 플러그인을 실행합니다.');
    form.querySelector('[data-ops="figma-send"]').disabled = !bridge?.connected || bridge.job?.state === 'queued';
  }

  function watchBridge(form) {
    clearTimeout(bridgeTimer);
    bridgeLabel(form);
    if (!bridge || !form.isConnected || !form.closest('dialog')?.open) return;
    bridgeTimer = setTimeout(async () => {
      const previous = bridge;
      try {
        const update = await api(bridgeUrl + '/' + previous.id);
        if (bridge?.id !== previous.id) return;
        bridge = { ...bridge, ...update };
      } catch {
        if (bridge?.id !== previous.id) return;
        bridge = null;
      }
      watchBridge(form);
    }, 1500);
  }

  async function sendEvent(form) {
    const id = Number(form.elements.namedItem('source-event')?.value);
    if (!bridge?.connected) return;
    const card = cardPayload(form,readForm(form));
    if (!card.title) throw new Error('카드 제목을 먼저 입력해주세요.');
    const update = await api(bridgeUrl + '/' + bridge.id, {method:'POST', body:{eventId:id || undefined,card}});
    if (bridge?.id === update.id) bridge = { ...bridge, ...update };
    watchBridge(form);
  }

  function cardPayload(form,{title,data}) {
    const event = state.events.find(item => item.id === Number(form.elements['source-event']?.value));
    const brief = data.referenceBrief;
    const color = colorHex.test(data.designColor) ? data.designColor : brief.match(/#[0-9a-f]{6}\b/i)?.[0] || '';
    return { version:2,title,date:data.date.slice(0,100),place:data.place.slice(0,120),
      deadline:event ? dateFormat.format(new Date(event.deadline)) : '',audience:data.audience.slice(0,120),
      action:data.action.slice(0,180),teaser:data.teaser.slice(0,120),theme:cardLayout(title,brief,data.designLayout),color };
  }

  function previewPost(form, draft) {
    const card = cardPayload(form,draft);
    const facts = [['일시',card.date],['장소',card.place],['마감',card.deadline],['대상',card.audience]].filter(([,value])=>value);
    form.querySelector('[data-ops-preview]').innerHTML = '<div class="ops-card-previews"><article class="ops-poster tone-' + card.theme +
      (card.color ? ' tone-reference" style="--card-accent:' + esc(card.color) : '') + '"><small>' + cardLayouts[card.theme] + '</small><strong>' +
      esc(card.title || '홍보 카드 제목') + '</strong><p>' + esc(card.teaser || '표지 한 줄을 입력하세요') + '</p></article>' +
      '<article class="ops-poster ops-card-details"><small>참여 안내</small><dl>' + facts.map(([key,value])=>'<div><dt>' + key +
      '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl><span>' + esc(card.action || '참여 방법을 입력하세요') + '</span></article></div>';
  }

  async function reload(record, message) {
    state.council = await api('/api/council');
    if (active !== 'review') {
      if (active !== record.kind) filter = '';
      active = record.kind;
    }
    closeModal();
    render();
    showToast(message);
  }

  function followDelivery(record) {
    clearTimeout(receiptTimer);
    const user = state.user;
    let checks = 0;
    async function check() {
      if (state.user !== user || active !== 'complaint' || !document.querySelector('.ops-intake')) return;
      try {
        const rows = await api('/api/council');
        const board = document.querySelector('.ops-intake');
        if (!board || state.user !== user || active !== 'complaint') return;
        const latest = rows.find(row => row.id === record.id)?.notion_status;
        if (latest !== 'queued' && latest !== 'sending') {
          state.council = rows;
          if (!board.contains(document.activeElement)) board.outerHTML = intakeBoard(rows.filter(row => row.kind === 'complaint'));
          if (localPreview()) await updateReceipts();
          return;
        }
        if (++checks < 10) receiptTimer = setTimeout(check,1500);
      } catch {
        // The refresh button can fetch the next status after a connection failure.
      }
    }
    receiptTimer = setTimeout(check,1500);
  }

  function importPlan(form) {
    const source = state.events.find(event => event.id === Number(form.elements['plan-event'].value));
    if (!source) throw new Error('가져올 행사를 먼저 선택해주세요.');
    fillBlankFields(form,{
      title:source.title,
      purpose:source.description.slice(0,1500),
      audience:'모집 정원 ' + source.capacity + '명',
      schedule:'행사 시작 ' + dateFormat.format(new Date(source.starts_at)) + '\n장소 ' + source.location +
        '\n신청 마감 ' + dateFormat.format(new Date(source.deadline)),
    },'행사 정보');
  }

  function importSettlement(form) {
    const source = state.council.find(row => row.kind === 'budget' && row.id === Number(form.elements['report-budget'].value));
    if (!source) throw new Error('가져올 예산 기록을 먼저 선택해주세요.');
    const { plannedIncome, plannedExpense, income, expense } = budgetTotals(source.data.lines);
    fillBlankFields(form,{
      period:source.data.period,
      settlement:[source.title, '계획 수입 ' + money(plannedIncome) + ' / 계획 지출 ' + money(plannedExpense),
        '실제 수입 ' + money(income) + ' / 실제 지출 ' + money(expense), '당기 차액 ' + money(income - expense)].join('\n'),
    },'예산 정보');
  }

  function fillBlankFields(form, suggestions, label) {
    let filled = 0;
    for (const [key,value] of Object.entries(suggestions)) {
      const input = form.elements[key];
      if (!value || input.value.trim()) continue;
      input.value = value;
      filled++;
    }
    if (filled) form.dataset.dirty = 'true';
    documentPreview(form);
    showToast(filled ? label + '를 작성란에 채웠어요.' : '채울 수 있는 빈 항목이 없어요.');
  }

  function fail(form,error) {
    const target = form?.querySelector('.ops-error');
    if (!target) return showToast(error.message,'error');
    target.textContent = error.message;
    target.hidden = false;
  }

  async function submit(form) {
    const button = form.querySelector('[type=submit]');
    button.disabled = true;
    try {
      const url = current ? '/api/council/' + current.id : '/api/council';
      const record = await api(url, { method: current ? 'PUT' : 'POST', body: readForm(form) });
      await reload(record, '업무 기록을 저장했습니다.');
      showRecord(record.kind, record);
    } catch (error) {
      fail(form,error);
    } finally {
      button.disabled = false;
    }
  }

  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-ops]');
    if (!button) return;
    const { ops, kind, id, status, ideaIndex } = button.dataset;
    const form = document.querySelector('#ops-form');
    try {
      if (ops === 'select') { active = kind; filter = ''; render(); if (kind === 'complaint') await updateReceipts(); return; }
      if (ops === 'filter') {
        filter = status;
        render();
        document.querySelector('[data-ops="filter"][aria-pressed="true"]')?.focus();
        return;
      }
      if (ops === 'intake-stage') {
        intakeStage=status;
        render();
        document.querySelector('[data-ops="intake-stage"][aria-pressed="true"]')?.focus();
        return;
      }
      if (ops === 'refresh-intake' || ops === 'sample-intake') {
        const user = state.user;
        button.disabled = true;
        try {
          if (ops === 'sample-intake') await api('/api/council/complaint-preview',{method:'POST',body:{}});
          const records = await api('/api/council');
          if (active !== 'complaint' || state.user !== user) return;
          state.council = records;
          await updateReceipts();
          render();
          document.querySelector(ops === 'sample-intake' ? '[data-ops="sample-intake"]' : '[data-ops="refresh-intake"]')?.focus();
          showToast(ops === 'sample-intake' ? '합성 응답 한 건이 접수됐어요.' : '접수 및 전송 상태를 갱신했어요.');
        } finally { button.disabled = false; }
        return;
      }
      if (ops === 'new') return showRecord(active);
      if (ops === 'open') {
        const record = state.council.find(row => row.id === Number(id));
        return showRecord(record.kind, record);
      }
      if (!form) return;
      if (ops === 'retry-notion') {
        button.disabled = true;
        try {
          const record = await api('/api/council/' + current.id + '/notion/retry',{method:'POST',body:{}});
          await reload(record,'Notion 전송을 다시 요청했어요.');
          followDelivery(record);
        } finally { button.disabled = false; }
        return;
      }
      if (ops === 'plan-import') return importPlan(form);
      if (ops === 'report-import') return importSettlement(form);
      if (ops === 'figma-connect') {
        bridge = await api(bridgeUrl, {method:'POST',body:{}});
        watchBridge(form);
        return;
      }
      if (ops === 'figma-send') { await sendEvent(form); return; }
      if (ops === 'reference-color') {
        form.elements.designColor.value = button.dataset.color;
        form.elements.designColor.dispatchEvent(new Event('input',{bubbles:true}));
        form.querySelectorAll('[data-ops="reference-color"]').forEach(swatch => {
          swatch.setAttribute('aria-pressed',String(swatch === button));
        });
        return;
      }
      if (ops === 'add-line' && form.querySelectorAll('.ops-budget-row').length < 30) {
        form.querySelector('.ops-lines').insertAdjacentHTML('beforeend', rowFields());
      }
      if (ops === 'remove-line') button.closest('.ops-budget-row').remove();
      if (ops === 'compose') {
        const draft = readForm(form);
        if (!draft.title) throw new Error('제목을 먼저 입력해주세요.');
        if (formKind === 'post') {
          form.elements.caption.value = postDraft(draft.title,draft.data,form.elements['caption-mode']?.value);
          previewPost(form,draft);
        } else {
          const ideas = eventIdeas(draft.title,draft.data);
          form.querySelector('[data-ops-preview]').innerHTML = '<div class="ops-ideas">' +
            ideas.map((idea,index) => '<article><h3>' + esc(idea.title) + '</h3><p>' + esc(idea.body) + '</p><dl>' +
              [['운영 순서',idea.flow],['현장 확인',idea.setup],['성과 지표',idea.metric]].map(([label,value]) =>
                '<div><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>').join('') +
              '</dl>' + action('idea','이 아이디어 담기','data-idea-index="' + index + '"') + '</article>').join('') + '</div>';
        }
      }
      if (ops === 'copy-caption') {
        const value = form.elements.caption.value.trim();
        if (!value) throw new Error('복사할 게시 문구를 먼저 작성해주세요.');
        if (!navigator.clipboard?.writeText) throw new Error('이 주소에서는 자동 복사를 지원하지 않아요. 게시 문구를 선택해 복사해주세요.');
        await navigator.clipboard.writeText(value);
        showToast('게시 문구를 복사했어요.');
      }
      if (ops === 'idea') {
        const draft = readForm(form);
        const idea = eventIdeas(draft.title,draft.data)[Number(ideaIndex)];
        form.elements.concept.value = [idea.title,idea.body,'운영 순서 ' + idea.flow,'현장 확인 ' + idea.setup,
          '성과 지표 ' + idea.metric,'운영 조건 ' + idea.limits].join('\n').slice(0,1500);
        showToast('아이디어를 작성란에 담았습니다.');
      }
      if (ops === 'figma') {
        const payload = cardPayload(form,readForm(form));
        if (!payload.title) throw new Error('제목을 먼저 입력해주세요.');
        const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)], { type:'application/json' }));
        const link = document.createElement('a');
        link.href = url; link.download = 'campushub-figma-card.json'; link.click();
        setTimeout(() => URL.revokeObjectURL(url),1000);
      }
      if (ops === 'status') {
        if (form.dataset.dirty === 'true') throw new Error('변경 내용을 저장한 뒤 상태를 바꿔주세요.');
        button.disabled = true;
        try {
          const note = form.elements['review-note']?.value.trim();
          const record = await api('/api/council/' + current.id + '/status', { method:'PATCH', body:{status,version:current.version,note} });
          await reload(record, '상태를 변경했습니다.');
          if (record.notion_status === 'queued') followDelivery(record);
        } finally { button.disabled = false; }
      }
      if (['add-line','remove-line','compose','idea'].includes(ops)) form.dataset.dirty = 'true';
      refreshTotals(form);
    } catch (error) { fail(form,error); }
  });

  document.addEventListener('input', event => {
    if (event.target.matches('[data-intake-search]')) {
      intakeQuery = event.target.value;
      document.querySelector('.ops-intake').outerHTML = intakeBoard(state.council.filter(row=>row.kind === 'complaint'));
      return;
    }
    const form = event.target.closest('#ops-form');
    if (!form) return;
    if (['review-note','caption-mode','plan-event','report-budget','reference-image'].includes(event.target.name)) return;
    form.dataset.dirty = 'true';
    refreshTotals(form);
    documentPreview(form);
    refreshOperatingFacts(form);
    if (formKind === 'post') previewPost(form, readForm(form));
  });

  document.addEventListener('change', async event => {
    if (event.target.matches('[data-intake-source]')) {
      intakeSource=event.target.value;
      render();
      document.querySelector('[data-intake-source]')?.focus();
      return;
    }
    if (event.target.name === 'reference-image') {
      const form = event.target.form;
      const file = event.target.files[0];
      if (!file) return;
      const output = form.querySelector('[data-reference-palette]');
      try {
        if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 10*1024*1024) {
          throw new Error('10MB 이하의 PNG, JPEG, WebP 이미지를 선택해주세요.');
        }
        const bitmap = await createImageBitmap(file,{resizeWidth:48,resizeHeight:48});
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 48;
        const context = canvas.getContext('2d');
        try { context.drawImage(bitmap,0,0,48,48); }
        finally { bitmap.close(); }
        if (event.target.files[0] !== file || !form.isConnected) return;
        const colors = paletteFromPixels(context.getImageData(0,0,48,48).data);
        output.innerHTML = colors.map(color=>action('reference-color',color,
          'data-color="' + color + '" aria-pressed="false" style="--swatch:' + color + '"')).join('');
        if (!colors.length) { output.textContent = '선명한 색을 찾지 못했어요. 포인트 색상을 직접 입력할 수 있어요.'; return; }
        output.firstElementChild.click();
      } catch (error) { fail(form,error); }
      return;
    }
    if (event.target.name !== 'source-event') return;
    const source = state.events.find(item => item.id === Number(event.target.value));
    if (!source) return;
    const form = event.target.form;
    form.elements.title.value = source.title;
    form.elements.date.value = dateFormat.format(new Date(source.starts_at));
    form.elements.place.value = source.location;
    form.elements.action.value = 'CampusHub 행사 둘러보기에서 신청';
    const draft = readForm(form);
    form.elements.caption.value = postDraft(draft.title,draft.data);
    form.dataset.dirty = 'true';
    previewPost(form,draft);
  });

  document.addEventListener('toggle',event => {
    if (event.target.open && event.target.closest('.ops-local-preview')) updateReceipts().catch(error => fail(null,error));
  },true);

  return { view, submit, select(kind) { active=kind; filter=''; },
    reset() { active = ''; filter = ''; intakeQuery = ''; intakeSource=''; intakeStage=''; bridge = null; receipts = []; clearTimeout(bridgeTimer); clearTimeout(receiptTimer); } };
}
