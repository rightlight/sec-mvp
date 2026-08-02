# 보안 검토 (M4)

검토일: 2026-07-16 · 대상: 로컬 MVP (M0~M4) · 검토 방식: 코드 정적 확인 + 자동 테스트

## 1. 저장 데이터 암호화 (AES-GCM)

- **알고리즘**: AES-GCM 256, Web Crypto API (`crypto.subtle`).
- **암호화 대상**: 자유서술 원문만 — `noticeText`, `reframeInputs[]`, `seedText`,
  `sourceSeedText`, `seedReviewText`, `weeklyReflectionText`, `nextWeekSeedText`,
  `coachMessages.text`.
- **평문 유지**: 단계·상태·시각·ID 등 구조화 필드 (복원·조회에 필요, 원문 아님).
- **저장 형식**: `enc:v1:<iv>:<ciphertext>` (IV는 메시지마다 무작위 12바이트).
- **적용 위치**: repository 경계 (`src/db/repositories/*`). 화면 코드는 평문만 다루며
  암호화를 우회할 수 있는 직접 Dexie 접근이 화면 코드에 없음을 확인했다.
- **마이그레이션**: 접두사 없는 값은 M0~M3 평문으로 간주해 읽고, 다음 저장 시 암호화된다.
- **검증**: `tests/crypto.test.ts` — 왕복 보존, at-rest 암호문(Dexie 직접 조회 시 원문 미노출),
  IV 무작위성, 평문 통과, 구조화 필드 평문 유지.

### 키 관리

- 최초 실행 시 256비트 무작위 키 생성 → `meta` 테이블에 원본 바이트로 저장,
  런타임에는 non-extractable `CryptoKey`로 임포트해 사용.
- **전체 삭제 = 암호학적 소거**: wipe는 DB 자체를 삭제하므로 키도 함께 사라진다.

### 위협 모델과 한계 (정직하게 기록)

- **막는 것**: 다른 출처(origin)의 스크립트, IndexedDB 파일의 단순 복사·백업 유출로부터
  원문 노출. 개발자 도구로 DB를 열어봐도 원문이 보이지 않는다.
- **못 막는 것**: 같은 출처에서 실행되는 코드(즉 이 앱 자체가 오염된 경우)와
  기기 전체를 장악한 공격자. 키가 데이터와 같은 DB에 있기 때문이다.
  사용자 비밀번호 기반 키 유도(PBKDF2)는 참여자 부담(비밀번호 분실=기록 소실) 때문에
  이번 단계에서 채택하지 않았다. → 연구자 판단 필요 시 M5 전 재논의.

## 2. CSP (Content-Security-Policy)

- 프로덕션 빌드의 `index.html`에 메타 태그로 주입 (`vite.config.ts`의 `cspPlugin`).
- `default-src 'self'` — 외부 출처 전면 차단. 스크립트에 `unsafe-inline`/`unsafe-eval` 없음.
- `style-src 'unsafe-inline'` 허용: 프로토타입 이전분의 인라인 style 속성 때문.
  스크립트 실행과 무관하므로 위험도 낮음. (개선 여지로 기록)
- dev 서버에는 미적용 (HMR 웹소켓 필요). 배포물 기준으로만 보장.
- 참고: 메타 태그 CSP는 `frame-ancestors`를 지원하지 않는다. 클릭재킹 방어가 필요하면
  배포 서버(Vercel 등)에서 응답 헤더로 추가할 것.

## 3. 외부 리소스 제거 (시스템 폰트)

- Google Fonts `<link>` 제거 완료. 폰트 스택은 기기 설치 폰트 → 시스템 한글 폰트 순으로 대체
  (`Gowun Batang → Nanum Myeongjo → Batang → serif`, `IBM Plex Sans KR → Apple SD Gothic Neo → Malgun Gothic`).
- 빌드 산출물 검사: `dist/index.html`·`manifest`에 외부 origin 없음.
  JS 번들 내 URL은 라이브러리 오류 메시지 문자열(react.dev 등)로, 네트워크 요청이 아님.
