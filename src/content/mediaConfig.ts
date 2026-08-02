/**
 * 임시 안내 영상 링크 (연구자 지정, 2026-07 적용).
 * 배포 전 확정 영상으로 교체한다. 교체 시 이 파일의 VIDEO_ID만 바꾸면 된다.
 *
 * 광고에 대한 정직한 기록:
 * - 앱 안 임베드는 youtube-nocookie.com(사생활 보호 모드) + 관련영상 최소화로 설정했다.
 * - 그러나 광고 표시 여부는 해당 영상·채널의 수익화 설정에 따르며,
 *   임베드 방식으로 100% 무광고를 보장할 수는 없다.
 * - 무광고를 보장하려면 확정 영상을 자체 호스팅(mp4 정적 파일)으로 전환해야 한다.
 *   (SECURITY.md·README의 교체 지점 참조)
 */
export const TEMP_YOUTUBE_VIDEO_ID = "cvPS_25gRPs";

export const TEMP_YOUTUBE_WATCH_URL = `https://www.youtube.com/watch?v=${TEMP_YOUTUBE_VIDEO_ID}`;

/** 앱 내 임베드용: 사생활 보호 도메인 + 관련영상 자기 채널 한정 + 모바일 인라인 재생 */
export const TEMP_YOUTUBE_EMBED_URL = `https://www.youtube-nocookie.com/embed/${TEMP_YOUTUBE_VIDEO_ID}?rel=0&modestbranding=1&playsinline=1`;
