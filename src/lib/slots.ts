import { useEffect, useState } from "react";
import { api } from "./api";
import { cached } from "./cache";
import type { EventDetail, SlotView, WeekItem } from "./types";

/** My slot per activity id (only activities with slots where I have one). */
export type MySlots = Record<number, Pick<SlotView, "start" | "end">>;

/** The grid draws my slot (15:12–15:30), not the whole 12:00–16:00 activity, once I have one. */
export function withMySlot(items: WeekItem[], slots: MySlots): WeekItem[] {
  return items.map((i) => {
    const s = i.event.registered && i.event.usesSlots ? slots[i.event.id] : undefined;
    return s ? { ...i, event: { ...i.event, start: s.start, end: s.end } } : i;
  });
}

/**
 * Loads my slot for the registered slot activities of `items` (same cache as the activity
 * sheet and the reminders: `event:<id>`). Activities whose detail fails keep their full range.
 */
export function useMySlots(items: WeekItem[] | undefined, version: number): MySlots {
  const [slots, setSlots] = useState<MySlots>({});
  const ids = (items ?? [])
    .filter((i) => i.event.registered && i.event.usesSlots)
    .map((i) => i.event.id)
    .join(",");

  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    Promise.all(
      ids.split(",").map(Number).map((id) =>
        cached<EventDetail>(`event:${id}`, version, () => api.eventDetail(id))
          .then((d) => [id, d.slots.find((s) => s.mine)] as const)
          .catch(() => [id, undefined] as const),
      ),
    ).then((found) => {
      if (cancelled) return;
      const next: MySlots = {};
      for (const [id, s] of found) if (s) next[id] = { start: s.start, end: s.end };
      setSlots((prev) => ({ ...prev, ...next }));
    });
    return () => {
      cancelled = true;
    };
  }, [ids, version]);

  return slots;
}

/**
 * The slot selected after the activity (re)loads, which an automatic refresh can do at any time.
 * Normally the chosen slot while it is still open to booking, else the first open one. While a
 * checked action waits for my confirmation, the selection never moves: what I confirm is what was
 * checked. If its slot was taken meanwhile, `stale` says the check no longer holds.
 */
export function reloadedSlot(
  slots: SlotView[],
  chosen: number | null,
  confirming: { slot: number | null } | null,
): { slot: number | null; stale: boolean } {
  const open = slots.filter((s) => !s.taken && !s.locked);
  const first = open[0]?.id ?? null;
  const isOpen = (id: number | null) => id !== null && open.some((s) => s.id === id);
  if (!confirming) return { slot: isOpen(chosen) ? chosen : first, stale: false };
  if (confirming.slot === null || isOpen(confirming.slot)) return { slot: confirming.slot ?? chosen, stale: false };
  return { slot: first, stale: true };
}
