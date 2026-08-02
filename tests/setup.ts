import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { webcrypto } from "node:crypto";

// jsdom 환경에 Web Crypto(subtle)가 없으면 Node의 구현으로 보강 (M4 암호화 테스트용)
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
}
