function generateShortRandomId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return cryptoObj.randomUUID().replace(/-/g, "").slice(0, 12);
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const bytes = new Uint8Array(6);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  const timePart = Date.now().toString(36);
  const randPart = Math.random().toString(36).slice(2, 10);
  return `${timePart}${randPart}`.slice(0, 12);
}

/**
 * Generates a unique client-side identifier for a task subtask.
 * Safe in browsers (including non-HTTPS LAN mobile contexts), Node.js, and Tauri webviews.
 */
export function createSubtaskId(): string {
  return `st_${generateShortRandomId()}`;
}

/**
 * Generates a unique client-side identifier for a thread milestone.
 * Safe in browsers (including non-HTTPS LAN mobile contexts), Node.js, and Tauri webviews.
 */
export function createMilestoneId(): string {
  return `ms_${generateShortRandomId()}`;
}

/**
 * Formats a Date into the user's local calendar date as `YYYY-MM-DD`.
 * Defaults to the current local date when no argument is provided.
 */
export function formatLocalDateIso(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
