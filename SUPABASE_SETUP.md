# Supabase 설정 안내 (M5 · 비개발자용)

회원가입은 완료하셨으니, 남은 것은 아래 4단계입니다 (약 10분).

## 1. 프로젝트 만들기

supabase.com 대시보드 → **New project**
- Organization: 본인 것 선택
- Name: `sec-study` (자유)
- Database Password: 생성 버튼으로 만들고 **안전한 곳에 보관** (앱에는 쓰지 않지만 관리에 필요)
- Region: **Northeast Asia (Seoul)** 선택
- Create new project → 1~2분 대기

## 2. 익명 인증 켜기

왼쪽 메뉴 **Authentication → Sign In / Up** →  Anonymous sign-ins **사용(Enable)** 으로 전환 → Save
(참여자 기기마다 이름 없는 임의 계정이 만들어지는 기능입니다. 가명 등록의 기술적 실체)

## 3. 지표 테이블 만들기

왼쪽 메뉴 **SQL Editor** → New query → 프로젝트 폴더의 `supabase/migration.sql` 내용을
전부 복사해 붙여넣기 → **Run**. "Success"가 나오면 끝.
(이 SQL은 지표 테이블과 접근 규칙(RLS)을 만듭니다: 참여자는 자기 행만 넣고 지울 수 있고,
전체 열람은 이 대시보드에 로그인한 연구자만 가능합니다)

## 4. 연결 값 2줄 전달

**Project Settings(톱니바퀴) → API** 에서:
- Project URL (예: `https://xxxx.supabase.co`)
- `anon` `public` 키 (긴 문자열)

이 2줄을 저에게 주시면 제가 `.env` 반영·최종 점검을 안내드립니다.
직접 하실 경우: 프로젝트 폴더에 `.env` 파일을 만들고

```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=(anon 키)
```

저장 → `npm run build` → `vercel` 재배포. (Vercel 대시보드를 쓰는 경우:
Project → Settings → Environment Variables에 같은 2줄을 넣고 Redeploy)

## 동작 확인 (Emulator 대체 검증)

1. 배포 주소에서 동의 → B1 세션 1개 완료
2. Supabase 대시보드 → **Table Editor → session_metrics** → 행 1개가 보이면 성공
   (payload 안에 작성 글이 없는 것도 함께 확인 — 구조화 지표만 있어야 정상)
3. 앱의 내 정보·설정 → 전체 삭제 → Table Editor 새로고침 → 해당 가명 ID 행이
   사라졌으면 철회 서버 처리까지 성공

## 알아두실 것

- `.env`와 anon 키는 비밀번호가 아니라 "프로젝트 주소"입니다. 실제 보안은 3번의 RLS가
  담당합니다. 그래도 `.env`는 커밋하지 않는 규칙을 유지합니다.
- 값이 없거나 오프라인이면 앱은 지금처럼 **완전한 로컬 전용 모드**로 동작합니다
  (전송 실패 시 지표는 기기 outbox에 남아 다음 접속 때 자동 재시도, 중복 없이).
- 무료 프로젝트는 7일간 아무 접속이 없으면 일시정지됩니다. 파일럿 기간에는 참여자
  접속으로 유지되지만, 연구 공백기에는 대시보드에 한 번씩 들어와 주세요.

## M6b · 코치 Edge Function 배포 (비개발자용)

1. SQL Editor에서 `supabase/migration_m6b.sql` 내용을 붙여넣고 실행 (1회).
2. 터미널에서 (Supabase CLI 로그인 상태):
   ```
   supabase functions deploy coach-respond
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-... ANTHROPIC_MODEL_ID=claude-sonnet-4-6
   ```
3. 확인: 앱에서 세션을 완료하며 코치 대화 → 응답이 폴백 고정 문구가 아니면 AI 연결 성공.
   Anthropic 키를 설정하지 않으면 앱은 자동으로 고정 폴백으로 동작한다 (오류 아님).
4. 모델 교체는 `ANTHROPIC_MODEL_ID` 시크릿만 변경 (파일럿 전 고정 — 정책).

## M7 · 푸시 알림 설정 (비개발자용)

1. SQL Editor에서 `supabase/migration_m7.sql` 실행 (1회).
2. VAPID 키 생성 (터미널): `npx web-push generate-vapid-keys`
   - Public Key → Vercel 환경변수 `VITE_VAPID_PUBLIC_KEY`에 저장 후 재배포
   - 두 키 모두 Supabase 시크릿으로:
     ```
     supabase functions deploy send-push
     supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:연구자이메일
     ```
3. 스케줄 등록: Dashboard → Integrations → Cron(pg_cron) 활성화 후 SQL Editor에서:
   ```sql
   select cron.schedule('send-push-30min', '*/30 * * * *',
     $$ select net.http_post(
          url := 'https://<프로젝트ref>.supabase.co/functions/v1/send-push',
          headers := jsonb_build_object('Authorization', 'Bearer <SERVICE_ROLE_KEY>')
        ) $$);
   ```
   (pg_net 확장도 함께 활성화 필요. <프로젝트ref>·<SERVICE_ROLE_KEY>는 Dashboard → Settings에서 확인)
4. 확인: 앱 설정에서 "알림 켜기" → 권한 허용 → 설정 시각 30분 창 안에 알림 도착.
   iPhone은 홈 화면에 설치(PWA)한 상태에서만 알림이 동작합니다 (iOS 16.4+).
