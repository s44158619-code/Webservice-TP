# CampusHub

학생회가 행사 모집부터 지원자 관리, 부서 업무까지 한곳에서 이어갈 수 있는 웹서비스입니다. 학우는 행사를 탐색하고 신청 상태를 확인하며, 학생회 구성원은 역할과 소속 부서에 따라 필요한 기능에만 접근합니다.

## 포트폴리오 요약

| 항목 | 내용 |
| --- | --- |
| 프로젝트 | 학생회 모집·부서 업무 통합 웹서비스 CampusHub |
| 개발 기간 | 2026년 2학기 웹서비스설계 Term Project |
| 주요 기술 | Node.js 24, `node:sqlite`, Vanilla HTML·CSS·JavaScript, Node.js Test Runner |
| 담당 범위 | 요구사항과 역할별 업무 흐름 정의, 데이터·권한 규칙 설계, JCloud 배포, Google Forms·Notion·Figma 연동 검증, 모바일 화면과 예외 흐름 확인 |
| 결과 | 역할별 학생회 워크스페이스, 2단계 국원 가입 승인, 행사·업무·민원·문서 관리, 공개 HTTPS 배포 |
| 검증 | 자동 테스트 70건 통과(권한·상태 규칙 32건 포함), 공개 상태 API에서 앱·DB 정상 응답 확인 |

