import { describe, expect, it } from "vitest";
import {
  buildTicketCompletionSnapshot,
  closePromptForTicket,
  suggestReopenStatus,
} from "@/lib/task/completion";

describe("ticket completion", () => {
  it("suggests todo when no completed tasks remain", () => {
    expect(suggestReopenStatus(0)).toBe("todo");
  });

  it("suggests in progress when completed tasks remain", () => {
    expect(suggestReopenStatus(1)).toBe("in_progress");
  });

  it("asks for a close choice when every task is complete", () => {
    expect(closePromptForTicket("in_progress", true)).toBe("choose_close");
  });

  it("asks only to confirm done when a review ticket is fully complete", () => {
    expect(closePromptForTicket("review", true)).toBe("confirm_done");
  });

  it("does not prompt after the ticket is already done", () => {
    expect(closePromptForTicket("done", true)).toBeNull();
  });

  it("does not prompt while incomplete tasks remain", () => {
    expect(closePromptForTicket("todo", false)).toBeNull();
  });

  it("builds a snapshot with the close prompt and no reopen status", () => {
    expect(
      buildTicketCompletionSnapshot({
        id: "task_01",
        status: "in_progress",
        completedCount: 2,
        totalCount: 2,
      }),
    ).toEqual({
      id: "task_01",
      status: "in_progress",
      allComplete: true,
      completedCount: 2,
      totalCount: 2,
      prompt: "choose_close",
      reopenStatus: null,
    });
  });

  it("builds a snapshot with the reopen status when tasks remain incomplete", () => {
    expect(
      buildTicketCompletionSnapshot({
        id: "task_01",
        status: "in_progress",
        completedCount: 1,
        totalCount: 2,
      }),
    ).toMatchObject({
      allComplete: false,
      prompt: null,
      reopenStatus: "in_progress",
    });
  });
});