- 유일한 외부 연결: 일요일 세션의 임시 안내 영상 **임베드**(youtube-nocookie.com,
  CSP `frame-src`로 이 출처만 허용) + 예비용 새 탭 링크. 사생활 보호 모드라 재생 전에는
  쿠키를 심지 않지만, **광고 여부는 영상의 수익화 설정에 달려 있어 임베드로 보장할 수 없다.**
  무광고 보장이 필요하면 확정 영상을 자체 호스팅(mp4 정적 파일)으로 전환한다 — 그 경우
  frame-src 허용도 제거할 수 있어 보안상으로도 더 좋다.

## 4. 기타 점검 항목 (마스터 프롬프트 §9)

| 항목 | 상태 |
|---|---|
| `innerHTML`/`dangerouslySetInnerHTML` 사용 | 없음 (grep 확인, React 이스케이프에 의존) |
| 사용자 입력 렌더링 | 전부 JSX 텍스트 노드 → 자동 이스케이프 |
| API 키·비밀 | 없음. `.env.example`만 존재, `.env`는 `.gitignore` |
| 서버 전송 | 코드 경로 없음. 지표는 `outbox` 적재만 |
| 원문의 outbox 유입 | `ResearchSessionMetric` 타입에 자유서술 필드 없음 |
| 모달 접근성 | `role=dialog`, `aria-modal`, ESC, 포커스 복귀 |
| 참조 원본(`/mnt/project`) | 수정 없음 |

## 4-1. 동의·수집 경로 (추가 검토)

- 동의 화면이 세션 진입을 게이트하며, 가명 ID는 동의 시점에 `crypto.randomUUID()`로 생성된다.
  신원 정보(이름·이메일)는 어떤 저장소에도 없다.
- 연구 제출용 내보내기(`buildResearchExport`)는 원문 필드를 **구조적으로 제외**한다
  (필드를 지우는 것이 아니라 애초에 담지 않음). 자동 테스트가 평문·암호문 모두 미포함을 검증한다.
- 본인 보관용 내보내기는 복호화 원문을 담는다. 참여자 열람권 보장 목적이며,
  파일명·안내문·파일 내 note로 "제출용 아님"을 3중 표시한다. 참여자가 이 파일을 타인에게
  전송하는 것까지 앱이 막을 수는 없다 — 동의서·안내 교육으로 보완할 사항.
- 전체 삭제는 동의 기록·가명 ID까지 지운다 (철회의 로컬 절차).

## 4-2. M5 서버 전송 (Supabase)

- 전송 대상은 outbox의 구조화 지표뿐이며, 원문이 실릴 코드 경로가 없다(자동 테스트로 확인).
- CSP `connect-src`에 `https://*.supabase.co`만 추가. anon key는 공개 가능 값이고
  실제 접근 통제는 RLS(`supabase/migration.sql`): 익명 계정은 자기 행만 insert/delete/select.
- 멱등성: `client_request_id` UNIQUE + 중복 무시 upsert → 재시도에도 서버 중복 없음.
- 철회: 전체 삭제 시 서버의 내 행 삭제 → 익명 세션 종료 → 로컬 소거 순.
  서버 삭제 실패 시 사용자에게 알리고 연구자 문의를 안내한다.

## 5. 남은 보안 과제 (M5 이전)

1. ~~배포 서버 응답 헤더~~ → **해결(M4 후속)**: `vercel.json`이 `frame-ancestors 'none'`, HSTS, nosniff, Referrer-Policy, Permissions-Policy를 응답 헤더로 추가한다. 배포 후 실측 확인 필요 (DEPLOY.md 체크리스트).
2. 폴백 문구·철회 안내문 IRB 승인본 반영.
3. Firebase 도입 시 CSP `connect-src` 최소 추가 및 이 문서 갱신.
4. (선택) 인라인 style 속성 정리 후 `style-src 'unsafe-inline'` 제거.
