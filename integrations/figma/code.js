/* global figma, __html__ */
const themes = {
  cinema: { category:'문화 프로그램', line:'밤의 풍경을 스크린에 담다', background:'#201935', ink:'#FCF3FF', accent:'#FFB6D5', graphic:'#634494', panel:'#33254E' },
  recruit: { category:'학생자치 모집', line:'같이 바꿔볼 캠퍼스가 있어요', background:'#DDF06A', ink:'#143A2D', accent:'#143A2D', graphic:'#9DB64A', panel:'#C8DD60' },
  workshop: { category:'참여형 워크숍', line:'작은 제안에서 하나의 행사로', background:'#FEE9D5', ink:'#491F21', accent:'#963D2B', graphic:'#F9976D', panel:'#FAD9BC' },
};

const examples = [
  { id:'sample-film', theme:'cinema', title:'캠퍼스\n필름 나이트', date:'12월 19일 토요일 · 오후 6시', place:'학생회관 소극장', deadline:'12월 17일 목요일 · 오후 6시', department:'문화예술국', action:'CampusHub에서 참가 신청', teaser:'한 편의 영화, 가벼운 이야기.\n학기 끝의 저녁을 함께 보내요.' },
  { id:'sample-recruit', theme:'recruit', title:'신입국원\n모집', date:'12월 25일 금요일 · 오후 6시', place:'학생활동지원실', deadline:'12월 20일 일요일 · 오후 6시', department:'기획국', action:'CampusHub에서 지원서 제출', teaser:'지금 떠오른 아이디어 하나면 충분해요.\n기획부터 현장 운영까지 함께합니다.' },
  { id:'sample-workshop', theme:'workshop', title:'아이디어를\n행사로 만드는 법', date:'12월 18일 금요일 · 오후 6시', place:'세미나실 B', deadline:'12월 16일 수요일 · 오후 6시', department:'기획국', action:'CampusHub에서 워크숍 신청', teaser:'아이디어를 고르고, 팀을 만들고,\n첫 운영안을 써보는 90분.' },
];

figma.showUI(__html__, { width: 390, height: 315 });

let token;
let origin;
let targetPage;
let busy = false;
const finished = new Map();

async function bridge(action, data = {}) {
  const response = await fetch(origin + '/api/integrations/figma/plugin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify({ action, ...data }),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      token = null;
      figma.ui.postMessage({disconnected:true});
    }
    throw new Error(result.error || 'CampusHub에 연결할 수 없습니다.');
  }
  return result;
}

