import { normalizeBaseUrl } from "@keeldesk/workline-client";

export interface WorklineConnectionConfig {
  base_url: string;
  token: string;
}

export interface WorklineDataChangedPayload {
  source: string;
  tool_name: string;
  thread_id: string | null;
  task_id: string | null;
  timestamp_iso: string;
}

export interface WorklineHostAdapter {
  isDesktopTauri: boolean;
  loadConnection: () => Promise<WorklineConnectionConfig>;
  saveConnection: (
    config: WorklineConnectionConfig,
  ) => Promise<WorklineConnectionConfig>;
  subscribeExternalRefresh?: (
    onRefresh: (payload: WorklineDataChangedPayload) => void,
  ) => Promise<() => void>;
}

export const WORKLINE_STORAGE_KEYS = {
  baseUrl: "workline.base_url",
  token: "workline.token",
} as const;

/**
 * Normalizes user-entered Workline server URLs by stripping whitespace,
 * trailing slashes, and any accidental `/api/v1` suffix.
 */
export function normalizeWorklineBaseUrl(rawUrl: string): string {
  return normalizeBaseUrl(rawUrl).replace(/\/api\/v1$/i, "");
}

export interface BrowserStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveDefaultStorage(): BrowserStorageLike | null {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    // Storage access blocked in sandboxed context
  }
  return null;
}

export function createBrowserHostAdapter(
  customStorage?: BrowserStorageLike | null,
): WorklineHostAdapter {
  let memoryFallback: WorklineConnectionConfig = {
    base_url: "",
    token: "",
  };

  return {
    isDesktopTauri: false,
    async loadConnection(): Promise<WorklineConnectionConfig> {
      const storage =
        customStorage !== undefined ? customStorage : resolveDefaultStorage();
      if (!storage) {
        return { ...memoryFallback };
      }
      try {
        const rawBaseUrl = storage.getItem(WORKLINE_STORAGE_KEYS.baseUrl) ?? "";
        const rawToken = storage.getItem(WORKLINE_STORAGE_KEYS.token) ?? "";
        return {
          base_url: normalizeWorklineBaseUrl(rawBaseUrl),
          token: rawToken.trim(),
        };
      } catch {
        return { ...memoryFallback };
      }
    },
    async saveConnection(
      config: WorklineConnectionConfig,
    ): Promise<WorklineConnectionConfig> {
      const normalized: WorklineConnectionConfig = {
        base_url: normalizeWorklineBaseUrl(config.base_url),
        token: config.token.trim(),
      };
      memoryFallback = normalized;

      const storage =
        customStorage !== undefined ? customStorage : resolveDefaultStorage();
      if (storage) {
        try {
          storage.setItem(WORKLINE_STORAGE_KEYS.baseUrl, normalized.base_url);
          storage.setItem(WORKLINE_STORAGE_KEYS.token, normalized.token);
        } catch {
          // Ignore quota or restricted storage failures; memoryFallback still holds session config
        }
      }

      return normalized;
    },
  };
}