- [실행 중인 CampusHub](https://campushub-202212953.tailf5edbc.ts.net/)
- [배포 상태 확인](https://campushub-202212953.tailf5edbc.ts.net/api/health)
- [구현 및 검증 보고서](docs/report.pdf)
- [시연 영상 대본](docs/demo-timeline.md)

### 본인 기여와 개발 보조 도구

요구사항의 우선순위와 화면별 사용자 흐름을 정하고, 학생회 역할·소속 부서·상태에 따른 권한 규칙을 검토했습니다. JCloud 인스턴스와 공개 HTTPS 경로를 구성하고, 역할별 계정으로 모바일·데스크톱 시나리오와 Google Forms·Notion·Figma 테스트 연동을 확인했습니다. 오류가 발견되면 재현 조건과 기대 결과를 정리해 수정 후 자동 테스트와 실제 화면에서 다시 검증했습니다.

OpenAI Codex는 서버·UI 구현, 자동 테스트 작성과 문서 정리를 보조했습니다. 최종 요구사항 선택, 배포 환경 구성, 외부 서비스 연결, 테스트 시나리오 실행과 결과 확인은 직접 수행했습니다. 구체적인 작업 구분은 [구현 및 검증 보고서](docs/report.pdf)의 `본인 기여와 AI·외부 자료 활용` 절에 기록했습니다.

학기 말 추가 작업(권한·상태 규칙 테스트 확장, 요청 오류 테스트, 오류 코드 문서, API 표 보강)은 Claude(Anthropic)를 활용해 진행했으며, 모든 변경은 `npm test` 전체 통과를 확인한 뒤 커밋했습니다.

## 핵심 사용자 흐름

- 학우: 회원가입/로그인 → 행사 탐색 → 참가 신청 → 승인 상태 확인 → 필요 시 신청 취소
- 부서장: 행사 초안 작성 → 모집 시작 → 지원자 승인/미선발 → 모집 마감 → 출석 확인 → 행사 완료
- 부서원: 배정된 업무 확인 → 진행 시작 → 검토 요청
- 부서장/관리자: 업무 등록 및 배정 → 검토 반려 또는 완료 승인
- 총관리자: 전체 부서 조회와 사용자 역할/소속 변경

상태 변경은 서버에서 로그인, 역할, 소속 부서, 현재 상태, 데이터 버전을 순서대로 검증합니다. 여러 데이터를 함께 변경하는 취소 처리와 활동 기록은 트랜잭션으로 묶었습니다.

## 기술 구성

- 화면: Vanilla HTML, CSS, JavaScript (빌드 단계 없음)
- 서버: Node.js 24 내장 HTTP 서버
- 데이터베이스: Node.js 내장 SQLite (`node:sqlite`)
- 인증: scrypt 비밀번호 해시, 무작위 세션 토큰, HttpOnly/SameSite 쿠키
- 테스트: Node.js 내장 Test Runner

외부 패키지가 없어 `npm install` 없이 실행할 수 있습니다.

## 로컬 실행

Node.js 24.11 이상이 필요합니다.

```bash
cp .env.example .env
# .env의 SEED_PASSWORD를 8자 이상의 테스트 비밀번호로 변경
npm run seed
npm start
```

브라우저에서 `http://127.0.0.1:3000`에 접속합니다. 최초 시드가 생성한 역할별 이메일과 공통 비밀번호는 Git에서 제외되는 `.local/accounts.json`에서 확인할 수 있습니다.

이미 `data/campushub.sqlite`가 있다면 시드 명령은 기존 데이터를 보호하기 위해 중단됩니다. 새로 시작할 때는 기존 DB를 별도 보관한 뒤 실행하세요.

## 국별 운영 워크스페이스

집행부 3인(총학생회장·부총학생회장·중앙집행위원장)은 8개 국의 기록을 열고 검토 요청을 승인하거나 수정을 요청할 수 있습니다. 국장은 소속 국의 기록을 작성합니다. 기존 행사 모집과 업무 보드는 워크스페이스에서 사용할 수 있습니다.

| 담당 | 도구 | 산출물 또는 상태 |
| --- | --- | --- |
| 기획국 | 사업 기획안 | Word, 집행부 검토 |
| 대외협력국 | 협조 공문 | 수신·참조, 협조 요청, 회신 안내, 붙임 순서의 미리보기와 Word |
| 문화예술국 | 행사 아이디어 | 참여형·공연형·전시형 제안 |
| 사무국 | 예산·회계 및 사업보고 | 수량×단가, 수입·지출, 증빙 참조, Word·CSV |
| 소통운영국 | 민원 트래커 | 신규 → 처리 중 → 처리 완료, 공유용 Notion CSV |
| 정책국 | 정책 제안 | 근거·협의·시범 운영, 성과 지표 현재값과 목표값 차이, Word |
| 학생복지국 | 복지 프로그램 | 지원 조건·초과 신청 대응, 예상 신청과 지원 가능 인원 비교, Word |
| 홍보국 | 홍보 스튜디오 | 모집 안내·일정 리마인드 문구, Figma 카드 |

집행부는 검토 대기 기록을 승인하거나 국장에게 돌려보내며 의견을 남길 수 있습니다. 국장은 소속 부서의 기록에서 검토 의견을 다시 확인합니다.

초기 버전 DB가 이미 있다면 새 예시 환경에 별도 파일 경로를 지정하세요. PowerShell 예시입니다.

```powershell
$env:DATABASE_PATH = './data/council-demo.sqlite'
$env:PORT = '3108'
$env:PUBLIC_ORIGIN = 'http://127.0.0.1:3108'
npm run seed
npm start
```

### 외부 도구 연결

- **Google Forms**는 별도 테스트 폼의 제목·내용·분류 문항을 사용합니다. JCloud HTTPS 주소를 준비한 뒤 `FORMS_ID`와 24자 이상 무작위 `FORMS_WEBHOOK_SECRET`을 서버에 설정합니다. 폼에 [Apps Script](integrations/google-forms.gs)를 추가하고, 스크립트 속성의 `CAMPUSHUB_ORIGIN`에 JCloud 접속 주소를, `CAMPUSHUB_FORMS_SECRET`에 같은 연결 키를 넣습니다. `installCampusHubTrigger`를 한 번 실행하고 허용된 테스트 응답자로 제출하세요. 소통운영국의 **새 접수 확인**으로 목록을 갱신할 수 있습니다. 반복 전송은 응답 ID로 중복 방지합니다.
- **Notion**은 비공개 테스트 DB에 `공유용 제목`(제목)과 `공유용 요약`(텍스트) 두 속성을 만들고, 페이지 생성 권한이 있는 Notion 내부 통합을 해당 DB에 연결합니다. 서버에 `NOTION_TOKEN`과 `NOTION_DATA_SOURCE_ID`를 함께 설정하면, 이후 두 공유 항목을 채워 **처리 완료**하는 건을 자동으로 전송합니다. 접수 원문, 담당 부서, 접수 번호는 API 전송에 포함되지 않습니다. 기존 처리 완료 건은 소급 전송하지 않습니다. 권한 등으로 요청이 거절되면 원인을 해결하고 CampusHub에서 다시 보낼 수 있습니다. 전송 여부가 불확실하면 중복 방지를 위해 먼저 테스트 DB를 확인하세요. **Notion용 CSV**도 별도로 사용할 수 있습니다.
- **Figma**는 새 테스트 Design 파일과 개발 플러그인을 사용합니다. Figma에서 새 개발 플러그인을 생성한 후 발급된 ID를 [manifest 템플릿](integrations/figma/manifest.template.json)에 넣고 같은 폴더에 `manifest.json`으로 저장합니다. 이 파일을 Development의 Import plugin from manifest로 선택하세요. 홍보 스튜디오에서 저장한 JSON을 플러그인으로 불러오면 제목·일정·참여 안내·장식이 편집 가능한 레이어로 만들어집니다. Figma에서 Noto Sans KR Regular를 사용할 수 있어야 합니다.

## 테스트

### 민원 접수와 Notion 전송 로컬 시연

`npm run demo:complaints`를 실행하고 `http://127.0.0.1:3111/`에서 `communication@campushub.test` / `CampusDemo!2026`으로 로그인합니다. **합성 응답 접수**로 예시를 만든 뒤 담당 부서, 조치 결과, 공유용 제목과 요약을 저장하고 **처리 시작 → 처리 완료**로 이동합니다. **모의 수신함**에서 Notion API용으로 전달된 제목과 요약을 확인할 수 있습니다. 시연은 전용 SQLite 파일과 루프백 서버를 쓰며 실제 Google Forms·Notion으로 데이터를 전송하지 않습니다.

### Figma 테스트 파일에서 카드 바로 생성

Figma 데스크톱의 전용 테스트 Design 파일에서 페이지 이름을 `CampusHub 테스트`로 지정합니다. Figma가 생성한 개발 플러그인 manifest의 ID를 이 저장소의 manifest 템플릿에 적용해 불러온 뒤, 그 페이지에서 실행합니다.

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '3109'
$env:PUBLIC_ORIGIN = 'http://127.0.0.1:3109'
$env:FIGMA_PREVIEW = 'true'
$env:DATABASE_PATH = './data/council-preview.sqlite'
npm start
```

홍보국장으로 로그인 후 **홍보 스튜디오 → 새로 작성**에서 모집 중인 행사를 고르거나 직접 내용을 채웁니다. PNG·JPEG·WebP 레퍼런스의 색상을 추출하고 레퍼런스 메모에서 레이아웃을 제안합니다. 포인트 색상, 레이아웃, 표지 한 줄을 바꾼 뒤 두 장의 초안을 미리 볼 수 있습니다. 이미지는 브라우저 안에서만 분석하며 초안에는 선택한 색상과 텍스트만 저장합니다.

HTTPS에서 사용하려면 `PUBLIC_ORIGIN`을 실제 접속 주소로, `FIGMA_PREVIEW=true`로, `FIGMA_PLUGIN_ID`를 등록한 개발 플러그인의 숫자 ID로 설정합니다. **Figma 플러그인 ZIP**을 내려받아 압축을 풀고 Figma 데스크톱에서 `manifest.json`을 불러옵니다. **연결 코드 만들기**에서 발급한 코드를 **CampusHub Card Studio**에 입력한 뒤, 웹에서 **Figma로 카드 2장 보내기**를 누릅니다. 표지와 참여 안내가 각각 편집 가능한 프레임으로 만들어집니다. 플러그인을 연결할 수 없는 환경에서는 **Figma 카드 데이터 저장**과 플러그인의 JSON 가져오기를 사용할 수 있습니다.

위 PowerShell 예시는 루프백용입니다. JCloud에서는 등록한 공개 HTTPS 주소를 사용합니다. 카드 생성 결과는 앱에서 확인할 수 있고, 같은 연결에서 같은 행사를 다시 골라도 편집 중인 카드에 덮어쓰지 않습니다.

### 자동 테스트

```bash
npm test
```

테스트는 메모리 DB를 사용하며 행사 중복 신청, 타 부서 접근, 정원 초과 승인, 업무 상태 권한, 동시 수정 충돌을 검증합니다.

권한·상태 규칙만 빠르게 확인하려면 다음을 실행합니다.

```bash
npm run test:rules
```

`tests/rules.test.js`는 서비스 계층의 규칙 하나당 테스트 하나를 두어, 로그인 필요(401), 권한 없음(403), 대상 없음(404), 상태 충돌(409), 입력 오류(422)를 각각 확인합니다. 상태 코드별 의미는 [API 오류 응답 정리](docs/error-codes.md)에 있습니다.

## 환경변수

| 이름 | 설명 | 예시 |
| --- | --- | --- |
| `HOST` | 서버 바인딩 주소 | 로컬 `127.0.0.1`, JCloud `0.0.0.0` |
| `PORT` | 서비스 포트 | `3000` |
| `DATABASE_PATH` | SQLite 파일 경로 | `./data/campushub.sqlite` |
| `PUBLIC_ORIGIN` | 브라우저가 접속할 공개 Origin | `https://example.jcloud.ac.kr` |
| `COOKIE_SECURE` | HTTPS에서만 쿠키를 보낼지 여부 | JCloud HTTPS 사용 시 `true` |
| `SEED_PASSWORD` | 역할별 테스트 계정의 공통 비밀번호 | 실제 값은 `.env`에만 저장 |

## JCloud 배포

과제 평가용 [CampusHub 공개 HTTPS 주소](https://campushub-202212953.tailf5edbc.ts.net/)는 Ubuntu 24.04 JCloud 인스턴스에서 실행됩니다. 이 배포는 systemd로 앱을 시작하고, Tailscale Funnel이 공개 HTTPS를 VM의 `127.0.0.1:3000`에 연결합니다. [배포 상태](https://campushub-202212953.tailf5edbc.ts.net/api/health)에서 API와 DB 응답을 확인할 수 있습니다.

1. GitHub 저장소를 JCloud 서버에 clone합니다.
2. Node.js 24.11 이상을 준비합니다.
3. `.env.example`을 `.env`로 복사합니다. 같은 VM에서 HTTPS 프록시를 실행할 때는 `HOST=127.0.0.1`, `PORT=3000`, 실제 공개 주소인 `PUBLIC_ORIGIN`, `COOKIE_SECURE=true` 및 시드용 테스트 비밀번호를 설정합니다.
4. 처음 한 번 `npm run seed`를 실행합니다.
5. `npm start`로 실행한 뒤 JCloud의 서비스/포트 공개 설정과 HTTPS 프록시를 연결합니다.
6. 다른 기기에서 공개 주소로 접속해 로그인, 행사 신청, 지원 승인, 업무 상태 변경까지 확인합니다.

프로세스 매니저를 사용하는 경우 시작 명령은 `npm start`입니다. 실제 `.env`, DB 파일, `.local/accounts.json`은 저장소에 커밋하지 않습니다.

## 역할별 테스트 계정

로그인하면 역할별 운영 현황이 열립니다. 국원은 배정 업무를 시작하고 자기 국의 초안을 작성할 수 있습니다. 국장은 부서 업무·행사·지원자·가입 신청을 관리하고 문서 검토를 요청합니다. 집행부는 여러 국의 검토와 최종 가입 승인을 처리하며, 일반 관리자는 계정 권한과 전체 업무·행사·활동 기록을 확인합니다.

휴대폰에서는 상단 메뉴 버튼으로 기능을 열고, 업무 보드는 단계별 탭으로 봅니다. 상단 또는 사이드바에서 라이트·다크 모드를 변경할 수 있습니다. 처음에는 시스템 설정을 따르고 이후 선택은 브라우저에 저장됩니다.

시연 환경에서 소통운영국장으로 로그인하면 **민원 관리 → 합성 응답 접수**에서 예시를 받을 수 있습니다. 담당 국과 처리 결과를 입력하고 처리 완료하면 공유용 제목과 요약을 **모의 수신함**에서 확인할 수 있습니다. 실연동을 설정한 배포에서는 같은 화면에서 Google Forms 수신과 Notion 공유 설정 상태를 확인합니다.

시드가 아래 15개 테스트 계정을 생성합니다. 로그인 아이디는 이메일입니다. 로컬 시연용 공통 비밀번호는 **`CampusDemo!2026`**입니다. 새 DB에서 시드를 실행하기 전에 `.env`의 `SEED_PASSWORD`를 이 값으로 설정하세요. JCloud 시연 계정은 배포 환경의 `SEED_PASSWORD`를 사용합니다.

| 역할 | 이메일 |
| --- | --- |
| 총관리자 | `admin@campushub.test` |
| 기획국장 | `planning@campushub.test` |
| 기획국원 | `member@campushub.test` |
| 일반 학우 | `student@campushub.test` |
| 홍보국장 | `pr@campushub.test` |
| 홍보국원 | `pr-member@campushub.test` |
| 총학생회장 | `president@campushub.test` |
| 부총학생회장 | `vice@campushub.test` |
| 중앙집행위원장 | `chair@campushub.test` |
| 대외협력국장 | `partnership@campushub.test` |
| 문화예술국장 | `culture@campushub.test` |
| 사무국장 | `office@campushub.test` |
| 소통운영국장 | `communication@campushub.test` |
| 정책국장 | `policy@campushub.test` |
| 학생복지국장 | `welfare@campushub.test` |

JCloud 테스트 비밀번호는 LMS 제출란에서 확인할 수 있습니다. [구현 및 검증 보고서](docs/report.pdf)와 [시연 영상 대본](docs/demo-timeline.md)을 참조하세요.

### 국원 가입 시연

1. 첫 화면에서 **국원 가입**을 누르고 새 이메일로 지원할 국을 선택합니다. 기존 학우는 로그인 후 메뉴의 **국원 가입**에서 현재 계정으로 신청할 수 있습니다.
2. 지원한 국의 국장 계정으로 로그인해서 **국원 가입 심사**에서 **국장 승인**을 누릅니다. 기획국을 골랐다면 `planning@campushub.test`를 사용합니다.
3. 총학생회장, 부총학생회장, 중앙집행위원장 계정 중 하나로 로그인해서 **국원 가입 심사**에서 **최종 승인**을 누릅니다.
4. 신청한 이메일과 비밀번호로 로그인하면 지원한 국의 워크스페이스가 열립니다. 최종 승인 전까지 신규 신청자의 로그인은 대기 상태로 표시되고, 기존 학우는 학우 권한으로 활동할 수 있습니다. 반려된 신청은 다시 제출할 수 있습니다.

## 주요 API

| 기능 | 메서드와 경로 | 권한 |
| --- | --- | --- |
| 로그인 | `POST /api/auth/login` | 공개 |
| 국원 가입 신청 | `POST /api/auth/register-member` | 비로그인 방문자 또는 학우 |
| 국원 가입 신청 조회 | `GET /api/member-requests` | 신청 학우, 해당 국장, 집행부 |
| 국원 가입 승인·반려 | `PATCH /api/member-requests/:id` | 해당 국장 1차 심사, 집행부 3인 중 1명 최종 심사 |
| 행사 조회 | `GET /api/events` | 공개, 초안은 담당 관리자만 |
| 행사 생성 | `POST /api/events` | 부서장/관리자 |
| 행사 수정 | `PUT /api/events/:id` | 담당 부서장/관리자, 시작 전 행사만 |
| 행사 초안 삭제 | `DELETE /api/events/:id` | 담당 부서장/관리자, 초안만 |
| 행사 상태 변경 | `PATCH /api/events/:id/status` | 담당 부서장/관리자 |
| 행사 신청 | `POST /api/events/:id/applications` | 로그인 사용자 |
| 지원자 조회 | `GET /api/events/:id/applications` | 담당 부서장/관리자 |
| 내 신청 조회 | `GET /api/applications/mine` | 로그인 사용자 |
| 지원자 처리 | `PATCH /api/applications/:id` | 담당 부서장/관리자, 신청 취소는 본인 |
| 업무 조회 | `GET /api/tasks` | 학생회 구성원 |
| 업무 등록·수정 | `POST /api/tasks`, `PUT /api/tasks/:id` | 담당 부서장/관리자 |
| 업무 상태 변경 | `PATCH /api/tasks/:id/status` | 담당자 및 부서장/관리자 |
| 업무 삭제 | `DELETE /api/tasks/:id` | 담당 부서장/관리자, 시작 전 업무만 |
| 변경 기록 | `GET /api/activity` | 학생회 구성원, 소속 부서 범위 |
| 권한 변경 | `PUT /api/users/:id/role` | 총관리자 |

## 알려진 제한사항

- 단일 JCloud 인스턴스와 SQLite 파일을 기준으로 설계했습니다. 여러 서버 인스턴스로 확장할 때는 공유 DB로 전환해야 합니다.
- 이메일 인증과 비밀번호 재설정은 과제 핵심 범위에서 제외했습니다.
- 파일 첨부, 외부 알림, 캘린더 연동은 후속 확장 기능입니다.
