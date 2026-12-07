import { describe, expect, it } from "vitest";
import { reloadedSlot, withMySlot } from "./slots";
import type { SlotView, WeekItem } from "./types";

const item = (id: number, registered: boolean, usesSlots: boolean): WeekItem => ({
  event: {
    id,
    title: "Mid-term ORGANIZED",
    module: { unitInstanceId: 1, code: "G-PRO-100", name: "P" },
    start: "2026-11-05T12:00+01:00",
    end: "2026-11-05T16:00+01:00",
    registered,
    registrationClosesAt: "2026-11-01T00:00+01:00",
    registrationOpen: true,
    seats: { registered: 1, max: 40, full: false },
    usesSlots,
    slotsCount: 12,
    isExam: false,
  },
  rule: { hidden: false, reason: "", recommended: false, people: [] },
});

const slot = { start: "2026-11-05T14:10+01:00", end: "2026-11-05T14:30+01:00" };

describe("withMySlot", () => {
  it("draws my slot instead of the whole activity", () => {
    const [out] = withMySlot([item(1, true, true)], { 1: slot });
    expect([out.event.start, out.event.end]).toEqual([slot.start, slot.end]);
  });

  it("keeps the full range without a known slot, or once I am no longer registered", () => {
    expect(withMySlot([item(1, true, true)], {})[0].event.start).toBe("2026-11-05T12:00+01:00");
    expect(withMySlot([item(1, false, true)], { 1: slot })[0].event.start).toBe("2026-11-05T12:00+01:00");
  });
});

describe("reloadedSlot", () => {
  const s = (id: number, taken = false, locked = false): SlotView => ({
    id,
    start: `2026-11-05T14:${String(id).padStart(2, "0")}+01:00`,
    end: `2026-11-05T14:${String(id + 1).padStart(2, "0")}+01:00`,
    taken,
    mine: false,
    locked,
  });

  it("preselects the first open slot and keeps a chosen one still open", () => {
    expect(reloadedSlot([s(10, true), s(20), s(30)], null, null)).toEqual({ slot: 20, stale: false });
    expect(reloadedSlot([s(10), s(20), s(30)], 30, null)).toEqual({ slot: 30, stale: false });
    expect(reloadedSlot([s(10), s(20), s(30, true)], 30, null)).toEqual({ slot: 10, stale: false });
  });

  it("never moves the slot of a checked registration waiting for confirmation", () => {
    // A refresh during the confirmation: the checked slot is still open.
    expect(reloadedSlot([s(10), s(20), s(30)], 30, { slot: 30 })).toEqual({ slot: 30, stale: false });
    // The selection drifted while checking: it comes back to what was checked.
    expect(reloadedSlot([s(10), s(20), s(30)], 10, { slot: 30 })).toEqual({ slot: 30, stale: false });
  });

  it("voids the confirmation when its slot was taken meanwhile", () => {
    expect(reloadedSlot([s(10), s(20), s(30, true)], 30, { slot: 30 })).toEqual({ slot: 10, stale: true });
  });

  it("leaves the selection alone while an unregistration waits", () => {
    expect(reloadedSlot([s(10, true)], 10, { slot: null })).toEqual({ slot: 10, stale: false });
  });
});
