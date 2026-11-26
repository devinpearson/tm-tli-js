/**
 * The Toastmasters year runs 1 July to 30 June. Officer terms are named after it ("2026-2027").
 * Pure, so the register and profile forms can suggest the right term on the client.
 */
export function toastmastersYear(now: Date = new Date()): string {
  const year = now.getFullYear();
  // getMonth is 0-based: July is 6.
  const start = now.getMonth() >= 6 ? year : year - 1;
  return `${start}-${start + 1}`;
}
