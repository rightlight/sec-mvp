import { db } from "../db/database";

/**
 * M4 로컬 암호화 계층 (마스터 프롬프트 §7, §11-M4).
 *
 * - AES-GCM 256, Web Crypto API 사용.
 * - 자유서술 원문 필드만 암호화한다. 구조화 필드(단계, 상태, 시각, ID)는 평문 유지.
 * - 저장 형식: "enc:v1:<iv(base64)>:<ciphertext(base64)>"
 * - 접두사가 없는 값은 기존(M0~M3) 평문으로 간주해 그대로 반환한다
 *   → 업데이트 없이도 기존 데이터가 계속 읽히고, 다음 저장 시 자연히 암호화된다.
 * - 키는 최초 실행 시 무작위 생성되어 meta 테이블에 저장된다.
 *   전체 삭제(wipe)는 키까지 함께 삭제하므로 암호학적 소거가 된다.
 *
 * 위협 모델(보안 검토 참조): 같은 기기·같은 브라우저 프로필의 다른 출처(origin)나
 * 단순 파일 복사로부터 원문을 보호한다. 기기 전체를 장악한 공격자까지 막지는 못한다.
 */

const PREFIX = "enc:v1:";
const KEY_ROW_ID = "aes-gcm-key";

let cachedKey: CryptoKey | null = null;

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function loadOrCreateKey(): Promise<CryptoKey> {
  if (cachedKey) return cachedKey;
  const existing = await db.meta.get(KEY_ROW_ID);
  let raw: Uint8Array;
  if (existing) {
    raw = new Uint8Array(existing.value as ArrayBuffer);
  } else {
    raw = crypto.getRandomValues(new Uint8Array(32));
    // ArrayBuffer는 IndexedDB 구조화 복제가 보장된다.
    await db.meta.put({ id: KEY_ROW_ID, value: raw.buffer.slice(0) });
  }
  cachedKey = await crypto.subtle.importKey(
    "raw",
    raw as BufferSource,
    { name: "AES-GCM" },
    false, // non-extractable로 임포트
    ["encrypt", "decrypt"]
  );
  return cachedKey;
}

/** 테스트·wipe 후 키 캐시 초기화 */
export function resetCryptoCache(): void {
  cachedKey = null;
}

/** 빈 문자열은 그대로 둔다(존재 여부 자체가 민감정보가 아님). */
export async function encryptText(plain: string): Promise<string> {
  if (plain === "") return "";
  const key = await loadOrCreateKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plain)
  );
  return `${PREFIX}${toB64(iv)}:${toB64(ct)}`;
}

/** enc:v1: 접두사가 없으면 기존 평문으로 간주해 그대로 반환. */
export async function decryptText(value: string): Promise<string> {
  if (!value.startsWith(PREFIX)) return value;
  const [ivB64, ctB64] = value.slice(PREFIX.length).split(":");
  const key = await loadOrCreateKey();
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(ivB64) as BufferSource },
    key,
    fromB64(ctB64) as BufferSource
  );
  return new TextDecoder().decode(plain);
}

export async function encryptTexts(values: string[]): Promise<string[]> {
  return Promise.all(values.map(encryptText));
}

export async function decryptTexts(values: string[]): Promise<string[]> {
  return Promise.all(values.map(decryptText));
}

export function isEncrypted(value: string): boolean {
  return value.startsWith(PREFIX);
}
