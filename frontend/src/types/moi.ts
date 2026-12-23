export type MoiDirection = "received" | "given";
export type MoiStatus = "pending" | "settled";
export type MoiSource = "manual" | "scan" | "voice";
export type MoiEventKind = "wedding" | "funeral" | "birthday" | "other";

export interface MoiEntry {
  id: number;
  event_id: number | null;
  person: string;
  phone: string;
  direction: MoiDirection;
  amount: number;
  returned_amount: number;
  balance: number;
  status: MoiStatus;
  entry_date: string | null;
  notes: string;
  source: MoiSource;
  created_at: string;
  updated_at: string;
}

export interface MoiEntryInput {
  person: string;
  phone?: string;
  direction: MoiDirection;
  amount: number;
  returned_amount?: number;
  status?: MoiStatus;
  entry_date?: string | null;
  event_id?: number | null;
  notes?: string;
  source?: MoiSource;
}

export interface MoiEvent {
  id: number;
  title: string;
  kind: MoiEventKind;
  event_date: string | null;
  place: string;
  notes: string;
  created_at: string;
}

export interface MoiSummary {
  owed: { count: number; total: number };
  receivable: { count: number; total: number };
  settled_count: number;
  settled_total: number;
  entries_count: number;
}

export interface MoiAskResult {
  answer_ta: string;
  intent: string;
  matches: MoiEntry[];
}

export interface MoiScannedEntry {
  person: string;
  amount: number;
  direction: MoiDirection;
  phone: string;
  raw: string;
}
