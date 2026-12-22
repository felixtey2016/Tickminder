import type { KeyboardEvent } from "react";

// Move focus without selecting a day or fetching its lessons. Native buttons
// keep Enter and Space as the only keyboard actions that commit a date.
const dayOffset = new Map([["ArrowLeft", -1], ["ArrowRight", 1], ["ArrowUp", -7], ["ArrowDown", 7]]);

export function moveCalendarFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const offset = dayOffset.get(event.key);
  if (!offset && event.key !== "Home" && event.key !== "End") return;
  const days = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-calendar-date]"));
  const index = days.findIndex(day => day === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? days.length - 1 : index + (offset ?? 0);
  days[next]?.focus();
}
