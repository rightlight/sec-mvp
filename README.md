# SEC 21일 모바일 개입 — 연구용 MVP (첫 실행: M0~M3)

한국 초등교사 사회정서역량(SEC) 21일 개입 연구를 위한 **로컬 전용** PWA입니다.
이 버전은 **B1 평일 세션 + 일요일 주간 회고**만 포함하며, 어떤 데이터도 서버로 전송하지 않습니다.

## 실행 방법 (비개발자용)

1. [Node.js LTS](https://nodejs.org/ko)를 설치합니다 (18 이상).
2. 이 폴더에서 터미널을 열고 아래 두 줄을 차례로 입력합니다.

```bash
npm install
npm run dev
```

3. 터미널에 표시되는 주소(보통 `http://localhost:5173`)를 브라우저로 엽니다.
4. 휴대폰 화면 크기로 보려면: 브라우저에서 F12 → 기기 툴바(휴대폰 아이콘)를 켭니다.

### 검사 명령

```bash
npm run lint   # 코드 검사
npm test       # 자동 테스트 (60개)
npm run build  # 프로덕션 빌드 + PWA(서비스워커) 생성
```

## 배포 (Vercel 미리보기)

휴대폰 실기기 확인용 HTTPS 주소 발급 절차와 배포 후 체크리스트는 **`DEPLOY.md`** 를 따라 주세요.
터미널 3줄(`npm i -g vercel` → `vercel login` → `vercel`)이면 끝납니다.

## 직접 확인하는 순서 (12_HANDOFF_CHECKLIST 요약)

1. 첫 화면(런처)에서 **B1 세션** 진입 → 호흡 3회 또는 "오늘은 건너뛸게요"
2. 관찰 화면: 빈 입력이면 다음 버튼 비활성 확인
3. "오늘은 교실 관찰이 어려웠어요" → 모달 → "그래도 연습 장면으로" → 연습 장면 표시 확인
4. 렌즈 화면에서 손전등 데모(드래그) 확인 → 적용 입력 → 코치
5. 코치: 첫 문구 자동 표시, 답장하면 다음 문구(최대 3회), 이후 입력 비활성 확인
6. 씨앗 입력 → "씨앗 심기" → 완료 화면
7. **중간에 새로고침** → 같은 단계·입력이 복원되는지 확인
8. 일요일 세션 진입 → 인트로에 방금 심은 씨앗 표시 확인
9. 영상 열기(임시 유튜브)/건너뛰기 → 되새김 → **기록 선택**(B1 기록 카드, 최대 3개) → 패턴(코치 문구 1회) → 다음 주 씨앗(필수) → 완료
10. **내 정보·설정** → 로컬 데이터 전체 삭제 → 새로고침 후 기록이 없는지 확인

## 연구 동의와 데이터 수집 (파일럿 수동 경로)

- 첫 실행 시 **연구 참여 동의 화면**이 세션 진입을 게이트합니다. 동의 시점에 무작위 가명 ID가
  생성되어 이후 모든 지표에 찍힙니다 (동의 문구는 임시본 — `src/content/consent.ts`에서 IRB 승인본으로 교체)
- **내 정보·설정**에서 두 가지 내보내기:
  - 연구 제출용: 가명 ID + 구조화 지표만 (자유서술 원문 미포함 — 자동 테스트로 보장)
  - 본인 보관용: 복호화된 전체 기록 (참여자 열람권, 제출용 아님)
- 서버 자동 수집(M5·Supabase): `.env`에 연결 값을 넣으면 완료 시 구조화 지표가 자동 전송되고,
  전체 삭제 시 서버의 내 지표도 함께 삭제됩니다. 설정 전까지는 완전한 로컬 전용 모드 + 수동 내보내기로 동작합니다 (`SUPABASE_SETUP.md`)

## M4에서 추가된 것 (로컬 보안)

- 자유서술 원문(관찰·씨앗·회고·코치 대화)은 **AES-GCM으로 암호화되어** IndexedDB에 저장됩니다
  (자세한 내용과 한계: `SECURITY.md`)
- 프로덕션 빌드에 **CSP** 메타 태그 주입 (외부 출처 전면 차단)
- **외부 Google Fonts 제거** → 시스템 폰트 대체
- 전체 삭제는 암호화 키까지 지우므로 암호학적 소거가 됩니다

## 이 버전에서 하지 않는 것 (마스터 프롬프트 §9)

- Firebase / 서버 전송 / 로그인 / 푸시 알림
- 실제 Anthropic API 호출 (코치는 승인 전 임시 고정 문구, `coach_mode=fallback`)
- A2 세션 및 전체 21일 콘텐츠
- 오프라인 미디어 캐시 (임시 YouTube 링크는 온라인 재생)

## 데이터 정책

- 관찰·씨앗·회고·코치 대화 원문: **이 기기의 IndexedDB에만 저장** (`sec-mvp` 데이터베이스)
- 구조화 지표: `outbox` 테이블에 적재만 하며 전송하지 않음
- 전체 삭제: 런처 → 내 정보·설정 → 로컬 데이터 전체 삭제 (복원 불가)

## 폴더 구조

```
src/
  app/            런처·엔트리
  screens/b1      B1 평일 세션 화면 (프로토타입 이전본)
  screens/sunday  일요일 주간 회고 화면
  screens/SettingsScreen.tsx  내 정보·설정(전체 삭제)
  session-engine/ 단계 엔진 (순수 함수)
  modules/        attune(호흡)·interactions(손전등)·coach(폴백)
  db/             Dexie 스키마 + 저장소
  research/       구조화 지표 outbox
  content/        B1.json · Sunday1.json · fallbacks.json (승인 전 임시)
tests/            vitest + testing-library (31 tests)
```

## 문구 수정

앱의 모든 문구 위치와 안전한 수정 방법은 **`CONTENT_GUIDE.md`** 를 참고하세요.

## 교체 지점 (연구자 확인 필요)

- `src/content/mediaConfig.ts` — 임시 YouTube URL (`https://www.youtube.com/`)을 확정 영상으로 교체
- `src/content/fallbacks.json` — `status: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL` 문구 승인/교체
- `src/content/consent.ts` + `SettingsScreen.tsx`의 `WITHDRAWAL_NOTE` — IRB 승인 문구로 교체 (추천 초안: `CONSENT_DRAFT.md`)
- (완료) Google Fonts 제거·CSP·AES-GCM — M4 반영, `SECURITY.md` 참조


## SAWB 관찰세션 (M6a)

- 런처 → "SAWB · 한 사람, 오늘의 관찰"로 진입.
- 흐름: 별칭 입력 → 정렬(호흡) → 관찰 → 다시보기(가설) → 코치(임시 폴백, 최대 3회) → 완료.
- 별칭·관찰·가설은 이 기기(IndexedDB)에 AES-GCM 암호화 저장. 서버에는 구조화 지표만 전송.
- 완료 정의: '세션 마치기' 버튼 시점 (연구자 검토 항목 — DECISIONS_LOG 참조).
