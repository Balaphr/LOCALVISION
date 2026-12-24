import type { GoldEntry, GoldEntryInput, GoldSummary, MoiAskResult, MoiEntry, MoiEntryInput, MoiEvent, MoiScannedEntry, MoiSummary } from "../types/moi";
import type { MoiVoiceAgentConfig } from "../types/moiVoice";

const request = async <T>(path: string, options?: RequestInit): Promise<T> => {
  const headers = new Headers(options?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...options, headers, credentials: "include" });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.detail;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${response.status})`);
  }
  return response.status === 204 ? (undefined as T) : await response.json();
};

const queryString = (filters: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();

export const moiApi = {
  summary: () => request<MoiSummary>("/api/moi/summary"),
  entries: (filters: { direction?: string; status?: string; q?: string; event_id?: number } = {}) =>
    request<MoiEntry[]>(`/api/moi/entries?${queryString(filters)}`),
  create: (input: MoiEntryInput) => request<MoiEntry>("/api/moi/entries", { method: "POST", body: JSON.stringify(input) }),
  bulkCreate: (entries: MoiScannedEntry[]) =>
    request<{ created: number }>("/api/moi/entries/bulk", { method: "POST", body: JSON.stringify({ entries }) }),
  update: (id: number, input: Partial<MoiEntryInput>) =>
    request<MoiEntry>(`/api/moi/entries/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  remove: (id: number) => request<void>(`/api/moi/entries/${id}`, { method: "DELETE" }),
  events: () => request<MoiEvent[]>("/api/moi/events"),
  createEvent: (input: { title: string; kind?: string; event_date?: string | null; place?: string; notes?: string }) =>
    request<MoiEvent>("/api/moi/events", { method: "POST", body: JSON.stringify(input) }),
  removeEvent: (id: number) => request<void>(`/api/moi/events/${id}`, { method: "DELETE" }),
  ask: (question: string) => request<MoiAskResult>("/api/moi/ask", { method: "POST", body: JSON.stringify({ question }) }),
  parseScan: (text: string) => request<{ entries: MoiScannedEntry[]; count: number }>("/api/moi/scan/parse", { method: "POST", body: JSON.stringify({ text }) }),
  voiceSettings: () => request<{ settings: MoiVoiceAgentConfig | null }>("/api/moi/voice-settings"),
  saveVoiceSettings: (settings: MoiVoiceAgentConfig) => request<{ settings: MoiVoiceAgentConfig }>("/api/moi/voice-settings", { method: "PUT", body: JSON.stringify({ settings }) })
};

export const goldApi = {
  summary: () => request<GoldSummary>("/api/moi/gold/summary"),
  entries: (filters: { direction?: string; status?: string; q?: string; event_id?: number } = {}) =>
    request<GoldEntry[]>(`/api/moi/gold/entries?${queryString(filters)}`),
  create: (input: GoldEntryInput) => request<GoldEntry>("/api/moi/gold/entries", { method: "POST", body: JSON.stringify(input) }),
  update: (id: number, input: Partial<GoldEntryInput>) =>
    request<GoldEntry>(`/api/moi/gold/entries/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  remove: (id: number) => request<void>(`/api/moi/gold/entries/${id}`, { method: "DELETE" })
};
