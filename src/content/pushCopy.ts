/**
 * M7 푸시 고정 문구 — 상태: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL.
 * 아침 문구는 명세 III장의 확정 문구, 저녁·일요일 문구는 임시(연구자 검수 필요).
 *
 * 잠금화면·알림센터에는 아래 고정 문구만 노출된다. 씨앗·자유서술은
 * 푸시 payload에 실리지 않으며(서버는 kind만 전송), 씨앗 전문은 앱을 연 뒤
 * 로컬 IndexedDB에서만 표시된다.
 *
 * 주의: public/push-sw.js의 문구 사전은 이 파일의 사본이다(서비스워커는
 * 모듈 import 불가). 문구 변경 시 두 곳을 함께 수정하고 테스트가 일치를 검증한다.
 */
export const PUSH_COPY_STATUS = "TEMPORARY_REQUIRES_RESEARCHER_APPROVAL";

export const pushCopy = {
  morning: {
    title: "🌱 어제 심은 씨앗이 도착했어요",
    body: "앱을 열어 오늘의 씨앗을 확인해 보세요."
  },
  evening: {
    title: "오늘의 10분, 준비되어 있어요",
    body: "교실의 한 장면을 함께 돌아볼 시간이에요."
  },
  sunday: {
    title: "산처럼 서서, 한 주를 돌아볼 시간",
    body: "일요일 회고 세션이 준비되어 있어요."
  }
} as const;

/** 앱 내 씨앗 배너 접두 (명세 III장 형식) */
export const SEED_BANNER_PREFIX = "🌱 어제의 씨앗: ";