function validate(input) {
  if (input?.version === 2 && typeof input.title === 'string' && input.title.trim() &&
      input.title.length <= 100 && Object.hasOwn(themes,input.theme) &&
      (!input.color || (typeof input.color === 'string' && /^#[0-9a-f]{6}$/i.test(input.color))) &&
      ['date','place','deadline','audience','action','teaser'].every(key =>
        typeof input[key] === 'string' && input[key].length <= 180)) return input;
  if (input?.version !== 1 || typeof input.title !== 'string' || !input.title.trim() || input.title.length > 100 ||
      !Array.isArray(input.details) || input.details.length > 3 || input.details.some(value => typeof value !== 'string' || value.length > 1500) ||
      typeof input.action !== 'string' || input.action.length > 1500) {
    throw new Error('CampusHub 홍보 스튜디오에서 내보낸 JSON 파일을 선택하세요.');
  }
  return input;
}

function paints(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(part => Number.parseInt(part,16) / 255);
  return [{type:'SOLID',color:{r,g,b}}];
}

function label(frame, font, name, content, size, color, x, y, width = 900, maxHeight = 160) {
  if (!content) return;
  const node = figma.createText();
  frame.appendChild(node);
  node.name = name;
  node.fontName = font;
  node.fontSize = size;
  node.fills = paints(color);
  node.characters = content;
  node.resize(width, node.height);
  node.textAutoResize = 'HEIGHT';
  node.lineHeight = { unit:'PERCENT',value:108 };
  while (node.height > maxHeight && node.fontSize > 24) node.fontSize -= 4;
  node.x = x;
  node.y = y;
  return node;
}

function shape(frame, name, x, y, width, height, color, {radius=0, circle=false, opacity=1}={}) {
  const node = circle ? figma.createEllipse() : figma.createRectangle();
  frame.appendChild(node);
  node.name = name;
  node.resize(width,height);
  if (!circle) node.cornerRadius = radius;
  node.fills = paints(color);
  node.x = x;
  node.y = y;
  node.opacity = opacity;
  return node;
}

function slide(page, name, x, y, theme) {
  const frame = figma.createFrame();
  page.appendChild(frame);
  frame.name = name;
  frame.resize(1080,1350);
  frame.fills = paints(theme.background);
  frame.clipsContent = true;
  frame.x = x;
  frame.y = y;
  return frame;
}

function illustration(frame, kind, theme) {
  if (kind === 'cinema') {
    for (let index=0; index<5; index++) {
      const size = 780 - index * 105;
      shape(frame,'렌즈 링 ' + (index+1),850-size/2,720-size/2,size,size,index%2 ? theme.panel : theme.graphic,{circle:true});
    }
    shape(frame,'투사광',771,643,158,158,theme.accent,{circle:true});
    for (let index=0; index<5; index++) shape(frame,'필름 타공 ' + (index+1),1002,467+index*100,25,32,theme.ink,{radius:7,opacity:.5});
    return;
  }
  if (kind === 'recruit') {
    for (let index=0; index<6; index++) {
      const y=505+index*83;
      shape(frame,'교차 경로 ' + (index+1),690-index*28,y,550,52,index%2 ? theme.graphic : theme.accent,{radius:26});
    }
    shape(frame,'교차점',783,664,211,211,theme.background,{circle:true});
    shape(frame,'중심점',818,699,141,141,theme.accent,{circle:true});
    return;
  }
  for (let index=0; index<5; index++) {
    shape(frame,'조립 블록 ' + (index+1),603+index*85,948-index*82,72,85+index*82,index%2 ? theme.accent : theme.graphic,{radius:14});
  }
  shape(frame,'출발점',568,1065,446,7,theme.accent,{radius:3});
}

async function loadFonts() {
  const fonts = await figma.listAvailableFontsAsync();
  const font = ['Noto Sans KR','Malgun Gothic','Inter']
    .map(family => fonts.find(item => item.fontName.family === family && item.fontName.style === 'Regular')?.fontName)
    .find(Boolean);
  if (!font) throw new Error('Figma에서 Noto Sans KR 또는 Inter Regular를 사용할 수 있어야 합니다.');
  const bold = fonts.find(item => item.fontName.family === font.family && item.fontName.style === 'Bold')?.fontName || font;
  await Promise.all([figma.loadFontAsync(font),figma.loadFontAsync(bold)]);
  return { font,bold };
}

async function createCards(page, draft, pos) {
  const {font,bold} = await loadFonts();
  const inferred = draft.title.includes('영화') || draft.title.includes('필름') ? 'cinema' : draft.title.includes('모집') ? 'recruit' : 'workshop';
  const kind = Object.hasOwn(themes,draft.theme) ? draft.theme : inferred;
  const theme = {...themes[kind]};
  if (draft.color && /^#[0-9a-f]{6}$/i.test(draft.color)) {
    const rgb = draft.color.slice(1).match(/../g).map(part => Number.parseInt(part,16));
    const muted = factor => '#' + rgb.map(value=>Math.round(value*factor).toString(16).padStart(2,'0')).join('');
    Object.assign(theme,{background:'#17201F',ink:'#FFFFFF',accent:'#FFFFFF',graphic:draft.color,panel:muted(.42)});
  }
  const x = pos?.x ?? page.children.reduce((right,node) => Math.max(right,node.x + node.width + 100),0);
  const y = pos?.y ?? 0;
  const name = draft.title.replaceAll('\n',' ');
  const frames = [];
  try {
    const cover = slide(page,'표지 / ' + name,x,y,theme);
    frames.push(cover);
    illustration(cover,kind,theme);
    label(cover,bold,'분류',theme.category,34,theme.accent,82,84);
    shape(cover,'상단 구분선',82,152,916,2,theme.ink,{opacity:.35});
    label(cover,bold,'제목',draft.title,126,theme.ink,76,206,920,345);
    label(cover,font,'캠페인 문구',draft.teaser || theme.line,38,theme.ink,82,590,480,255);
    shape(cover,'행사 정보 배경',66,1120,948,156,theme.panel,{radius:24});
    label(cover,bold,'행사 일시',draft.date || '일정 확인 중',41,theme.ink,98,1140,850,65);
    label(cover,font,'행사 장소',draft.place || '장소 확인 중',31,theme.ink,100,1205,850,52);

    const details = slide(page,'참여 안내 / ' + name,x + 1160,y,theme);
    frames.push(details);
    label(details,bold,'행사 제목',name,34,theme.accent,82,84,916,62);
    shape(details,'상단 구분선',82,152,916,2,theme.ink,{opacity:.35});
    label(details,bold,'제목','참여 안내',98,theme.ink,76,203,920,130);
    const facts = [['일시',draft.date],['장소',draft.place],['신청 마감',draft.deadline],['대상',draft.audience],['담당',draft.department]].filter(([,value])=>value).slice(0,4);
    facts.forEach(([key,value],index) => {
      const at = 391 + index * 146;
      label(details,bold,key,key,31,theme.accent,82,at,220,55);
      label(details,font,key + ' 값',value,43,theme.ink,300,at-8,693,110);
      shape(details,key + ' 구분선',82,at+112,916,2,theme.ink,{opacity:.23});
    });
    if (draft.action) {
      const usesDarkText = draft.color || kind === 'recruit' || kind === 'cinema';
      const fill = kind === 'recruit' ? theme.ink : theme.accent;
      const text = usesDarkText ? theme.background : '#FFFFFF';
      shape(details,'참여 방법 배경',82,1109,916,145,fill,{radius:24});
      label(details,bold,'신청 방법',draft.action,42,text,114,1154,847,78);
    }
    if (draft.id) for (const frame of frames) frame.setPluginData('campushub-id',draft.id);

    if (pos) return frames;
    if (figma.currentPage.id === page.id) {
      page.selection = frames;
      figma.viewport.scrollAndZoomIntoView(frames);
    }
  } catch (error) {
    frames.forEach(frame => frame.remove());
    throw error;
  }
}

async function createExamples(page) {
  const seedY = page.children.reduce((bottom,node) => Math.max(bottom,node.y + node.height + 100),0);
  const frames = [];
  for (const [index,draft] of examples.entries()) {
    const existing = page.children.filter(node => node.getPluginData('campushub-id') === draft.id);
    frames.push(...(existing.length ? existing : await createCards(page,draft,{x:0,y:seedY+index*1470})));
  }
  page.selection = frames;
  figma.viewport.scrollAndZoomIntoView(frames);
}

figma.ui.onmessage = async message => {
  if (busy) return;
  busy = true;
  try {
    if (message.type === 'import') {
      const draft = validate(JSON.parse(message.source));
      await createCards(figma.currentPage,draft.version === 2 ? draft : {...draft,date:draft.details.join('\n')});
      figma.closePlugin('편집 가능한 카드뉴스를 추가했습니다.');
    }
    if (message.type === 'connect') {
      const page = figma.currentPage;
      if (!page.name.startsWith('CampusHub 테스트')) {
        throw new Error('새 테스트 파일에서 페이지 이름을 CampusHub 테스트로 지정한 뒤 연결해주세요.');
      }
      if (typeof message.origin !== 'string' || !/^(https:\/\/[a-z0-9.-]+(?::\d+)?|http:\/\/(localhost|127\.0\.0\.1):3109)$/i.test(message.origin)) {
        throw new Error('CampusHub 연결 주소를 확인해주세요.');
      }
      origin = message.origin;
      const result = await bridge('connect',{code:message.code});
      token = result.token;
      targetPage = page;
      figma.ui.postMessage({ connected:true, status:'연결 완료. CampusHub에서 카드 초안을 보내세요.' });
    }
    if (message.type === 'examples') {
      const page = figma.currentPage;
      if (!page.name.startsWith('CampusHub 테스트')) {
        throw new Error('테스트 파일에서 페이지 이름을 CampusHub 테스트로 지정해주세요.');
      }
      await createExamples(page);
      figma.closePlugin('예시 3종, 총 6장을 만들었습니다.');
    }
    if (message.type === 'poll' && token) {
      const { draft } = await bridge('poll');
      if (!draft) return;
      if (!finished.has(draft.id)) {
        try {
          if (targetPage.removed) throw new Error('테스트 페이지가 삭제되었습니다.');
          await createCards(targetPage,draft);
          finished.set(draft.id,'created');
        } catch (error) {
          finished.set(draft.id,'failed');
          figma.ui.postMessage({ error:error.message });
        }
      }
      await bridge(finished.get(draft.id),{jobId:draft.id});
      if (finished.get(draft.id) === 'created') {
        figma.ui.postMessage({ status:'카드뉴스가 생성됐어요. 캔버스의 레이어를 편집할 수 있습니다.' });
      }
    }
  } catch (error) {
    figma.ui.postMessage({ error: error.message });
  } finally {
    busy = false;
  }
};
