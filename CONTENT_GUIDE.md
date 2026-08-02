# 문구 수정 안내 (비개발자용)

앱에 보이는 모든 한국어 문구는 아래 파일들에 들어 있습니다.
텍스트 편집기(메모장, 또는 VS Code 권장)로 열어 **한국어 부분만** 바꾸고 저장하면 됩니다.

## 1. 어디에 무엇이 있나

### 연구자 승인이 필요한 문구 (가장 자주 바꿀 것)

| 문구 | 파일 | 비고 |
|---|---|---|
| 코치 폴백 문구 — B1 3개, 일요일 1개 | `src/content/fallbacks.json` | 승인 후 `"version"`을 `fallback-v0.2`처럼 올리고 `"status"`를 `APPROVED`로 변경 |
| 연습 장면 (안전망) | `src/content/B1.json` → `notice.fallbackScene` | |
| "어제의 씨앗" 기본값 (첫 사용 시) | `src/content/B1.json` → `defaultSeed` | |
| 철회·전체 삭제 안내문 (IRB) | `src/screens/SettingsScreen.tsx` 상단 `WITHDRAWAL_NOTE = "…"` | 따옴표 안만 수정 |
| 유튜브 주소 | `src/content/mediaConfig.ts` → `TEMP_YOUTUBE_VIDEO_ID` | 확정 영상 주소로 교체 |
| **연구 동의 문구 전체** | `src/content/consent.ts` | IRB 승인본으로 교체 후 `CONSENT_VERSION`을 올리고 `CONSENT_STATUS`를 `APPROVED`로 |

### 화면 문구

| 화면 | 파일 |
|---|---|
| B1 전체 (홈·호흡·관찰·렌즈·적용·코치·씨앗·완료·안전망 모달) | `src/screens/b1/B1Session.tsx` |
| 일요일 전체 (인트로·요가 안내문·되새김·기록 선택·패턴·씨앗·완료) | `src/screens/sunday/SundaySession.tsx` |
| 첫 화면(런처) 버튼·설명 | `src/app/App.tsx` |
| 내 정보·설정 화면 | `src/screens/SettingsScreen.tsx` |
| 홈 화면 설치 시 앱 이름 | `vite.config.ts` 안 `manifest`의 `name`, `short_name` |

## 2. 수정 규칙 (이것만 지키면 안전합니다)

1. **한국어 글자만 바꾸세요.** 그 주변의 기호 — `"따옴표"`, `{중괄호}`, `<태그>`, 쉼표 — 는
   코드의 뼈대이므로 지우거나 추가하면 화면이 깨집니다.
2. **JSON 파일**(`.json`)에서는:
   - 문구 안에 따옴표를 쓰려면 `\"이렇게\"` 로 적습니다.
   - 줄바꿈은 `\n` 으로 적습니다. 실제 엔터를 치면 안 됩니다.
3. **TSX 파일**(`.tsx`)에서 `<br />`는 줄바꿈, `{" "}`는 띄어쓰기입니다. 그대로 두세요.
4. 학생 개인정보 보호 관련 문구(별칭·이니셜 안내)는 연구 윤리와 연결되어 있으니
   삭제하지 말고 표현만 다듬어 주세요.

## 3. 바꾼 뒤 확인 절차

```bash
npm run dev      # 브라우저에서 바뀐 문구 눈으로 확인
npm test         # 자동 테스트
npm run build    # 최종 점검
vercel           # (배포해 둔 경우) 재배포 — 이 한 줄이면 끝
```

## 4. `npm test`가 빨갛게 실패하면

고장이 아닙니다. 일부 문구는 자동 테스트가 "이 문구가 화면에 있는가"를 검사하고 있어서,
문구를 바꾸면 테스트가 **문구가 바뀌었다고 알려주는 것**입니다.

테스트와 연결된 대표 문구 (바꾸면 `tests/` 폴더의 같은 문구도 함께 바꿔야 함):

- 폴백 문구의 일부 표현: "중요한 시작", "어떤 경험이나 습관", "씨앗으로 남기고", "이번 주에도"
  → `tests/fallbackCoach.test.ts`, `tests/b1Session.test.tsx`, `tests/sundaySession.test.tsx`
- 버튼 이름: "세션 시작하기", "오늘은 건너뛸게요", "렌즈 꺼내기", "씨앗 심기",
  "시작하기", "건너뛰기", "적었어요 →", "다음 →", "한 주 닫기", "보내기"
  → `tests/b1Session.test.tsx`, `tests/sundaySession.test.tsx`
- 빈 상태 문구: "이번 주에 완료된 평일 기록이 아직 없어요."
  → `tests/sundaySession.test.tsx`
- 동의 화면: "연구 참여 동의", "동의하고 시작하기" → `tests/consentAndExport.test.tsx`
- 연습 장면 문구를 바꾸면: `tests/b1Session.test.tsx`의 "발표 순서가 다가오자" 부분

대응 방법 두 가지:
- **직접**: 실패 메시지에 나온 테스트 파일을 열어, 옛 문구를 새 문구로 똑같이 바꿉니다.
- **맡기기**: 바꾼 문구 목록을 다음 세션에서 알려주시면 테스트까지 함께 정리하겠습니다.

## 5. 바꾸면 안 되는 것

- `src/content/` 밖의 원본 참조 문서(연구 패키지)는 수정하지 않습니다.
- 필드 이름(`"defaultSeed"`, `"fallbackScene"`, `noticeText` 등 영어 키)은 코드가
  그 이름으로 찾아 쓰므로 바꾸면 동작이 멈춥니다. **콜론 오른쪽의 한국어 값만** 바꿉니다.
