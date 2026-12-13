export const tools = {
  plan: { department: '기획국', title: '기획안', hint: '사업 목적, 일정, 역할, 예산을 Word 문서로 정리합니다.', fields: [['purpose','추진 배경과 목적'],['audience','대상 및 규모'],['schedule','일정 및 장소'],['program','세부 운영 및 역할'],['budget','예산 및 산출 근거'],['risk','안전·예외 대응']] },
  letter: { department: '대외협력국', title: '협조 공문', hint: '수신처와 요청 기한을 담은 공문을 작성합니다.', fields: [['recipient','수신'],['reference','참조'],['request','협조 요청 사항'],['due','회신 기한 및 방법'],['attachments','붙임']] },
  idea: { department: '문화예술국', title: '행사 아이디어', hint: '같은 조건에서 참여형·공연형·전시형을 비교합니다.', fields: [['audience','대상'],['venue','장소 또는 환경'],['constraints','예산·인원·운영 조건'],['concept','선택한 운영 아이디어']] },
  budget: { department: '사무국', title: '예산·회계', hint: '수량과 단가로 예산을 짜고 수입·지출과 증빙을 정리합니다.', fields: [['period','대상 기간'],['purpose','예산 편성 목적']] },
  report: { department: '사무국', title: '사업보고서', hint: '실행 결과와 개선점을 담은 Word 보고서를 만듭니다.', fields: [['period','사업 기간 및 장소'],['purpose','목적과 대상'],['results','추진 내용 및 성과'],['settlement','예산 및 집행 요약'],['followup','평가 및 개선 사항']] },
  complaint: { department: '소통운영국', title: '민원 트래커', hint: '접수 원문을 내부에서 처리하고 검토한 요약을 공유합니다.', fields: [['category','분류'],['body','내부 접수 내용'],['owner','담당 부서'],['next','다음 확인일 또는 조치'],['safeTitle','공유용 제목'],['summary','공유용 요약']] },
  policy: { department: '정책국', title: '정책 제안', hint: '문제와 근거, 협의 대상, 확인 지표를 관리합니다.', fields: [['problem','현황과 문제'],['evidence','근거 및 검토 자료'],['proposal','개선 제안'],['stakeholders','협의 대상 및 다음 단계'],['metric','확인할 성과 지표']] },
  welfare: { department: '학생복지국', title: '복지 프로그램', hint: '지원 대상, 신청 조건, 공급 범위와 결과를 관리합니다.', fields: [['eligibility','지원 대상 및 조건'],['quantity','운영 수량·지원 규모'],['process','신청 및 이용 방법'],['schedule','운영 기간'],['evaluation','이용 결과 및 개선점']] },
  post: { department: '홍보국', title: '홍보 스튜디오', hint: '행사 정보로 게시 문구와 Figma 카드 초안을 만듭니다.', fields: [['date','일시'],['place','장소'],['audience','대상'],['action','신청·참여 방법'],['caption','게시 문구']] },
};

export const offices = { president: '총학생회장', vice: '부총학생회장', chair: '중앙집행위원장' };
export const documentKinds = ['plan', 'letter', 'budget', 'report', 'policy', 'welfare'];
export const statusNames = { draft: '작성 중', review: '검토 대기', done: '승인 완료', new: '신규 접수', assigned: '처리 중', resolved: '처리 완료' };

export function budgetTotals(lines) {
  return lines.reduce((total, line) => {
    const planned = line.quantity * line.unitPrice;
    if (line.direction === 'income') {
      total.income += line.actual;
      total.plannedIncome += planned;
    } else {
      total.expense += line.actual;
      total.plannedExpense += planned;
    }
    return total;
  }, { plannedIncome: 0, plannedExpense: 0, income: 0, expense: 0 });
}

export function eventIdeas(title, { audience, venue, constraints }) {
  const participants = audience || '참여 희망 학우';
  const space = venue || '확정할 행사 공간';
  const limits = constraints || '예산, 운영 인력, 참여 규모';
  return [
    { title:'참여형 · 주제 체험 부스', body:title + '에 온 ' + participants + '가 짧은 체험을 순환하며 결과물을 하나씩 만듭니다.',
      flow:'접수 → 소그룹 체험 → 결과 공유', setup:space + '의 대기 위치와 회차별 정원', metric:'회차별 참여 인원과 평균 대기 시간',
      limits },
    { title:'공연형 · 오픈 스테이지', body:participants + '가 짧은 공연을 관람하고 공개 무대에 참여하는 ' + title + '입니다.',
      flow:'출연 확인 → 리허설 → 공연 → 공개 무대', setup:space + '의 음향 허용 시간과 관객 출입 동선', metric:'공연 참여 팀 수와 예정 시간 준수율',
      limits },
    { title:'전시형 · 캠퍼스 갤러리', body:participants + '의 작품이나 제안을 모아 ' + title + '의 상설 전시로 구성합니다.',
      flow:'작품 모집 → 설치 → 자유 관람 → 작품 반환', setup:space + '의 설치 허가와 작품 보관 장소', metric:'출품 수와 관람객 의견 수',
      limits },
  ];
}

export function postDraft(title, data) {
  const details = [['일시', data.date], ['장소', data.place], ['대상', data.audience], ['참여', data.action]];
  return [title + '에 함께할 분을 기다립니다.', ...details.map(([label, value]) => label + '  ' + (value || '확정 후 안내'))].join('\n');
}
