import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "../src/db/database";
import { SundaySession } from "../src/screens/sunday/SundaySession";
import { latestWeeklyRecord } from "../src/db/repositories/weeklyRepo";
import { TEMP_YOUTUBE_EMBED_URL, TEMP_YOUTUBE_VIDEO_ID } from "../src/content/mediaConfig";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe("일요일 임시 영상 임베드", () => {
  it("연구자 지정 임시 영상 ID가 nocookie 임베드 주소에 들어 있다", () => {
    expect(TEMP_YOUTUBE_VIDEO_ID).toBe("cvPS_25gRPs");
    expect(TEMP_YOUTUBE_EMBED_URL).toContain("youtube-nocookie.com/embed/cvPS_25gRPs");
    expect(TEMP_YOUTUBE_EMBED_URL).toContain("rel=0");
  });

  it("영상 재생을 누르면 앱 안에 플레이어가 뜨고 started가 기록된다", async () => {
    const user = userEvent.setup();
    render(<SundaySession onExit={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "시작하기" }));
    expect(screen.queryByTitle("산 자세 안내 영상")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "▶ 영상 재생" }));
    const frame = screen.getByTitle("산 자세 안내 영상");
    expect(frame).toBeInTheDocument();
    expect(frame).toHaveAttribute("src", TEMP_YOUTUBE_EMBED_URL);
    await waitFor(async () => {
      const rec = await latestWeeklyRecord("Sunday1");
      expect(rec?.mediaStatus).toBe("started");
    });
    // 재생 후 요가를 마치면 completed
    await user.click(screen.getByRole("button", { name: "요가를 마쳤어요 →" }));
    await waitFor(async () => {
      const rec = await latestWeeklyRecord("Sunday1");
      expect(rec?.mediaStatus).toBe("completed");
    });
  });
});
