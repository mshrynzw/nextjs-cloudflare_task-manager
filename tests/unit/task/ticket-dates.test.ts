import { describe, expect, it } from "vitest";
import { compareIsoDates, todayIsoDate } from "@/lib/task/dates";

describe("ticket dates", () => {
  it("formats today as YYYY-MM-DD", () => {
    expect(todayIsoDate(new Date("2026-12-24T12:00:00"))).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    );
  });

  it("orders ISO dates lexicographically", () => {
    expect(compareIsoDates("2026-12-24", "2026-12-26")).toBeLessThan(0);
    expect(compareIsoDates("2026-12-26", "2026-12-24")).toBeGreaterThan(0);
  });
});
