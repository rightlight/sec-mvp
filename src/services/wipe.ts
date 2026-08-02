import { db } from "../db/database";
import { resetCryptoCache } from "./crypto";

/**
 * 로컬 전체 삭제 (연구 참여 철회의 로컬 절차).
 * IndexedDB 데이터베이스 자체를 삭제하여 복원 불가능하게 한다.
 * M4: 암호화 키(meta 테이블)도 함께 삭제되므로 암호학적 소거가 된다.
 * 서버 가명 지표 삭제는 후속 마일스톤(M5)에서 처리한다.
 */
export async function wipeAllLocalData(): Promise<void> {
  db.close();
  await db.delete();
  resetCryptoCache();
}
