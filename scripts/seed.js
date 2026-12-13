import { randomBytes } from 'node:crypto';
import { mkdirSync,writeFileSync } from 'node:fs';
import { openDatabase,transaction } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { now } from '../src/service.js';
export async function seed(db,{password=randomBytes(12).toString('base64url')}={}) {
  if(db.prepare('SELECT COUNT(*) n FROM users').get().n)throw Error('이미 데이터가 있습니다. 기존 DB를 보존하기 위해 초기화를 중단했습니다.');
  const passwordHash=await hashPassword(password);
  const offset=(days,hour=18)=>{const d=new Date();d.setUTCDate(d.getUTCDate()+days);d.setUTCHours(hour-9,0,0,0);return d.toISOString();};
  const day=d=>offset(d).slice(0,10);
  transaction(db,()=>{
    const departments=[
      ['기획국','사업 계획과 부서별 실행 일정','#655bd5'],
      ['학생복지국','복지 프로그램과 이용 지원','#34866b'],
      ['문화예술국','문화행사 아이디어와 운영','#b1662d'],
      ['홍보국','게시물 초안과 디자인 검토','#a65386'],
      ['대외협력국','외부 협업과 협조 공문','#2e7592'],
      ['사무국','예산 편성, 회계·사업보고','#617346'],
      ['소통운영국','민원 접수와 진행 기록','#5063a5'],
      ['정책국','정책 제안과 후속 협의','#96564e'],
    ];
    const insertDept=db.prepare('INSERT INTO departments(name,description,color) VALUES(?,?,?)');
    departments.forEach(x=>insertDept.run(...x));
    const users=[['admin@campushub.test','운영 관리자','admin',null],['planning@campushub.test','기획국장','manager',1],['member@campushub.test','기획국원','member',1],['student@campushub.test','테스트 학우','student',null],['pr@campushub.test','홍보국장','manager',4],['pr-member@campushub.test','홍보국원','member',4]];
    const insertUser=db.prepare('INSERT INTO users(email,name,password_hash,role,department_id,created_at) VALUES(?,?,?,?,?,?)');
    users.forEach(([email,name,role,dept])=>insertUser.run(email,name,passwordHash,role,dept,now()));
    const directors = [
      ['welfare',2], ['culture',3], ['partnership',5], ['office',6], ['communication',7], ['policy',8],
    ];
    for (const [account, dept] of directors) {
      insertUser.run(account+'@campushub.test', departments[dept-1][0]+'장', passwordHash, 'manager', dept, now());
    }
    const executives = [['president','총학생회장'], ['vice','부총학생회장'], ['chair','중앙집행위원장']];
    for (const [office, name] of executives) {
      const user = insertUser.run(office+'@campushub.test', name, passwordHash, 'admin', null, now());
      db.prepare('INSERT INTO executive_offices VALUES(?,?)').run(user.lastInsertRowid, office);
    }
    const events=[
      [1,'우리의 다음을 만드는, 신입국원 모집','새로운 아이디어와 함께할 동료를 기다립니다. 행사 기획부터 운영까지, 학생회의 다음 장을 함께 만들어주세요.','모집','학생회실',20,offset(7),offset(12),'open'],
      [3,'잠깐의 쉼, 캠퍼스 필름 나이트','기말고사 뒤의 저녁, 함께 영화를 보고 이야기를 나누는 시간. 간단한 간식과 편안한 자리를 준비했습니다.','행사','학생회관 소극장',40,offset(4),offset(6),'open'],
      [1,'작은 아이디어가 행사가 되는 시간','행사 기획의 첫 단계부터 실제 운영 체크리스트까지 함께 만들어보는 실습형 워크숍입니다.','교육','공학 8호관 세미나실',15,offset(3),offset(5),'open'],
      [2,'함께 걷는 캠퍼스 클린 워크','점심시간의 짧은 산책을 조금 더 의미 있게. 캠퍼스를 함께 걸으며 주변을 정리하는 봉사 활동입니다.','봉사','구정문 광장',30,offset(8),offset(10),'draft'],
      [1,'행사 운영 기초 워크숍 · 출석 시연','승인된 신청의 출석을 확인할 수 있는 시연용 진행 중 행사입니다.','교육','학생회실',12,offset(-3),offset(-1),'closed']
    ];
    const insertEvent=db.prepare('INSERT INTO events(department_id,title,description,category,location,capacity,deadline,starts_at,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,1,?)');
    events.forEach(x=>insertEvent.run(...x,now()));
    const tasks=[
      [1,3,'신입국원 면접 공통 질문 정리','지원자별 질문을 공통 질문과 분리하고, 면접 진행 순서를 정리합니다.','high','progress',day(1)],
      [1,2,'신입생 OT 운영안 1차 검토','일정과 공간 동선을 확인하고, 운영 인력 배치를 검토해주세요.','urgent','review',day(2)],
      [1,3,'12월 행사 예산 초안 작성','품목별 수량과 단가, 예비비를 정리해주세요.','normal','todo',day(3)],
      [1,3,'기획국 주간회의 안건 취합','이번 주 진행 상황과 다음 주 의사결정 사항을 정리합니다.','normal','todo',day(4)],
      [1,2,'종강 행사 회고 기록','좋았던 점과 개선할 점을 다음 행사 기획에 반영합니다.','normal','done',day(-1)],
      [4,6,'신입국원 모집 카드뉴스 제작','모집 일정과 지원 방법을 포함한 카드뉴스 초안을 준비합니다.','high','progress',day(2)],
      [4,5,'SNS 주간 게시 일정 확정','게시물 검수와 업로드 일정을 확인합니다.','normal','todo',day(3)]
    ];
    const insertTask=db.prepare('INSERT INTO tasks(department_id,assignee_id,title,description,priority,status,due_date,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)');
    tasks.forEach(x=>insertTask.run(...x,now(),now()));
    db.prepare("INSERT INTO applications(event_id,user_id,note,status,created_at,updated_at) VALUES(1,4,'행사 기획과 운영을 직접 경험해보고 싶습니다.','pending',?,?)").run(now(),now());
    db.prepare("INSERT INTO applications(event_id,user_id,note,status,created_at,updated_at) VALUES(5,4,'출석 확인 시연을 위한 참가 신청입니다.','approved',?,?)").run(now(),now());
    db.prepare("INSERT INTO audit_logs(actor_id,department_id,action,entity_type,entity_id,detail,created_at) VALUES(1,1,'workspace.ready','event',1,'CampusHub 워크스페이스 준비 완료',?)").run(now());
    const insertRecord = db.prepare('INSERT INTO council_records(kind,department_id,title,data,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)');
    const examples = [
      ['plan',1,'캠퍼스 교류 워크숍',{purpose:'서로 다른 전공의 학우가 팀을 이뤄 활동한다.',audience:'재학생 30명',schedule:'토요일 오후, 학생공간',program:'팀 배정, 소그룹 활동, 결과 공유',budget:'활동 도구 30세트 준비',risk:'참여 정원 확인 및 통로 확보'},'review'],
      ['letter',5,'공용 공간 이용 협조',{recipient:'학생공간 운영팀',reference:'시설 담당',request:'워크숍 운영을 위한 공간 사용 가능 시간 확인',due:'행사 일주일 전까지 회신',attachments:'행사 개요 1부'},'draft'],
      ['idea',3,'점심시간 문화 프로그램',{audience:'점심시간 이용 학우',venue:'학생 라운지',constraints:'운영진 4명, 45분',concept:''},'draft'],
      ['budget',6,'교류 워크숍 운영 예산',{period:'12월',purpose:'참여 활동과 안전 운영 준비',lines:[{label:'운영 지원금',direction:'income',quantity:1,unitPrice:250000,actual:250000,receipt:'예시 R-01'},{label:'활동 도구',direction:'expense',quantity:30,unitPrice:5000,actual:140000,receipt:'예시 E-01'},{label:'현장 안내물',direction:'expense',quantity:10,unitPrice:2000,actual:18000,receipt:'예시 E-02'}]},'draft'],
      ['report',6,'학기말 참여 프로그램 결과',{period:'12월, 학생공간',purpose:'학우 간 교류',results:'소그룹 활동을 2회 운영하고 피드백을 수집했다.',settlement:'공용 물품을 활용해 준비비를 줄였다.',followup:'다음 운영부터 회차별 정원을 적용한다.'},'draft'],
      ['complaint',7,'학습 공간 이용시간 문의',{category:'시설·이용',body:'시험 기간 저녁에 이용할 수 있는 공용 공간이 더 있으면 좋겠습니다.',owner:'',next:'',safeTitle:'',summary:''},'new'],
      ['complaint',7,'분리수거 안내 문의',{category:'생활환경',body:'분리수거 표시가 잘 보이면 좋겠습니다.',owner:'소통운영국',next:'안내판 교체 일정 확인 완료',safeTitle:'분리수거 안내 개선',summary:'이용 안내 문구를 정리하고 교체 일정을 확인했습니다.'},'resolved'],
      ['policy',8,'공용 학습 공간 이용 개선',{problem:'학습 공간별 이용 시간이 흩어져 있다.',evidence:'시간 안내 게시 위치와 학생 의견을 검토한다.',proposal:'이용 시간을 하나의 안내 페이지로 모은다.',stakeholders:'시설 담당 부서와 협의',metric:'안내가 등록된 공간 수'},'draft'],
      ['welfare',2,'우산 대여 프로그램',{eligibility:'재학생',quantity:'20개로 시범 운영',process:'대여 기록 후 3일 내 반납',schedule:'우천 기간',evaluation:'반납률과 재이용 요청을 확인한다.'},'draft'],
      ['post',4,'캠퍼스 교류 워크숍 모집',{date:'토요일 14시',place:'학생공간',audience:'재학생 30명',action:'CampusHub 행사 페이지에서 신청',caption:''},'draft'],
    ];
    const findDirector = db.prepare("SELECT id FROM users WHERE role='manager' AND department_id=?");
    for (const [kind,dept,title,data,status] of examples) {
      insertRecord.run(kind,dept,title,JSON.stringify(data),status,findDirector.get(dept).id,now(),now());
    }
  });
  return {password,accounts:db.prepare('SELECT email,name,role FROM users').all()};
}
if(process.argv[1]?.endsWith('seed.js')) {
  const db=openDatabase();
  try {
    const result=await seed(db,{password:process.env.SEED_PASSWORD||randomBytes(12).toString('base64url')});
    mkdirSync('.local',{recursive:true});
    writeFileSync('.local/accounts.json',JSON.stringify(result,null,2));
    console.log('예시 데이터와 역할별 계정을 생성했습니다. 로그인 정보: .local/accounts.json (Git 제외)');
  }finally{db.close();}
}
