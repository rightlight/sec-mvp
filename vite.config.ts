/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

/**
 * M4 CSP: 프로덕션 빌드에만 CSP 메타 태그를 주입한다.
 * (dev 서버는 HMR 웹소켓·인라인 모듈을 쓰므로 dev에는 적용하지 않음)
 * - 외부 출처는 임시 영상 임베드(frame-src youtube-nocookie)만 허용. 폰트·스크립트·스타일은 self.
 * - style-src 'unsafe-inline': React 인라인 style 속성(프로토타입 이전분)에 필요.
 * - 스크립트에는 unsafe-inline/unsafe-eval을 허용하지 않는다.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://*.supabase.co",
  "frame-src https://www.youtube-nocookie.com",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join("; ");

function cspPlugin(): Plugin {
  return {
    name: "inject-csp-meta",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "<head>",
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`
      );
    }
  };
}

export default defineConfig({
  plugins: [
    react(),
    cspPlugin(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon-192.png", "icons/icon-512.png"],
      workbox: {
        importScripts: ["push-sw.js"] // M7: 푸시 핸들러 (고정 문구 사전만 사용)
      },
      manifest: {
        name: "SEC 21일 관찰 세션 (연구용 MVP)",
        short_name: "SEC 세션",
        description: "한국 초등교사 사회정서역량 21일 모바일 개입 — 연구용 로컬 MVP",
        lang: "ko",
        start_url: "/",
        display: "standalone",
        background_color: "#12182B",
        theme_color: "#12182B",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }
        ]
      }
    })
  ],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["tests/setup.ts"]
  }
});
