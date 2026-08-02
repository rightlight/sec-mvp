import { describe, it, expect, vi } from "vitest";
import { getCoachReply } from "../src/modules/coach/coachService";
import type { CoachTransport } from "../src/modules/coach/coachTransport";
import fallbacks from "../src/content/fallbacks.json";

const okTransport = (calls: unknown[][] = []): CoachTransport => ({
  async requestReply(kind, context, messages) {
    calls.push([kind, context, messages]);
    return { text: "AI 응답입니다.", modelId: "claude-test-1", promptVersion: "coach-v0.1-draft" };
  }
});

describe("코치 서비스 (AI 시도 → 폴백)", () => {
  it("전송부가 null(로컬 전용 모드)이면 고정 폴백을 순서대로 반환한다", async () => {
    const r0 = await getCoachReply({
      kind: "sawb",
      index: 0,
      context: {},
      history: [],
      dedupeKey: "t1:0",
      transport: null
    });
    expect(r0?.mode).toBe("fallback");
    expect(r0?.text).toBe(fallbacks.SAWB1[0]);
    const r2 = await getCoachReply({
      kind: "weekday",
      index: 2,
      context: {},
      history: [],
      dedupeKey: "t1:2",
      transport: null
    });
    expect(r2?.text).toBe(fallbacks.B1[2]);
  });

  it("AI 성공 시 mode=ai, modelId·promptVersion 포함", async () => {
    const r = await getCoachReply({
      kind: "weekday",
      index: 0,
      context: { noticeText: "관찰" },
      history: [],
      dedupeKey: "t2:0",
      transport: okTransport()
    });
    expect(r).toEqual({
      text: "AI 응답입니다.",
      mode: "ai",
      modelId: "claude-test-1",
      promptVersion: "coach-v0.1-draft"
    });
  });

  it("AI 실패(예외·null)면 폴백으로 전환한다", async () => {
    const failing: CoachTransport = {
      async requestReply() {
        throw new Error("network");
      }
    };
    const r = await getCoachReply({
      kind: "sunday",
      index: 0,
      context: {},
      history: [],
      dedupeKey: "t3:0",
      transport: failing
    });
    expect(r?.mode).toBe("fallback");
    expect(r?.text).toBe(fallbacks.Sunday1[0]);

    const nulling: CoachTransport = { async requestReply() { return null; } };
    const r2 = await getCoachReply({
      kind: "sawb",
      index: 1,
      context: {},
      history: [],
      dedupeKey: "t3:1",
      transport: nulling
    });
    expect(r2?.mode).toBe("fallback");
    expect(r2?.text).toBe(fallbacks.SAWB1[1]);
  });

  it("상한: 평일·SAWB index 3, 일요일 index 1부터 null", async () => {
    for (const [kind, cap] of [["weekday", 3], ["sawb", 3], ["sunday", 1]] as const) {
      const r = await getCoachReply({
        kind,
        index: cap,
        context: {},
        history: [],
        dedupeKey: `cap:${kind}`,
        transport: okTransport()
      });
      expect(r).toBeNull();
    }
  });

  it("전송부에는 최근 5개 이력만 전달된다", async () => {
    const calls: unknown[][] = [];
    const history = Array.from({ length: 8 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `m${i}`
    }));
    await getCoachReply({
      kind: "weekday",
      index: 1,
      context: {},
      history,
      dedupeKey: "t5:1",
      transport: okTransport(calls)
    });
    const sent = calls[0][2] as Array<{ content: string }>;
    expect(sent.length).toBe(5);
    expect(sent[0].content).toBe("m3");
  });

  it("동일 dedupeKey의 동시 요청은 전송부를 1회만 호출한다 (이중 마운트 대비)", async () => {
    const spy = vi.fn(async () => ({
      text: "AI",
      modelId: "m",
      promptVersion: "v"
    }));
    const t: CoachTransport = { requestReply: spy };
    const [a, b] = await Promise.all([
      getCoachReply({ kind: "sawb", index: 0, context: {}, history: [], dedupeKey: "dup:0", transport: t }),
      getCoachReply({ kind: "sawb", index: 0, context: {}, history: [], dedupeKey: "dup:0", transport: t })
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(a?.text).toBe("AI");
    expect(b?.text).toBe("AI");
  });
});
