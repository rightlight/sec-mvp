# 결정 기록 (앱 저장소)

참조 패키지(07_DECISIONS.yaml)는 읽기 전용이므로, 이후 결정은 이 파일에 기록한다.

## D-001 · 2026-07 · 백엔드를 Firebase에서 Supabase로 전환

- 결정: M5~M7 백엔드를 Supabase(Postgres, 서울 리전)로 한다.
- 근거: ① 지표가 처음부터 SQL 테이블이라 연구 분석(R·SPSS·CSV)에 직접 연결됨
  ② Edge Functions가 무료 티어에 포함되어 M6 Claude 중계에 카드 등록이 불필요
  ③ 패키지에 Firebase 선택의 기술적 근거가 기록되어 있지 않았음 (소유권 항목에 이름만 존재)
- 트레이드오프(수용): M7 푸시는 FCM 대신 표준 Web Push(VAPID) 직접 구현,
  무료 프로젝트는 7일 미사용 시 일시정지(연구 공백기에 유의)
- 마일스톤 대응: M5 = 익명 등록·지표 테이블·RLS·철회 삭제 / M6 = Edge Function 중계 /
  M7 = Web Push
- 승인: 연구자 (채팅, "supabase 전환")

## 2026-08-01 · M6a — SAWB 관찰세션 통합

- **D-2026-08-01-01 (정정 가능 채택)**: 자유서술(notice_text, coach_transcript)의 서버 저장 제외.
  서버에는 구조화 사용추적 지표만 전송. 정정 시 IRB 변경심의 → 재동의 → consentVersion 상향 필수.
  상세: docs/DECISION_D-2026-08-01_자유서술_서버저장_제외.yaml
- SAWB 세션은 프로토타입 충실 이전: 씨앗 단계 없음 → 완료 정의 = '세션 마치기' 시점.
  평일 표준(씨앗 저장 시점)과의 차이는 **연구자 검토 대상**.
- 인트로 안내 문구 수정(연구자 승인): "이 앱 안에만 머뭅니다" → "이 기기 안에만 저장됩니다".
  M6b(실제 AI 코치)에서 일시 전송 고지 문구 추가 필요.
- 학생 별칭(studentAlias)은 자유입력·학생 관련 → AES-GCM 암호화 저장, 서버 전송 금지 (테스트 검증).
- SAWB 기록은 일요일 주간 회고 목록에서 **잠정 제외** (씨앗 없음). 개인 내보내기에는 포함.
- SAWB 폴백 문구 3종 추가 — 상태: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL.
- 프로토타입의 클라이언트 직접 Anthropic 호출·Google Fonts 로드는 이전하지 않음 (정책 준수).

## 2026-08-01 · M6b — Edge Function 코치 프록시

- 클라이언트→Supabase Edge Function(coach-respond)→Anthropic 경로만 사용. 키는 서버 시크릿에만.
- 서버 측 상한: 평일·SAWB 3회/일, 일요일 1회/일, 참여자 전체 100회 (coach_usage, service role 전용).
- Anthropic 요청에 pseudoId·학교명·연락처·기기정보 미포함 (C등급 경유: 당일 최소 컨텍스트 + 최근 5개).
- 프록시는 요청·응답 원문을 로그에 남기지 않음 (본문 console.log 금지 — index.ts 주석 참조).
- 실패·미설정 시 승인된 고정 폴백 전환 (coach_mode=fallback). env 미설정 = 완전 로컬 모드 유지.
- coach_mode·modelId·promptVersion은 로컬 대화 메시지의 mode 메타에서 산정해 지표로 전송.
- 시스템 프롬프트 3종(coach-v0.1-draft): SAWB·일요일은 프로토타입 원문 기반, 평일은 명세서 V장 기반.
  상태: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL — 파일럿 전 연구자 검수 필수.
- 철회 시 coach_usage 내 행도 함께 삭제 (RLS delete_own 정책).
- 대기 중 입력창은 활성 유지, 전송 버튼만 잠금 (디바운스·저장은 화면 상태와 분리).

## 2026-08-01 · IRB 문서 정비

- 앱 동의 문안 consent-v0.2 → v0.3 (상태: TEMPORARY 유지). 추가: AI 코치 일시 전송 고지(C등급),
  학생 별칭·제3자 보호 안내, 수집 항목 갱신(coachMode·modelId·promptVersion), SAWB 절차 반영.
- IRB 제출용 문서 패키지 v2 초안 작성 (docs/IRB_문서패키지_v2_초안.docx):
  설명문 + 항목별 동의서 + 부록 A(수집 항목 표 — 코드 스키마 1:1) + 부록 B(3등급·보호조치·정정 절차)
  + 부록 C(철회 절차). [대괄호] 항목은 연구책임자 기입, 승인 시 앱·문서 버전을 v1.0으로 동시 상향.
- 미해결 확인 필요: 앱 내 동의(전자적 동의)로 서면 동의를 갈음할 수 있는지 기관 IRB 확인.

## 2026-08-01 · M7 — 푸시 알림

- 결정: 발송 시각 = 기본값 자동 적용(아침 07:30, 저녁 20:00) + 설정에서 허용 목록 내 변경
  (아침 07:00/07:30/08:00, 저녁 19:00/20:00/21:00). 동의 시점에 기본값이 프로필에 기록됨.
- 종류: 평일 아침(씨앗)·저녁(세션), 일요일(회고, 아침 시각대) 각 1회. 토요일·재알림 없음.
- 프라이버시: 서버 발송 payload에는 kind만. 잠금화면 문구는 SW의 고정 사전에서만 표시
  (payload 텍스트 무시 — 테스트로 사전 동기화·무원문 검증). 씨앗 전문은 앱 내 배너로만.
- 발송 로그: session_metrics에 event_type=push_sent(서버), 열람은 push_event(클라이언트 outbox).
- outbox 런타임 봉인 신설(outboxSchemas.ts, Zod strict): 문서 부록 A·B의 기술과 코드 일치화.
  ※ 기존에는 타입+테스트 검증만 있었음 — 이번에 런타임 강제로 승격.
- 철회 시 push_subscriptions 행 삭제 포함.
- 문구 상태: 아침은 명세 확정문, 저녁·일요일 문구는 TEMPORARY_REQUIRES_RESEARCHER_APPROVAL.

## 2026-08-01 · 확장 지표 채택 (권장안)

- 채택: 단계별 체류시간(4버킷), 중도 이탈 지점(별도 이벤트, 어제 이전 미완료만 1회),
  입력 글자 수(내용 아님), 시작 시각대(4구간 범주), 세션 직후 1문항 평가(1~5, 건너뛰기 가능),
  일요일 주간 3문항(1~5, 건너뛰기 가능).
- 별도 이벤트 방식(session_rating, session_abandoned)으로 기존 session_metric 스키마 호환 유지.
- 평가 문항 문구: rating-v0.1-draft — TEMPORARY_REQUIRES_RESEARCHER_APPROVAL.
- 동의 문안 v0.3 → v0.4 (확장 수집 항목 고지 추가).
- 알려진 한계(문서화): 단계 체류시간은 단일 실행 내 측정 — 새로고침으로 이어간 세션은 부분 측정(optional 필드).
- 전체 수집 여부 리스트 v3 작성 (docs/) — IRB 부록 A 개정의 원본. 부록 A v3 개정은 후속 작업.
