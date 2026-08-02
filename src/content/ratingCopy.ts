/**
 * 세션 직후 초단축 평가 문항 — 상태: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL.
 * 응답은 1~5 숫자만 서버로 전송되며(문항 텍스트·자유 입력 없음), 건너뛰기 가능.
 * 문항 확정 시 ratingVersion을 올려 지표에서 버전이 구분되게 한다.
 */
export const RATING_COPY_STATUS = "TEMPORARY_REQUIRES_RESEARCHER_APPROVAL";
export const RATING_VERSION = "rating-v0.1-draft";

export const dailyRating = {
  question: "오늘 세션이 나에게 도움이 되었나요?",
  low: "전혀",
  high: "매우",
  skip: "건너뛰기"
} as const;

export const weeklyRating = {
  intro: "이번 주를 짧게 돌아볼게요. (선택 사항, 각 1~5)",
  items: [
    "이번 주, 학생을 바라보는 나의 시선이 조금 넓어졌다",
    "이번 주, 내 감정을 알아차리는 순간이 있었다",
    "이번 주 전반의 소진감은 어느 정도였나요? (1 낮음 – 5 높음)"
  ],
  skip: "건너뛰기"
} as const;
