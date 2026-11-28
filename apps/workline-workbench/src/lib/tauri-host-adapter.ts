import { commands, events } from "@/bindings";
import {
  normalizeWorklineBaseUrl,
  type WorklineConnectionConfig,
  type WorklineDataChangedPayload,
  type WorklineHostAdapter,
} from "./runtime-bridge";

export function createTauriHostAdapter(): WorklineHostAdapter {
  return {
    isDesktopTauri: true,
    async loadConnection(): Promise<WorklineConnectionConfig> {
      const res = await commands.getWorklineConnection();
      if (res.status === "error") {
        throw new Error(res.error);
      }
      return {
        base_url: normalizeWorklineBaseUrl(res.data.base_url),
        token: res.data.token.trim(),
      };
    },
    async saveConnection(
      config: WorklineConnectionConfig,
    ): Promise<WorklineConnectionConfig> {
      const normalized: WorklineConnectionConfig = {
        base_url: normalizeWorklineBaseUrl(config.base_url),
        token: config.token.trim(),
      };
      const res = await commands.saveWorklineConnection(normalized);
      if (res.status === "error") {
        throw new Error(res.error);
      }
      return res.data;
    },
    async subscribeExternalRefresh(
      onRefresh: (payload: WorklineDataChangedPayload) => void,
    ): Promise<() => void> {
      const unlisten = await events.worklineDataChangedEvent.listen((event) => {
        onRefresh(event.payload);
      });
      return unlisten;
    },
  };
}
