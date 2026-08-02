import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fs from "node:fs";
import {
  duePushKind,
  DEFAULT_MORNING,
  DEFAULT_EVENING,
  MORNING_OPTIONS,
  EVENING_OPTIONS
} from "../supabase/functions/send-push/pushPolicy";
import { pushCopy } from "../src/content/pushCopy";
import { assertOutboxPayload } from "../src/research/outboxSchemas";
import { enqueuePushOpened } from "../src/research/metrics";
import { db } from "../src/db/database";
import { recordConsent, getProfile } from "../src/services/profile";
import { SettingsScreen } from "../src/screens/SettingsScreen";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe("M7 발송 판정 (pushPolicy)", () => {
  it("평일: 아침·저녁 창에서만, 창 밖에서는 없음", () => {
    expect(duePushKind(2, "07:30", "07:30", "20:00")).toBe("morning");
    expect(duePushKind(2, "07:59", "07:30", "20:00")).toBe("morning"); // 30분 창
    expect(duePushKind(2, "08:00", "07:30", "20:00")).toBeNull();
    expect(duePushKind(5, "20:10", "07:30", "20:00")).toBe("evening");
    expect(duePushKind(3, "12:00", "07:30", "20:00")).toBeNull();
  });

  it("일요일은 아침 시각대에 1회, 토요일은 발송 없음 (§4.2)", () => {
    expect(duePushKind(0, "07:30", "07:30", "20:00")).toBe("sunday");
    expect(duePushKind(0, "20:00", "07:30", "20:00")).toBeNull(); // 일요일 저녁 없음
    expect(duePushKind(6, "07:30", "07:30", "20:00")).toBeNull();
    expect(duePushKind(6, "20:00", "07:30", "20:00")).toBeNull();
  });
});

describe("M7 잠금화면 문구 (§4.3)", () => {
  it("아침 문구는 명세 확정 문구와 일치한다", () => {
    expect(pushCopy.morning.title).toBe("🌱 어제 심은 씨앗이 도착했어요");
  });

  it("서비스워커 문구 사전은 pushCopy와 완전히 일치한다 (사본 동기화 검증)", () => {
    const sw = fs.readFileSync("public/push-sw.js", "utf-8");
    for (const kind of ["morning", "evening", "sunday"] as const) {
      expect(sw).toContain(pushCopy[kind].title);
      expect(sw).toContain(pushCopy[kind].body);
    }
    // SW는 payload의 kind만 읽고, 표시 텍스트를 payload에서 가져오지 않는다
    expect(sw).not.toMatch(/data\.(title|body|text|seed)/);
  });
});

describe("M7 outbox 런타임 봉인", () => {
  it("화이트리스트 밖 키·자유 문자열은 적재가 거부된다", () => {
    expect(() =>
      assertOutboxPayload("session_metric", {
        pseudoId: "p1",
        sessionId: "B1",
        sessionDate: "2026-09-01",
        contentVersion: "v1",
        schemaVersion: "local-v1",
        started: true,
        completed: true,
        safetyNetUsed: false,
        safetyNetModalShown: false,
        noticeText: "몰래 끼워 넣은 관찰 원문" // 화이트리스트 밖 키
      })
    ).toThrow();
    expect(() =>
      assertOutboxPayload("session_metric", {
        pseudoId: "점심시간에 복도 끝에 서 있던 아이", // 자유 문장은 sysToken 불통과
        sessionId: "B1",
        sessionDate: "2026-09-01",
        contentVersion: "v1",
        schemaVersion: "local-v1",
        started: true,
        completed: true,
        safetyNetUsed: false,
        safetyNetModalShown: false
      })
    ).toThrow();
    expect(() => assertOutboxPayload("unknown_event", {})).toThrow();
  });

  it("push_event는 종류·시각만 허용한다", () => {
    expect(() =>
      assertOutboxPayload("push_event", {
        pseudoId: "p1",
        kind: "morning",
        openedAt: new Date().toISOString()
      })
    ).not.toThrow();
    expect(() =>
      assertOutboxPayload("push_event", {
        pseudoId: "p1",
        kind: "morning",
        openedAt: new Date().toISOString(),
        seedText: "씨앗 원문"
      })
    ).toThrow();
  });

  it("enqueuePushOpened: 동의 전에는 미적재, 동의 후 봉인된 push_event 적재", async () => {
    await enqueuePushOpened("morning");
    expect((await db.outbox.toArray()).length).toBe(0);
    await recordConsent("consent-v0.3");
    await enqueuePushOpened("morning");
    const rows = await db.outbox.toArray();
    expect(rows.length).toBe(1);
    expect(rows[0].eventType).toBe("push_event");
    expect(rows[0].payload.kind).toBe("morning");
    expect(Object.keys(rows[0].payload).sort()).toEqual(
      ["consentVersion", "kind", "openedAt", "pseudoId"].sort()
    );
  });
});

describe("M7 기본 셋팅·개인 설정 (결정 2026-08-01)", () => {
  it("동의 시 기본 시각(07:30/20:00)이 자동 적용된다", async () => {
    await recordConsent("consent-v0.3");
    const p = await getProfile();
    expect(p?.morningTime).toBe(DEFAULT_MORNING);
    expect(p?.eveningTime).toBe(DEFAULT_EVENING);
    expect(DEFAULT_MORNING).toBe("07:30");
    expect(DEFAULT_EVENING).toBe("20:00");
    expect(MORNING_OPTIONS).toEqual(["07:00", "07:30", "08:00"]);
    expect(EVENING_OPTIONS).toEqual(["19:00", "20:00", "21:00"]);
  });

  it("설정에서 허용 목록 내 시각으로 변경하면 프로필에 저장된다", async () => {
    await recordConsent("consent-v0.3");
    const user = userEvent.setup();
    render(<SettingsScreen onExit={() => {}} />);
    const morning = await screen.findByLabelText("아침 알림 시각");
    await user.selectOptions(morning, "08:00");
    await user.selectOptions(screen.getByLabelText("저녁 알림 시각"), "19:00");
    await waitFor(async () => {
      const p = await getProfile();
      expect(p?.morningTime).toBe("08:00");
      expect(p?.eveningTime).toBe("19:00");
    });
  });

  it("로컬 전용 모드에서 알림 켜기를 누르면 서버 미연결 안내가 뜬다", async () => {
    await recordConsent("consent-v0.3");
    const user = userEvent.setup();
    render(<SettingsScreen onExit={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "알림 켜기" }));
    expect(
      await screen.findByText(/알림 서버가 연결되어 있지 않습니다/)
    ).toBeInTheDocument();
    const p = await getProfile();
    expect(p?.notificationEnabled).toBe(false);
  });
});
