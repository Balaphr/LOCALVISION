import { all, first, run } from "./db";
import { encryptSecret, decryptSecret } from "./crypto";

// ---------------------------------------------------------------------------
// Moi Book API — balasoftware.in/moibook
//
// Security model:
//  - Every route requires a valid session (enforced by the caller in api.ts).
//  - Guest accounts are refused outright: moi data is private, never public.
//  - Every query is scoped by user_id, so one account can never read or
//    modify another account's entries — not even an administrator's.
//  - Notes are encrypted at rest with AES-GCM (ENCRYPTION_KEY / SECRET_KEY).
//  - All responses carry no-store headers and every mutation is audit-logged.
// ---------------------------------------------------------------------------

const json = (data: any, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

const fail = (message: string, status = 400) => json({ detail: message }, status);
const empty = () => new Response(null, { status: 204 });
const stamp = () => new Date().toISOString();

const bodyOf = async (request: Request): Promise<any> => {
  try {
    return (await request.json()) ?? {};
  } catch {
    return {};
  }
};

const requestIp = (request: Request) =>
  request.headers.get("cf-connecting-ip") || String(request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "";

const auditMoi = async (request: Request, env: any, user: any, action: string, target: string) => {
  try {
    await run(
      env.DB,
      "INSERT INTO audit_logs (user_id,username,action,target,camera_id,ip,created_at) VALUES (?,?,?,?,?,?,?)",
      user?.id ?? null,
      user?.username ?? null,
      action,
      target,
      null,
      requestIp(request),
      stamp()
    );
  } catch {
    return;
  }
};

// Wrap every moi response so private data is never cached or framed elsewhere.
const secure = (response: Response): Response => {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store, private");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "no-referrer");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

// ---------------------------------------------------------------------------
// Tamil helpers
// ---------------------------------------------------------------------------

const TAMIL_DIGITS = "௦௧௨௩௪௫௬௭௮௯";
const LATIN_DIGITS = "0123456789";

export const fromTamilDigits = (value: string): string =>
  value.replace(/[௦-௯]/g, (ch) => LATIN_DIGITS[TAMIL_DIGITS.indexOf(ch)]);

export const toTamilDigits = (value: string): string =>
  value.replace(/[0-9]/g, (ch) => TAMIL_DIGITS[LATIN_DIGITS.indexOf(ch)]);

// Indian number grouping: 1234567 -> "12,34,567"
export const indianFormat = (value: number): string => {
  const negative = value < 0;
  const digits = String(Math.abs(Math.round(value)));
  if (digits.length <= 3) return (negative ? "-" : "") + digits;
  const head = digits.slice(0, -3);
  const tail = digits.slice(-3);
  const grouped = head.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return (negative ? "-" : "") + grouped + "," + tail;
};

export const tamilAmount = (value: number): string => toTamilDigits(indianFormat(value));

const normalize = (value: string): string =>
  fromTamilDigits(value)
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/[₹,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const MAX_AMOUNT = 100000000; // ₹10 crore safety cap

const cleanPerson = (value: any): string => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
const cleanPhone = (value: any): string => fromTamilDigits(String(value ?? "")).replace(/[^\d+]/g, "").slice(0, 20);
const cleanDirection = (value: any): string => (String(value ?? "").toLowerCase() === "given" ? "given" : "received");
const cleanStatus = (value: any): string => (String(value ?? "").toLowerCase() === "settled" ? "settled" : "pending");
const cleanAmount = (value: any): number => {
  const n = Number(fromTamilDigits(String(value ?? "0")).replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.round(n), MAX_AMOUNT);
};
const cleanDate = (value: any): string | null => {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
};
const cleanKind = (value: any): string => {
  const kind = String(value ?? "wedding").toLowerCase();
  return ["wedding", "funeral", "birthday", "other"].includes(kind) ? kind : "other";
};
const MAX_GRAMS = 100000; // 100 kg safety cap
const cleanGrams = (value: any): number => {
  const n = Number(fromTamilDigits(String(value ?? "0")).replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.round(n * 100) / 100, MAX_GRAMS);
};
const cleanPurity = (value: any): string => {
  const purity = String(value ?? "22K").trim().toUpperCase();
  return ["24K", "22K", "18K"].includes(purity) ? purity : "22K";
};
const cleanItemType = (value: any): string => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

const moiView = async (env: any, entry: any) => ({
  id: entry.id,
  event_id: entry.event_id ?? null,
  person: entry.person,
  phone: entry.phone ?? "",
  direction: entry.direction,
  amount: Number(entry.amount ?? 0),
  returned_amount: Number(entry.returned_amount ?? 0),
  balance: Math.max(0, Number(entry.amount ?? 0) - Number(entry.returned_amount ?? 0)),
  status: entry.status,
  entry_date: entry.entry_date ?? null,
  notes: (await decryptSecret(entry.notes_enc, env.ENCRYPTION_KEY || env.SECRET_KEY)) ?? "",
  source: entry.source ?? "manual",
  created_at: entry.created_at,
  updated_at: entry.updated_at
});

const goldView = async (env: any, entry: any) => ({
  id: entry.id,
  event_id: entry.event_id ?? null,
  person: entry.person,
  phone: entry.phone ?? "",
  direction: entry.direction,
  grams: Number(entry.grams ?? 0),
  purity: entry.purity ?? "22K",
  item_type: entry.item_type ?? "",
  returned_grams: Number(entry.returned_grams ?? 0),
  balance_grams: Math.max(0, Number(entry.grams ?? 0) - Number(entry.returned_grams ?? 0)),
  status: entry.status,
  entry_date: entry.entry_date ?? null,
  notes: (await decryptSecret(entry.notes_enc, env.ENCRYPTION_KEY || env.SECRET_KEY)) ?? "",
  source: entry.source ?? "manual",
  created_at: entry.created_at,
  updated_at: entry.updated_at
});

const eventView = async (env: any, event: any) => ({
  id: event.id,
  title: event.title,
  kind: event.kind,
  event_date: event.event_date ?? null,
  place: event.place ?? "",
  notes: (await decryptSecret(event.notes_enc, env.ENCRYPTION_KEY || env.SECRET_KEY)) ?? "",
  created_at: event.created_at
});

const insertEntry = async (env: any, user: any, data: any, source: string): Promise<any> => {
  const person = cleanPerson(data.person);
  const amount = cleanAmount(data.amount);
  const direction = cleanDirection(data.direction);
  const returned = Math.min(cleanAmount(data.returned_amount), amount);
  const status = returned >= amount && amount > 0 ? "settled" : cleanStatus(data.status);
  const notes = String(data.notes ?? "").slice(0, 500);
  await run(
    env.DB,
    `INSERT INTO moi_entries (user_id,event_id,person,phone,direction,amount,returned_amount,status,entry_date,notes_enc,source,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    user.id,
    Number.isFinite(Number(data.event_id)) && Number(data.event_id) > 0 ? Number(data.event_id) : null,
    person,
    cleanPhone(data.phone),
    direction,
    amount,
    returned,
    status,
    cleanDate(data.entry_date) || stamp().slice(0, 10),
    await encryptSecret(notes || null, env.ENCRYPTION_KEY || env.SECRET_KEY),
    source,
    stamp(),
    stamp()
  );
  return first(env.DB, "SELECT * FROM moi_entries WHERE user_id=? ORDER BY id DESC LIMIT 1", user.id);
};

const insertGoldEntry = async (env: any, user: any, data: any, source: string): Promise<any> => {
  const person = cleanPerson(data.person);
  const grams = cleanGrams(data.grams);
  const direction = cleanDirection(data.direction);
  const returned = Math.min(cleanGrams(data.returned_grams), grams);
  const status = returned >= grams && grams > 0 ? "settled" : cleanStatus(data.status);
  const notes = String(data.notes ?? "").slice(0, 500);
  await run(
    env.DB,
    `INSERT INTO gold_entries (user_id,event_id,person,phone,direction,grams,purity,item_type,returned_grams,status,entry_date,notes_enc,source,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    user.id,
    Number.isFinite(Number(data.event_id)) && Number(data.event_id) > 0 ? Number(data.event_id) : null,
    person,
    cleanPhone(data.phone),
    direction,
    grams,
    cleanPurity(data.purity),
    cleanItemType(data.item_type),
    returned,
    status,
    cleanDate(data.entry_date) || stamp().slice(0, 10),
    await encryptSecret(notes || null, env.ENCRYPTION_KEY || env.SECRET_KEY),
    source,
    stamp(),
    stamp()
  );
  return first(env.DB, "SELECT * FROM gold_entries WHERE user_id=? ORDER BY id DESC LIMIT 1", user.id);
};

// ---------------------------------------------------------------------------
// Notebook photo scan — parse OCR text into structured entries
// ---------------------------------------------------------------------------

const DIRECTION_GIVEN = /கொடுத்த|குடுத்த|கொடுத்தேன்|குடுத்தேன்|koduth|given|kuduth/i;
const DIRECTION_RECEIVED = /வாங்க|வச்ச|வைத்த|vaang|received|vach/i;

const GRAM_WORD = /கிராம்|grams?|\bg\b/i;

export const parseScanText = (rawText: string): { person: string; amount: number; kind: "moi" | "gold"; direction: string; phone: string; raw: string }[] => {
  const text = fromTamilDigits(String(rawText ?? ""));
  const lines = text.split(/\r?\n/);
  const entries: { person: string; amount: number; kind: "moi" | "gold"; direction: string; phone: string; raw: string }[] = [];

  for (const line of lines) {
    const raw = line.trim();
    if (raw.length < 3) continue;

    const phoneMatch = raw.match(/(?:\+?91[\s-]?)?([6-9]\d{9})\b/);
    const phone = phoneMatch ? phoneMatch[1] : "";
    const kind: "moi" | "gold" = GRAM_WORD.test(raw) ? "gold" : "moi";

    // Amount: first plausible number that is not a phone number.
    // Moi needs >= 10 rupees; gold allows small weights like 2.5 grams.
    let amount = 0;
    let amountToken = "";
    const numberPattern = /\d[\d,]*(?:\.\d+)?/g;
    let match: RegExpExecArray | null;
    while ((match = numberPattern.exec(raw)) !== null) {
      const token = match[0];
      const value = Number(token.replace(/,/g, ""));
      if (phone && token.replace(/,/g, "") === phone) continue;
      const plausible = kind === "gold" ? value >= 0.5 && value <= MAX_GRAMS : value >= 10 && value <= MAX_AMOUNT;
      if (plausible) {
        amount = kind === "gold" ? Math.round(value * 100) / 100 : Math.round(value);
        amountToken = token;
        break;
      }
    }
    if (!amount) continue;

    const direction = DIRECTION_GIVEN.test(raw) ? "given" : DIRECTION_RECEIVED.test(raw) ? "received" : "received";

    let name = raw;
    if (amountToken) name = name.replace(amountToken, " ");
    if (phone) name = name.replace(phone, " ");
    name = name
      .replace(/₹/g, " ")
      .replace(/\/-/g, " ")
      .replace(/ரூபாய்|ரூபா|rs\.?|inr/gi, " ")
      .replace(/கிராம்|grams?|\bg\b/gi, " ")
      .replace(/கொடுத்தேன்|குடுத்தேன்|வாங்கினேன்|வச்சிருக்கேன்|கொடுத்த|குடுத்த|வாங்க|வச்ச|koduthen|vaanginen|given|received/gi, " ")
      .replace(/^[\s\-–—•·*|]+/, "")
      .replace(/[\s\-–—•·*|]+$/, "")
      .replace(/\s+/g, " ")
      .trim();
    // Drop trailing serial numbers like "1." left at the start of a line.
    name = name.replace(/^\d{1,3}[\.\)]\s*/, "").trim();
    if (!name || name.length < 2) continue;

    entries.push({ person: name.slice(0, 120), amount, kind, direction, phone, raw });
    if (entries.length >= 200) break;
  }
  return entries;
};

// ---------------------------------------------------------------------------
// Tamil voice/text question engine — answers from the user's own data only
// ---------------------------------------------------------------------------

// Voice input is normalized more aggressively than ledger search input. In
// particular, punctuation and Tanglish word boundaries must not become part of
// a person's name or prevent a case-insensitive match.
const voiceNormalize = (value: any): string => normalize(String(value ?? ""))
  .replace(/(\d)\.(?=\d)/g, "$1§")
  .replace(/[^a-z0-9\u0B80-\u0BFF§]+/g, " ")
  .replace(/§/g, ".")
  .replace(/\s+/g, " ")
  .trim();

// Common Tamil/Latin spellings are aliases, not separate ledger people. The
// exact normalized spelling is always used as a fallback for other names.
const PERSON_ALIASES: Record<string, string> = {
  "ராமு": "ramu",
  "கன்னன்": "kannan",
  "பிரியா": "priya",
  "முருகன்": "murugan",
  "சாண்டி": "sandy",
  "சண்டி": "sandy",
  "சந்தோஷ்": "santhosh",
  "சுரேஷ்": "suresh",
  "ரமேஷ்": "ramesh",
  "குமார்": "kumar",
  "செந்தில்": "senthil",
  "ராஜா": "raja",
  "ராணி": "rani",
  "அன்பு": "anbu"
};
const personKey = (value: any): string => {
  const key = voiceNormalize(value);
  return PERSON_ALIASES[key] ?? key;
};
const groupRowsByPerson = (rows: any[]): any[][] => {
  const groups = new Map<string, any[]>();
  for (const row of rows) {
    const key = personKey(row.person);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()];
};
const sumRowBalance = (row: any, kind: "moi" | "gold"): number => {
  if (row.status === "settled") return 0;
  const total = Number(kind === "gold" ? row.grams : row.amount) || 0;
  const returned = Number(kind === "gold" ? row.returned_grams : row.returned_amount) || 0;
  return Math.max(0, total - returned);
};
const sumRowsBalance = (rows: any[], kind: "moi" | "gold"): number =>
  rows.reduce((sum, row) => sum + sumRowBalance(row, kind), 0);
const pendingRows = (rows: any[], kind: "moi" | "gold"): any[] =>
  rows.filter((row) => row.status !== "settled" && sumRowBalance(row, kind) > 0);

const listAnswer = (title: string, rows: any[], emptyText: string): string => {
  const pending = pendingRows(rows, "moi");
  if (!pending.length) return emptyText;
  const groups = groupRowsByPerson(pending);
  const total = sumRowsBalance(pending, "moi");
  const names = groups.slice(0, 5).map((group) => {
    const balance = sumRowsBalance(group, "moi");
    return `${group[0].person} ₹${tamilAmount(balance)}`;
  }).join(", ");
  const more = groups.length > 5 ? `, மற்றும் ${toTamilDigits(String(groups.length - 5))} பேர்` : "";
  return `${title} மொத்தம் ${toTamilDigits(String(groups.length))} பேருக்கு ₹${tamilAmount(total)}. ${names}${more}.`;
};

// ---------------------------------------------------------------------------
// Gold (nagai) helpers
// ---------------------------------------------------------------------------

const tamilGrams = (value: number): string => toTamilDigits(String(Math.round(Number(value ?? 0) * 100) / 100));

const amountLabel = (value: number, kind: "moi" | "gold"): string =>
  kind === "gold" ? `${tamilGrams(value)} கிராம் நகை` : `₹${tamilAmount(value)} மொய்`;

const summarizeRows = (rows: any[], kind: "moi" | "gold", maxGroups = 8): string => {
  const groups = groupRowsByPerson(rows);
  const parts = groups.slice(0, maxGroups).map((group) => {
    const name = group[0].person;
    const pending = pendingRows(group, kind);
    const settled = group.filter((row) => row.status === "settled" || sumRowBalance(row, kind) === 0);
    const received = sumRowsBalance(pending.filter((row) => row.direction === "received"), kind);
    const given = sumRowsBalance(pending.filter((row) => row.direction === "given"), kind);
    const details: string[] = [];
    if (received > 0) details.push(`உங்களுக்கு ${amountLabel(received, kind)} — திரும்ப செய்யணும்`);
    if (given > 0) details.push(`நீங்க ${amountLabel(given, kind)} கொடுத்தீர்கள் — திரும்ப வரணும்`);
    if (!details.length) details.push("தற்போது பாக்கி இல்லை");
    if (settled.length) details.push(`${toTamilDigits(String(settled.length))} பதிவு(கள்) ஏற்கனவே முடிஞ்சது`);
    return `${name} — ${details.join("; ")}`;
  });
  if (groups.length > maxGroups) parts.push(`மற்றும் ${toTamilDigits(String(groups.length - maxGroups))} பேர்`);
  return parts.join(" ");
};

const goldListAnswer = (title: string, rows: any[], emptyText: string): string => {
  const pending = pendingRows(rows, "gold");
  if (!pending.length) return emptyText;
  const groups = groupRowsByPerson(pending);
  const total = sumRowsBalance(pending, "gold");
  const names = groups.slice(0, 5).map((group) => {
    const balance = sumRowsBalance(group, "gold");
    return `${group[0].person} ${tamilGrams(balance)} கிராம்`;
  }).join(", ");
  const more = groups.length > 5 ? `, மற்றும் ${toTamilDigits(String(groups.length - 5))} பேர்` : "";
  return `${title} மொத்தம் ${toTamilDigits(String(groups.length))} பேருக்கு ${tamilGrams(total)} கிராம். ${names}${more}.`;
};

// ---------------------------------------------------------------------------
// Voice command parser — statements like "Sandy ku inaiku naan 8 gram senjirukan"
// become a saved entry. Questions (evlo / yaar / irukka / ?) are never commands.
// ---------------------------------------------------------------------------

const parseVoiceCommand = (q: string, persons: string[]): { kind: "moi" | "gold"; person: string; amount: number; direction: string; date: string; purity: string; item_type: string } | null => {
  const raw = fromTamilDigits(String(q ?? ""));
  const text = voiceNormalize(raw);
  if (!text || /[?？]/.test(raw)) return null;
  const naan = /\bnaan\b/.test(text) || /(?:^| )நான்(?: |$)/.test(text);

  // Questions are never commands, even when speech recognition omits "?".
  const questionWords = [
    "evlo", "yaar", "yaaru", "evar", "sollu", "paaru", "paarunga", "thedu", "find",
    "irukka", "irukkena", "senjirukkena", "vachirukkena", "eppadi", "eppo", "eppa",
    "who", "what", "when", "where", "why", "how",
    "எவ்வளவு", "யார்", "யாரு", "எவர்", "சொல்லு", "பாரு", "தேடு", "எப்படி", "எப்போது", "எங்கே", "ஏன்", "இருக்கா", "செஞ்சிருக்கேனா", "வச்சிருக்கேனா"
  ];
  if (questionWords.some((word) => ` ${text} `.includes(` ${word} `))) return null;
  const ambiguousFirstPerson = /\b(?:vachirukken|senjirukken)\b/.test(text) || /வச்சிருக்கேன்|செஞ்சிருக்கேன்/.test(text);
  if (!naan && ambiguousFirstPerson) return null;
  if (naan && /\bvachirukken\b/.test(text) && !/senj|koduth|kuduth|செஞ்ச|கொடுத்த|குடுத்த/.test(text)) return null;
  if (naan && /வச்சிருக்கேன்/.test(text) && !/செஞ்ச|கொடுத்த|குடுத்த/.test(text)) return null;

  // Ignore an explicit date when looking for the amount. Otherwise a date such
  // as 2026-12-23 could be mistaken for the rupee/gram value.
  const amountText = voiceNormalize(raw.replace(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b/g, " "));
  const gramMatch = amountText.match(/(\d+(?:\.\d+)?)\s*(?:grams?|g|கிராம்)(?:\s|$)/);
  const numbers = Array.from(amountText.matchAll(/\d[\d,]*(?:\.\d+)?/g))
    .map((match) => Number(match[0].replace(/,/g, "")))
    .filter((value) => Number.isFinite(value) && value > 0);
  const labelledAmount = amountText.match(/(\d+(?:\.\d+)?)(?:\s+\d+\s*k)?\s*(?:moi|மொய்|rupees?|rooba|roopai|ரூபாய்|ரூபா)(?:\s|$)/);
  const kind: "moi" | "gold" = gramMatch ? "gold" : "moi";
  const amount = gramMatch ? Number(gramMatch[1]) : labelledAmount ? Number(labelledAmount[1]) : numbers.find((value) => kind === "gold" ? value >= 0.5 : value >= 10) ?? 0;
  if (!amount || amount <= 0) return null;
  if (kind === "moi" && amount < 10) return null;
  if (kind === "gold" && (amount < 0.5 || amount > MAX_GRAMS)) return null;

  // Must sound like a statement of action, not a question.
  const hasVerb = /செஞ்சிருக்கேன்|செஞ்சிருக்கான்|செஞ்சிருக்கா|செஞ்சிருக்கீங்க|செஞ்சேன்|கொடுத்திருக்கேன்|கொடுத்தேன்|குடுத்திருக்கேன்|குடுத்தேன்|வச்சிருக்கேன்|வச்சிருக்கான்|வச்சிருக்கா|வச்சிருக்கீங்க|பதிவு|சேர்|சேர்த்த|எழுது|சேமி|senjirukan|senjirukka|senjirukeen|senjen|koduthirukken|koduthen|kuduthirukken|kuduthen|vachirukken|vachirukkan|vachirukka|vaanginen|add pannu|save pannu|update pannu|podunga|add pannunga|\badd\b|\bsave\b|\bupdate\b|\brecord\b/.test(text);
  if (!hasVerb) return null;

  // Person: known name first, then "X ku ..." / "naan X ku ..." patterns.
  let person = "";
  for (const name of persons) {
    for (const variant of personVariants(name)) {
      if (variant && ` ${text} `.includes(` ${variant} `) && variant.length > person.length) person = name;
    }
  }
  if (!person) {
    // Preserve the speaker's original Latin capitalization when extracting a
    // new name; normalized text is only used for matching and grammar.
    const rawBefore = raw.match(/^(.+?)\s+(?:ku|kuda|kitta|kittadi|kittu|kita|kida|கு|கிட்ட|கிட|கோ)(?=\s|$)/i);
    if (rawBefore) {
      person = rawBefore[1].trim().replace(/^(?:naan|enakku|yenakku|nee|ungal|நான்|எனக்கு)\s+/i, "").trim();
    }
  }
  if (!person) {
    const tokens = text.split(" ").filter(Boolean);
    const markers = new Set(["ku", "kuda", "kitta", "kittadi", "kittu", "kita", "kida", "கு", "கிட்ட", "கிட", "கோ"]);
    const markerIndex = tokens.findIndex((token) => markers.has(token));
    if (markerIndex > 0) {
      const before = tokens.slice(0, markerIndex);
      const leadingStopwords = new Set(["naan", "enakku", "yenakku", "nee", "ungal", "நான்", "எனக்கு"]);
      while (before.length && leadingStopwords.has(before[0])) before.shift();
      person = before.slice(-3).join(" ");
    }
  }
  if (!person || person.length < 2) return null;

  // Direction: "naan ... senjirukan/koduthen" => I gave. "X vachirukkan" => received.
  const gave = (naan && /செஞ்ச|கொடுத்த|குடுத்த|senj|koduth|kuduth/.test(text))
    || /கொடுத்தேன்|குடுத்தேன்|கொடுத்திருக்கேன்|குடுத்திருக்கேன்|\bkoduthen\b|\bkoduthirukken\b|\bkuduthen\b|\bkuduthirukken\b/.test(text);
  const received = !naan && (/வச்சிருக்கான்|வச்சிருக்கா|வாங்கினேன்|\bvachirukkan\b|\bvachirukka\b|\bvaanginen\b/.test(text));
  const direction = gave ? "given" : received ? "received" : naan ? "given" : "received";

  // Date words and explicit ISO dates are supported in voice commands too.
  const explicit = raw.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  const dayFirst = raw.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/);
  let date = indiaDate();
  if (explicit) {
    const candidate = `${explicit[1]}-${explicit[2].padStart(2, "0")}-${explicit[3].padStart(2, "0")}`;
    if (!validDate(candidate)) return null;
    date = candidate;
  } else if (dayFirst) {
    const candidate = `${dayFirst[3]}-${dayFirst[2].padStart(2, "0")}-${dayFirst[1].padStart(2, "0")}`;
    if (!validDate(candidate)) return null;
    date = candidate;
  } else {
    const dayOffset = /நேத்து|\bnethu\b|\bnethru\b|\byesterday\b/.test(text) ? -1 : /நாளைக்கு|\bnaalaiku\b|\bnaalai\b|\btomorrow\b/.test(text) ? 1 : 0;
    date = addDays(date, dayOffset);
  }

  const purity = /24\s*k/.test(text) ? "24K" : /18\s*k/.test(text) ? "18K" : "22K";
  const item_type = /chain|செயின்/.test(text) ? "Chain" : /ring|மோதிரம்/.test(text) ? "Ring" : /bangle|வளையல்/.test(text) ? "Bangle" : /earring|காதணி/.test(text) ? "Earring" : /necklace|நெக்லஸ்|மாலை/.test(text) ? "Necklace" : "";
  const displayName = person.replace(/\b[a-z]/g, (c) => c.toUpperCase());

  return { kind, person: displayName, amount, direction, date, purity, item_type };
};

type MoiDateQuery = { start: string; end: string; label: string };
const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const indiaDate = (date = new Date()): string => new Date(date.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (date: string, offset: number): string => {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + offset));
  return value.toISOString().slice(0, 10);
};
const validDate = (date: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day));
  return value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === day;
};
const getMoiDateQuery = (question: string): MoiDateQuery | null => {
  const raw = fromTamilDigits(String(question ?? ""));
  const explicit = raw.match(/\b(\d{4}[-/]\d{1,2}[-/]\d{1,2})\b/);
  if (explicit) {
    const parts = explicit[1].split(/[-/]/).map(Number);
    const date = `${parts[0]}-${String(parts[1]).padStart(2, "0")}-${String(parts[2]).padStart(2, "0")}`;
    if (validDate(date)) return { start: date, end: date, label: date };
  }
  const dayFirst = raw.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/);
  if (dayFirst) {
    const date = `${dayFirst[3]}-${dayFirst[2].padStart(2, "0")}-${dayFirst[1].padStart(2, "0")}`;
    if (validDate(date)) return { start: date, end: date, label: date };
  }
  const q = voiceNormalize(raw);
  const today = indiaDate();
  const has = (words: string[]) => words.some((word) => ` ${q} `.includes(` ${word} `));
  if (has(["இன்று", "இன்றைய", "இன்றைக்கு", "inaiku", "inaikku", "indru", "inaiya", "today", "today s"])) return { start: today, end: today, label: "இன்று" };
  if (has(["நேத்து", "நேத்தைக்கு", "நேற்றைய", "நேற்றுக்கு", "nethu", "nethru", "nethraiya", "nethraikku", "yesterday"])) {
    const date = addDays(today, -1);
    return { start: date, end: date, label: "நேத்து" };
  }
  if (has(["நாளைக்கு", "நாளைக்கி", "நாளைய", "naalaiku", "naalaikku", "naalai", "naalaiya", "tomorrow"])) {
    const date = addDays(today, 1);
    return { start: date, end: date, label: "நாளைக்கு" };
  }
  if (has(["இந்த வாரம்", "indha vary", "indha valai", "this week"])) {
    const current = new Date(`${today}T00:00:00Z`);
    const mondayOffset = (current.getUTCDay() + 6) % 7;
    const start = addDays(today, -mondayOffset);
    return { start, end: addDays(start, 6), label: "இந்த வாரம்" };
  }
  if (has(["இந்த மாதம்", "indha matham", "this month"])) {
    const start = `${today.slice(0, 7)}-01`;
    const end = addDays(start, 32).slice(0, 7) + "-01";
    return { start, end: addDays(end, -1), label: "இந்த மாதம்" };
  }
  return null;
};
const filterMoiDate = (rows: any[], query: MoiDateQuery | null): any[] => query
  ? rows.filter((row) => {
      const date = String(row.entry_date || row.created_at || "").slice(0, 10);
      return date >= query.start && date <= query.end;
    })
  : rows;

const rowTotal = (row: any, kind: "moi" | "gold"): number =>
  Number(kind === "gold" ? row.grams : row.amount) || 0;

const amountCheckAnswer = (rows: any[], kind: "moi" | "gold", target: number, name: string): string => {
  const pending = pendingRows(rows, kind);
  const groups = groupRowsByPerson(pending);
  const same = (a: number, b: number) => Math.abs(a - b) < 0.001;
  const exactGroup = groups.find((group) => same(sumRowsBalance(group, kind), target));
  const exactRows = pending.filter((row) => same(rowTotal(row, kind), target) || same(sumRowBalance(row, kind), target));
  const hit = exactGroup ?? (exactRows.length ? groupRowsByPerson(exactRows)[0] : null);
  const total = sumRowsBalance(pending, kind);
  if (hit) {
    const count = hit.length > 1 ? ` (${toTamilDigits(String(hit.length))} பதிவுகள்)` : "";
    return `ஆமா, ${name} — ${amountLabel(target, kind)} பதிவு${count} உள்ளது. தற்போதைய மொத்த நிலுவை ${amountLabel(total, kind)}.`;
  }
  const settledHit = rows.some((row) => row.status === "settled" && same(rowTotal(row, kind), target));
  if (settledHit) return `அந்த ${amountLabel(target, kind)} பதிவு ஏற்கனவே முடிஞ்சது. தற்போதைய மொத்த நிலுவை ${amountLabel(total, kind)}.`;
  return `இல்லை, ${name} — ${amountLabel(target, kind)} இல்லை. ${summarizeRows(rows, kind)}`;
};

const personVariants = (person: string): string[] => {
  const key = personKey(person);
  const variants = new Set<string>([voiceNormalize(person), key]);
  for (const [alias, canonical] of Object.entries(PERSON_ALIASES)) {
    if (canonical === key) variants.add(alias);
  }
  return [...variants].map(voiceNormalize).filter(Boolean);
};

const editDistance = (a: string, b: string): number => {
  const left = Array.from(a);
  const right = Array.from(b);
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[right.length];
};

const fuzzyPerson = (persons: string[], text: string): string => {
  const ignored = new Set(["irukka", "irukken", "irukkena", "irukku", "vachirukken", "vachirukkena", "senjirukken", "thedu", "find", "sollu", "paaru", "evlo", "enakku", "yenakku", "naan", "kitta", "kittu", "kita", "kuda"]);
  const tokens = text.split(" ").filter((token) => token.length >= 4 && !ignored.has(token));
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestPerson = "";
  let ambiguous = false;
  for (const person of persons) {
    for (const variant of personVariants(person)) {
      if (variant.includes(" ")) continue;
      const allowance = variant.length >= 8 ? 2 : 1;
      for (const token of tokens) {
        if (Math.abs(token.length - variant.length) > allowance) continue;
        const distance = editDistance(token, variant);
        if (distance === 0 || distance > allowance) continue;
        if (distance < bestDistance) {
          bestDistance = distance;
          bestPerson = person;
          ambiguous = false;
        } else if (distance === bestDistance && personKey(person) !== personKey(bestPerson)) {
          ambiguous = true;
        }
      }
    }
  }
  return ambiguous ? "" : bestPerson;
};

const answerQuestion = async (env: any, user: any, question: string): Promise<any> => {
  const text = voiceNormalize(question);
  const [moiRows, goldRows] = await Promise.all([
    all(env.DB, "SELECT * FROM moi_entries WHERE user_id=? ORDER BY created_at DESC", user.id),
    all(env.DB, "SELECT * FROM gold_entries WHERE user_id=? ORDER BY created_at DESC", user.id)
  ]);
  const persons: string[] = Array.from(new Set([
    ...moiRows.map((row: any) => String(row.person ?? "")),
    ...goldRows.map((row: any) => String(row.person ?? ""))
  ]).values()).filter(Boolean);

  // 0) Voice command — a statement that updates data, e.g.
  //    "Sandy ku inaiku naan 8 gram senjirukan" -> save + confirm.
  const command = parseVoiceCommand(String(question), persons);
  if (command) {
    const payload = { person: command.person, direction: command.direction, entry_date: command.date, source: "voice" };
    if (command.kind === "gold") {
      const row = await insertGoldEntry(env, user, { ...payload, grams: command.amount, purity: command.purity, item_type: command.item_type }, "voice");
      const view = await goldView(env, row);
      const balance = view.balance_grams;
      const answer = `✓ Update panitten! ${command.person}-ku ${tamilGrams(command.amount)} கிராம் நகை (${command.purity}) add panniten. Ippo ${command.person} balance: ${tamilGrams(balance)} கிராம் ${command.direction === "given" ? "thirumba varanum" : "thirumba seiyanum"}.`;
      return { intent: "command_gold", answer_ta: answer, matches: [], created: view, created_kind: "gold" as const };
    }
    const row = await insertEntry(env, user, { ...payload, amount: command.amount }, "voice");
    const view = await moiView(env, row);
    const answer = `✓ Update panitten! ${command.person} ₹${tamilAmount(command.amount)} மொய் add panniten. Ippo ${command.person} balance: ₹${tamilAmount(view.balance)} ${command.direction === "given" ? "thirumba varanum" : "thirumba seiyanum"}.`;
    return { intent: "command_moi", answer_ta: answer, matches: [], created: view, created_kind: "moi" as const };
  }

  const dateQuery = getMoiDateQuery(question);
  const explicitDate = fromTamilDigits(String(question ?? "")).match(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b/);
  if (explicitDate && !dateQuery) {
    return { intent: "invalid_date", answer_ta: "தேதி சரியாக இல்லை. YYYY-MM-DD format-la மறுபடி சொல்லுங்க.", matches: [] };
  }
  const hasMoiWord = /மொய்|மொய்ய|பணம்|moi|rupees?|rooba|roopai|ரூபாய்|ரூபா/.test(text);
  const hasGoldWord = /நகை|நகையை|தங்கம்|கிராம்|nagai|gold|grams?/.test(text);
  const asksOwed = /செய்ய\s*(?:வேண்டும்|வேணும்|ணும்|னும்)|திரும்ப\s*செய்ய\s*(?:வேண்டும்|வேணும்|ணும்|னும்)|திரும்ப செய்யணும்|செய்யணும்|செய்யனும்|தர வேணும்|தரணும்|திரும்ப தர|கொடுக்க\s*(?:வேண்டும்|வேணும்|ணும்|னும்)|தர\s*(?:வேண்டும்|வேணும்|ணும்|னும்)|thirumba seiyanum|thirumbi seiyanum|seiyanum|seiyyanum|thara vendum|thirumba thara|thirumba seiyya|seiyya vendum|koduka\s*(?:vendum|venum)|kodukka\s*(?:vendum|venum)|kodukkanum/.test(text);
  const asksReceivable = /திரும்ப வரணும்|வரணும்|வரனும்|வர\s*(?:வேண்டும்|வேணும்|ணும்|னும்)|திரும்ப வரும்|thirumba varanum|thirumbi varanum|thirumba varum|varanum|thirumba varathu|varum/.test(text);
  const asksSummary = /மொத்தம்|motham|total|summary|ellame|full|overall/.test(text);
  const asksDetail = /கொடுத்து\s*இருக்காங்க|கொடுத்திருக்காங்க|கொடுத்திருக்கின்றனர்|செய்திருக்காங்க|koduthu\s*irukanga|koduthirukanga|koduthirukkanga|செஞ்சிருக்காங்க|செஞ்சிருக்காங்களா|senjirukanga|yaar yaar|ellame sollu|full detail|detailed|அனைத்தும்/.test(text);
  const asksSearch = /தேடு|தெடு|find|search|பற்றி|about|பெயர்|person|phone/.test(text);
  const asksBalance = /(?:enakku|yenakku|enakku|எனக்கு|என்னுடைய).*(?:irukken|irukkena|irukku|irukka|pakki|balance)/.test(text)
    || /(?:enakku|yenakku|enakku|எனக்கு|என்னுடைய).*(?:evlo|எவ்வளவு).*(?:moi|nagai|gold|மொய்|நகை|பணம்|கிராம்)/.test(text)
    || /(?:yaar|yaaru|evar|யார்|யாரு|எவர்).*(?:evlo|எவ்வளவு).*(?:irukken|irukka|irukku|vachirukken|senjirukken|pakki|balance)/.test(text)
    || /(?:yaar|yaaru|evar|யார்|யாரு|எவர்).*(?:evlo|எவ்வளவு).*(?:moi|nagai|gold|மொய்|நகை|பணம்|கிராம்|இருக்க)/.test(text);
  const asksWhat = /என்ன|enna/.test(text);
  const unrelatedQuestion = /eppadi|eppo|எப்படி|எப்போது|வானிலை|weather/.test(text);
  const personBalanceQuestion = /இருக்கிறது|இருக்கிறான்|இருக்கிறாள்|இருக்கிறார்கள்|இருக்கிறேன்|இருக்கிறோம்|இருக்கீங்க|irukkirathu|irukkiranga|irukkiren|irukkiram|irukka|irukken|irukkena|irukku|vachirukken|vachirukkena|senjirukken|senjirukkena|வச்சிருக்கா|வச்சிருக்கேன்|செஞ்சிருக்கேன்|இருக்கா|இருக்கேன்/.test(text);
  const hasDataIntent = hasMoiWord || hasGoldWord || asksOwed || asksReceivable || asksSummary || asksDetail || asksSearch || asksBalance
    || (personBalanceQuestion && !unrelatedQuestion) || (dateQuery && asksWhat)
    || /எவ்வளவு|evlo|thogai|amount|balance|பாக்கி|pakki|thirumba|திரும்ப|entry|entries|record|பதிவு|yaar|yaaru|evar|எவர்|யாரு|யார்|kitta|kittu|kita|கிட்ட|கிட/.test(text)
    || (/\d/.test(text) && !unrelatedQuestion);
  const includeMoi = !hasGoldWord || hasMoiWord;
  const includeGold = !hasMoiWord || hasGoldWord;

  // Find a known person with word boundaries. Try the longest name first so
  // "Ramu Kumar" is not confused with "Ramu". Aliases also make Tamil and
  // Tanglish queries find the same ledger person.
  let matchedPerson = "";
  const sortedPersons = [...persons].sort((a, b) => personKey(b).length - personKey(a).length);
  for (const person of sortedPersons) {
    for (const variant of personVariants(person)) {
      if (variant && ` ${text} `.includes(` ${variant} `)) {
        matchedPerson = person;
        break;
      }
    }
    if (matchedPerson) break;
  }
  if (!matchedPerson) matchedPerson = fuzzyPerson(sortedPersons, text);

  // If the name is new (not in the ledger yet), still understand "X ku ..."
  // and return a useful not-found answer instead of guessing a different intent.
  if (!matchedPerson) {
    const tokens = text.split(" ").filter(Boolean);
    const markers = new Set(["kitta", "kuda", "ku", "kittadi", "kittu", "kita", "kida", "கிட்ட", "கிட", "கு", "கோ"]);
    const markerIndex = tokens.findIndex((token) => markers.has(token));
    const leadingStopwords = new Set(["naan", "enakku", "yenakku", "enakku", "nee", "ungal", "en", "நான்", "எனக்கு", "உன்னுடைய"]);
    if (markerIndex > 0) {
      const before = tokens.slice(0, markerIndex);
      while (before.length && leadingStopwords.has(before[0])) before.shift();
      const candidateTokens = before.slice(-3);
      const candidate = candidateTokens.join(" ");
      const rejected = new Set(["yaar", "yaaru", "evar", "evlo", "sollu", "paaru", "thedu", "find", "யார்", "யாரு", "எவர்", "எவ்வளவு", "சொல்லு", "பாரு", "தேடு"]);
      if (candidate && !candidateTokens.some((token) => rejected.has(token))) matchedPerson = candidate;
    }
  }

  const rowsForPerson = (rows: any[]) => rows.filter((row) => personKey(row.person) === personKey(matchedPerson));
  const personMoiAll = matchedPerson ? rowsForPerson(moiRows) : [];
  const personGoldAll = matchedPerson ? rowsForPerson(goldRows) : [];
  const personMoi = filterMoiDate(personMoiAll, dateQuery);
  const personGold = filterMoiDate(personGoldAll, dateQuery);
  const visibleMoi = includeMoi ? personMoi : [];
  const visibleGold = includeGold ? personGold : [];
  const directName = matchedPerson && (personKey(text) === personKey(matchedPerson) || personVariants(matchedPerson).some((variant) => personKey(text) === personKey(variant)));

  const unknown = () => ({
    intent: "unknown",
    answer_ta: "புரியலை. Moi Book-பற்றி மட்டும் கேள்வி கேளுங்க. எடுத்துக்காட்டு: “Ramu kitta evlo moi?” · “யாருக்கு நகை திரும்ப செய்யணும்?” · “நாளைக்கு என்ன மொய்?”",
    matches: []
  });

  // A person's name alone is a valid lookup, but an unrelated question that
  // happens to contain a name must not return ledger data as if it were an answer.
  if (matchedPerson && !hasDataIntent && !asksSearch && !directName) return unknown();

  // 1) Full detail — both ledgers, grouped once per person.
  if (asksDetail) {
    const detailMoi = includeMoi ? filterMoiDate(moiRows, dateQuery) : [];
    const detailGold = includeGold ? filterMoiDate(goldRows, dateQuery) : [];
    if (!detailMoi.length && !detailGold.length) {
      return { intent: "detail_empty", answer_ta: dateQuery ? `${dateQuery.label}: எந்த மொய்யும் நகையும் இல்லை.` : "இன்னும் எந்த மொய்யும் நகையும் add பண்ணலை. Voice-ல சொல்லுங்க, நான் add பண்றேன்.", matches: [] };
    }
    const parts: string[] = [];
    if (detailMoi.length) parts.push(`மொய் ${toTamilDigits(String(detailMoi.length))} பதிவுகள் (${toTamilDigits(String(groupRowsByPerson(detailMoi).length))} பேர்): ${summarizeRows(detailMoi, "moi")}`);
    if (detailGold.length) parts.push(`நகை ${toTamilDigits(String(detailGold.length))} பதிவுகள் (${toTamilDigits(String(groupRowsByPerson(detailGold).length))} பேர்): ${summarizeRows(detailGold, "gold")}`);
    return { intent: "detail", answer_ta: parts.join(" "), matches: [...detailMoi, ...detailGold] };
  }

  // 2) Person-specific question across both ledgers.
  if (matchedPerson) {
    if (!visibleMoi.length && !visibleGold.length) {
      const kindText = hasGoldWord && !hasMoiWord ? "நகை" : hasMoiWord && !hasGoldWord ? "மொய்" : "மொய்யும் நகையும்";
      return {
        intent: "person_not_found",
        answer_ta: dateQuery ? `${dateQuery.label}: “${matchedPerson}” பற்றி ${kindText} பதிவு இல்லை.` : `“${matchedPerson}” பற்றி ${kindText} பதிவு இல்லை. பேரை மறுபடி சொல்லுங்க.`,
        matches: []
      };
    }

    // Amount/weight checks use current balances, not just the first row. This
    // avoids saying "settled" when another pending entry for the same person exists.
    const withoutDates = String(question ?? "").replace(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b/g, " ");
    const amountText = voiceNormalize(withoutDates);
    const gramMatch = amountText.match(/(\d+(?:\.\d+)?)\s*(?:grams?|g|கிராம்)(?:\s|$)/);
    const gramsInQuestion = gramMatch ? Number(gramMatch[1]) : 0;
    const amountMatch = gramsInQuestion ? null : amountText.match(/\b(\d{2,9})\b/);
    const amountInQuestion = amountMatch ? Number(amountMatch[1]) : 0;
    const checkGold = gramsInQuestion > 0 || (hasGoldWord && !hasMoiWord && amountInQuestion > 0);
    if (checkGold && amountInQuestion > 0 && visibleGold.length) {
      return { intent: "person_gold_check", answer_ta: amountCheckAnswer(visibleGold, "gold", amountInQuestion, matchedPerson), matches: visibleGold };
    }
    if (gramsInQuestion > 0 && visibleGold.length) {
      return { intent: "person_gold_check", answer_ta: amountCheckAnswer(visibleGold, "gold", gramsInQuestion, matchedPerson), matches: visibleGold };
    }
    if (amountInQuestion > 0 && !checkGold && visibleMoi.length) {
      return { intent: "person_amount_check", answer_ta: amountCheckAnswer(visibleMoi, "moi", amountInQuestion, matchedPerson), matches: visibleMoi };
    }

    if (asksOwed || asksReceivable) {
      const direction = asksOwed ? "received" : "given";
      const moiPending = pendingRows(visibleMoi, "moi").filter((row) => row.direction === direction);
      const goldPending = pendingRows(visibleGold, "gold").filter((row) => row.direction === direction);
      const parts: string[] = [];
      if (includeMoi) parts.push(`மொய்: ${listAnswer(`${matchedPerson} — ${asksOwed ? "திரும்ப செய்யணும்" : "திரும்ப வரணும்"}:`, moiPending, "தற்போது மொய் பாக்கி இல்லை.")}`);
      if (includeGold) parts.push(`நகை: ${goldListAnswer(`${matchedPerson} — ${asksOwed ? "திரும்ப செய்யணும்" : "திரும்ப வரணும்"}:`, goldPending, "தற்போது நகை பாக்கி இல்லை.")}`);
      return { intent: asksOwed ? "owed" : "receivable", answer_ta: parts.join(" "), matches: [...moiPending, ...goldPending] };
    }

    const parts: string[] = [];
    if (visibleMoi.length) parts.push(`மொய்: ${summarizeRows(visibleMoi, "moi")}`);
    if (visibleGold.length) parts.push(`நகை: ${summarizeRows(visibleGold, "gold")}`);
    const prefix = dateQuery ? `${dateQuery.label}: ` : "";
    return { intent: "person", answer_ta: prefix + parts.join(" "), matches: [...visibleMoi, ...visibleGold] };
  }

  const datedMoi = filterMoiDate(moiRows, dateQuery);
  const datedGold = filterMoiDate(goldRows, dateQuery);
  const visibleDatedMoi = includeMoi ? datedMoi : [];
  const visibleDatedGold = includeGold ? datedGold : [];

  // 3) Owed / receivable. Without an explicit kind, answer both ledgers and
  // label each one so the response cannot be mistaken for a single ledger total.
  if (asksOwed || asksReceivable) {
    const direction = asksOwed ? "received" : "given";
    const moiPending = pendingRows(visibleDatedMoi, "moi").filter((row) => row.direction === direction);
    const goldPending = pendingRows(visibleDatedGold, "gold").filter((row) => row.direction === direction);
    const parts: string[] = [];
    if (includeMoi) parts.push(`மொய்: ${listAnswer(asksOwed ? "நீங்க திரும்ப செய்யணும்:" : "உங்களுக்கு திரும்ப வரணும்:", moiPending, asksOwed ? "மொய் பாக்கி இல்லை." : "உங்களுக்கு வர வேண்டிய மொய் இல்லை.")}`);
    if (includeGold) parts.push(`நகை: ${goldListAnswer(asksOwed ? "நீங்க நகை திரும்ப செய்யணும்:" : "உங்களுக்கு நகை திரும்ப வரணும்:", goldPending, asksOwed ? "நகை பாக்கி இல்லை." : "உங்களுக்கு வர வேண்டிய நகை இல்லை.")}`);
    const intent = asksOwed ? (includeGold && !includeMoi ? "gold_owed" : "owed") : (includeGold && !includeMoi ? "gold_receivable" : "receivable");
    return { intent, answer_ta: parts.join(" "), matches: [...moiPending, ...goldPending] };
  }

  // 4) Totals / summary, with one count per person rather than one per row.
  if (asksSummary || asksBalance) {
    const summaryPart = (rows: any[], kind: "moi" | "gold") => {
      const pending = pendingRows(rows, kind);
      const owed = pending.filter((row) => row.direction === "received");
      const receivable = pending.filter((row) => row.direction === "given");
      return `நீங்க ${toTamilDigits(String(groupRowsByPerson(owed).length))} பேருக்கு ${amountLabel(sumRowsBalance(owed, kind), kind)} திரும்ப செய்யணும்; உங்களுக்கு ${toTamilDigits(String(groupRowsByPerson(receivable).length))} பேரு ${amountLabel(sumRowsBalance(receivable, kind), kind)} திரும்ப வரணும்.`;
    };
    const parts: string[] = [];
    if (includeMoi) parts.push(`மொய் — ${summaryPart(visibleDatedMoi, "moi")}`);
    if (includeGold) parts.push(`நகை — ${summaryPart(visibleDatedGold, "gold")}`);
    const matches = [
      ...pendingRows(visibleDatedMoi, "moi"),
      ...pendingRows(visibleDatedGold, "gold")
    ];
    return { intent: includeGold && !includeMoi ? "gold_summary" : "summary", answer_ta: parts.join(" "), matches };
  }

  // 5) Date-only questions, e.g. "நாளைக்கு என்ன மொய்?".
  if (dateQuery && hasDataIntent) {
    if (!visibleDatedMoi.length && !visibleDatedGold.length) {
      return { intent: "date_empty", answer_ta: `${dateQuery.label}: எந்த மொய்யும் நகையும் இல்லை.`, matches: [] };
    }
    const parts: string[] = [];
    if (visibleDatedMoi.length) parts.push(`மொய்: ${summarizeRows(visibleDatedMoi, "moi")}`);
    if (visibleDatedGold.length) parts.push(`நகை: ${summarizeRows(visibleDatedGold, "gold")}`);
    return { intent: "date", answer_ta: `${dateQuery.label}: ${parts.join(" ")}`, matches: [...visibleDatedMoi, ...visibleDatedGold] };
  }

  // 6) Explicit name/phone search. Arbitrary unknown questions fall through to
  // the honest unknown response instead of returning a fuzzy, misleading match.
  if (asksSearch) {
    const stopwords = new Set(["thedu", "find", "search", "about", "person", "phone", "பற்றி", "தேடு", "பெயர்", "மொய்", "நகை", "gold", "nagai", "evlo", "எவ்வளவு"]);
    const tokens = text.split(" ").filter((token) => token.length >= 2 && !stopwords.has(token)).slice(0, 3);
    if (tokens.length) {
      const matchesRows = (rows: any[]) => rows.filter((row) => {
        const haystack = `${voiceNormalize(row.person)} ${personKey(row.person)} ${voiceNormalize(row.phone)}`;
        return tokens.some((token) => haystack.includes(token));
      });
      const searchMoi = matchesRows(includeMoi ? moiRows : []);
      const searchGold = matchesRows(includeGold ? goldRows : []);
      if (searchMoi.length || searchGold.length) {
        const parts: string[] = [];
        if (searchMoi.length) parts.push(`மொய்: ${summarizeRows(searchMoi, "moi")}`);
        if (searchGold.length) parts.push(`நகை: ${summarizeRows(searchGold, "gold")}`);
        return { intent: "search", answer_ta: parts.join(" "), matches: [...searchMoi, ...searchGold] };
      }
      return { intent: "search_empty", answer_ta: `“${tokens.join(" ")}” பற்றி எந்த மொய்யும் நகையும் இல்லை.`, matches: [] };
    }
  }

  return unknown();
};

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

const cleanVoiceSettings = (raw: any) => {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const language = (value: any, fallback: string) => ["ta-IN", "en-IN", "en-US", "en-GB"].includes(String(value)) ? String(value) : fallback;
  const bounded = (value: any, fallback: number, min: number, max: number) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  };
  return {
    inputLanguage: language(input.inputLanguage, "ta-IN"),
    language: language(input.language, "ta-IN"),
    voiceURI: String(input.voiceURI ?? "").slice(0, 300),
    rate: bounded(input.rate, 0.95, 0.5, 2),
    volume: bounded(input.volume, 1, 0, 1),
    script: String(input.script ?? "").slice(0, 20000),
    pronunciationTerms: (Array.isArray(input.pronunciationTerms) ? input.pronunciationTerms : []).slice(0, 500).map((term: any, index: number) => ({
      id: String(term?.id ?? `term-${index + 1}`).slice(0, 120),
      script: String(term?.script ?? "").slice(0, 500),
      pronunciation: String(term?.pronunciation ?? "").slice(0, 500),
      enabled: term?.enabled !== false
    }))
  };
};

export const moiRoute = async (request: Request, env: any, parts: string[], method: string, url: URL, user: any): Promise<Response> => {
  // Guest accounts never touch moi data.
  if (String(user?.username ?? "").toLowerCase() === "guest") return secure(fail("Moi Book is private and unavailable in guest mode", 403));

  const sub = parts[2];

  // ---- per-account voice agent settings ------------------------------------
  if (sub === "voice-settings") {
    if (method === "GET") {
      const row = await first(env.DB, "SELECT config_json,updated_at FROM moi_voice_settings WHERE user_id=?", user.id);
      let settings = null;
      if (row) {
        try { settings = cleanVoiceSettings(JSON.parse(String(row.config_json ?? "{}"))); } catch { settings = null; }
      }
      return secure(json({ settings, updated_at: row?.updated_at ?? null }));
    }
    if (method === "PUT" || method === "POST") {
      const data = await bodyOf(request);
      const raw = data.settings ?? data.config ?? data;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return secure(fail("Voice settings must be an object", 422));
      const settings = cleanVoiceSettings(raw);
      await run(
        env.DB,
        "INSERT OR REPLACE INTO moi_voice_settings (user_id,config_json,updated_at) VALUES (?,?,?)",
        user.id,
        JSON.stringify(settings),
        stamp()
      );
      await auditMoi(request, env, user, "moi.voice_settings.update", "voice-settings");
      return secure(json({ settings, updated_at: stamp() }));
    }
    return secure(fail("Not found", 404));
  }

  // ---- summary -------------------------------------------------------------
  if (sub === "summary" && method === "GET") {
    // One aggregate query instead of shipping every row to the worker and
    // reducing it in JS: the ledger can hold thousands of entries, and the
    // summary only ever needs six numbers.
    const row: any = await first(
      env.DB,
      `SELECT
         COALESCE(SUM(CASE WHEN direction='received' AND status='pending' AND amount > returned_amount THEN amount - returned_amount ELSE 0 END), 0) AS owed_total,
         SUM(CASE WHEN direction='received' AND status='pending' THEN 1 ELSE 0 END) AS owed_count,
         COALESCE(SUM(CASE WHEN direction='given' AND status='pending' AND amount > returned_amount THEN amount - returned_amount ELSE 0 END), 0) AS receivable_total,
         SUM(CASE WHEN direction='given' AND status='pending' THEN 1 ELSE 0 END) AS receivable_count,
         SUM(CASE WHEN status='settled' THEN 1 ELSE 0 END) AS settled_count,
         COALESCE(SUM(CASE WHEN status='settled' THEN amount ELSE 0 END), 0) AS settled_total,
         COUNT(*) AS entries_count
       FROM moi_entries WHERE user_id=?`,
      user.id
    ) ?? {};
    return secure(json({
      owed: { count: Number(row.owed_count) || 0, total: Number(row.owed_total) || 0 },
      receivable: { count: Number(row.receivable_count) || 0, total: Number(row.receivable_total) || 0 },
      settled_count: Number(row.settled_count) || 0,
      settled_total: Number(row.settled_total) || 0,
      entries_count: Number(row.entries_count) || 0
    }));
  }

  // ---- events --------------------------------------------------------------
  if (sub === "events") {
    if (method === "GET") {
      const rows = await all(env.DB, "SELECT * FROM moi_events WHERE user_id=? ORDER BY event_date DESC, id DESC", user.id);
      return secure(json(await Promise.all(rows.map((row: any) => eventView(env, row)))));
    }
    if (method === "POST") {
      const data = await bodyOf(request);
      const title = cleanPerson(data.title);
      if (!title) return secure(fail("Event title is required"));
      await run(
        env.DB,
        "INSERT INTO moi_events (user_id,title,kind,event_date,place,notes_enc,created_at) VALUES (?,?,?,?,?,?,?)",
        user.id,
        title,
        cleanKind(data.kind),
        cleanDate(data.event_date),
        String(data.place ?? "").slice(0, 120),
        await encryptSecret(String(data.notes ?? "").slice(0, 500) || null, env.ENCRYPTION_KEY || env.SECRET_KEY),
        stamp()
      );
      await auditMoi(request, env, user, "moi.event.create", title);
      const row = await first(env.DB, "SELECT * FROM moi_events WHERE user_id=? ORDER BY id DESC LIMIT 1", user.id);
      return secure(json(await eventView(env, row), 201));
    }
    const id = Number(parts[3]);
    if (method === "DELETE" && Number.isFinite(id)) {
      await run(env.DB, "DELETE FROM moi_events WHERE id=? AND user_id=?", id, user.id);
      await auditMoi(request, env, user, "moi.event.delete", String(id));
      return secure(empty());
    }
    return secure(fail("Not found", 404));
  }

  // ---- voice/text question + voice update commands ---------------------------
  if (sub === "ask" && method === "POST") {
    const data = await bodyOf(request);
    const question = String(data.question ?? "").trim().slice(0, 500);
    if (!question) return secure(fail("Question is required", 422));
    const result = await answerQuestion(env, user, question);
    await auditMoi(request, env, user, result.created ? "moi.voice.update" : "moi.ask", question.slice(0, 120));
    const matches = await Promise.all(result.matches.map(async (row: any) =>
      row.grams !== undefined && row.amount === undefined ? goldView(env, row) : moiView(env, row)
    ));
    return secure(json({
      answer_ta: result.answer_ta,
      intent: result.intent,
      matches,
      created: result.created ?? null,
      created_kind: result.created_kind ?? null
    }));
  }

  // ---- notebook photo scan: parse OCR text into reviewable entries ----------
  if (sub === "scan" && parts[3] === "parse" && method === "POST") {
    const data = await bodyOf(request);
    const text = String(data.text ?? "");
    if (!text.trim()) return secure(fail("No text received from the photo", 422));
    if (text.length > 200000) return secure(fail("Photo text is too large", 413));
    const entries = parseScanText(text);
    await auditMoi(request, env, user, "moi.scan.parse", `${entries.length} entries`);
    return secure(json({ entries, count: entries.length }));
  }

  // ---- entries ---------------------------------------------------------------
  if (sub === "entries") {
    if (method === "GET") {
      const direction = url.searchParams.get("direction");
      const status = url.searchParams.get("status");
      const eventId = Number(url.searchParams.get("event_id"));
      const q = normalize(url.searchParams.get("q") ?? "");
      const clauses = ["user_id=?"];
      const params: any[] = [user.id];
      if (direction === "received" || direction === "given") { clauses.push("direction=?"); params.push(direction); }
      if (status === "pending" || status === "settled") { clauses.push("status=?"); params.push(status); }
      if (Number.isFinite(eventId) && eventId > 0) { clauses.push("event_id=?"); params.push(eventId); }
      if (q) { clauses.push("(lower(person) LIKE ? OR lower(phone) LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }
      const rows = await all(env.DB, `SELECT * FROM moi_entries WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT 500`, ...params);
      return secure(json(await Promise.all(rows.map((row: any) => moiView(env, row)))));
    }

    if (method === "POST" && parts[3] === "bulk") {
      const data = await bodyOf(request);
      const items = Array.isArray(data.entries) ? data.entries.slice(0, 200) : [];
      let created = 0;
      for (const item of items) {
        if (!cleanPerson(item?.person)) continue;
        if (item?.kind === "gold") {
          if (cleanGrams(item?.grams ?? item?.amount) <= 0) continue;
          await insertGoldEntry(env, user, { ...item, grams: item?.grams ?? item?.amount }, "scan");
        } else {
          if (cleanAmount(item?.amount) <= 0) continue;
          await insertEntry(env, user, item, "scan");
        }
        created += 1;
      }
      await auditMoi(request, env, user, "moi.entries.bulk", `${created} entries`);
      return secure(json({ created }, 201));
    }

    if (method === "POST") {
      const data = await bodyOf(request);
      if (!cleanPerson(data.person)) return secure(fail("Person name is required"));
      if (cleanAmount(data.amount) <= 0) return secure(fail("Amount must be greater than zero"));
      const row = await insertEntry(env, user, data, data.source === "voice" ? "voice" : "manual");
      await auditMoi(request, env, user, "moi.entry.create", String(row?.person ?? ""));
      return secure(json(await moiView(env, row), 201));
    }

    const id = Number(parts[3]);
    if (!Number.isFinite(id) || id <= 0) return secure(fail("Not found", 404));
    const existing = await first(env.DB, "SELECT * FROM moi_entries WHERE id=? AND user_id=?", id, user.id);
    if (!existing) return secure(fail("Entry not found", 404));

    if (method === "PUT") {
      const data = await bodyOf(request);
      const amount = data.amount !== undefined ? cleanAmount(data.amount) : Number(existing.amount);
      const returned = data.returned_amount !== undefined ? Math.min(cleanAmount(data.returned_amount), amount) : Number(existing.returned_amount);
      const status = returned >= amount && amount > 0 ? "settled" : cleanStatus(data.status ?? existing.status);
      await run(
        env.DB,
        `UPDATE moi_entries SET person=?, phone=?, direction=?, amount=?, returned_amount=?, status=?, entry_date=?, notes_enc=?, updated_at=? WHERE id=? AND user_id=?`,
        cleanPerson(data.person ?? existing.person) || existing.person,
        data.phone !== undefined ? cleanPhone(data.phone) : existing.phone,
        data.direction !== undefined ? cleanDirection(data.direction) : existing.direction,
        amount,
        returned,
        status,
        data.entry_date !== undefined ? cleanDate(data.entry_date) : existing.entry_date,
        data.notes !== undefined ? await encryptSecret(String(data.notes).slice(0, 500) || null, env.ENCRYPTION_KEY || env.SECRET_KEY) : existing.notes_enc,
        stamp(),
        id,
        user.id
      );
      await auditMoi(request, env, user, "moi.entry.update", String(existing.person));
      return secure(json(await moiView(env, await first(env.DB, "SELECT * FROM moi_entries WHERE id=?", id))));
    }

    if (method === "DELETE") {
      await run(env.DB, "DELETE FROM moi_entries WHERE id=? AND user_id=?", id, user.id);
      await auditMoi(request, env, user, "moi.entry.delete", String(existing.person));
      return secure(empty());
    }
    return secure(fail("Not found", 404));
  }

  // ---- gold (nagai) entries ----------------------------------------------------
  if (sub === "gold") {
    if (parts[3] === "summary" && method === "GET") {
      // Aggregated in D1 so the gold ledger is never shipped row-by-row just
      // to be totalled in JavaScript.
      const row: any = await first(
        env.DB,
        `SELECT
           COALESCE(ROUND(SUM(CASE WHEN direction='received' AND status='pending' AND grams > returned_grams THEN grams - returned_grams ELSE 0 END), 2), 0) AS owed_total,
           SUM(CASE WHEN direction='received' AND status='pending' THEN 1 ELSE 0 END) AS owed_count,
           COALESCE(ROUND(SUM(CASE WHEN direction='given' AND status='pending' AND grams > returned_grams THEN grams - returned_grams ELSE 0 END), 2), 0) AS receivable_total,
           SUM(CASE WHEN direction='given' AND status='pending' THEN 1 ELSE 0 END) AS receivable_count,
           SUM(CASE WHEN status='settled' THEN 1 ELSE 0 END) AS settled_count,
           COALESCE(ROUND(SUM(CASE WHEN status='settled' THEN grams ELSE 0 END), 2), 0) AS settled_total,
           COUNT(*) AS entries_count
         FROM gold_entries WHERE user_id=?`,
        user.id
      ) ?? {};
      return secure(json({
        owed: { count: Number(row.owed_count) || 0, total: Number(row.owed_total) || 0 },
        receivable: { count: Number(row.receivable_count) || 0, total: Number(row.receivable_total) || 0 },
        settled_count: Number(row.settled_count) || 0,
        settled_total: Number(row.settled_total) || 0,
        entries_count: Number(row.entries_count) || 0
      }));
    }

    if (parts[3] === "entries") {
      if (method === "GET") {
        const direction = url.searchParams.get("direction");
        const status = url.searchParams.get("status");
        const eventId = Number(url.searchParams.get("event_id"));
        const q = normalize(url.searchParams.get("q") ?? "");
        const clauses = ["user_id=?"];
        const params: any[] = [user.id];
        if (direction === "received" || direction === "given") { clauses.push("direction=?"); params.push(direction); }
        if (status === "pending" || status === "settled") { clauses.push("status=?"); params.push(status); }
        if (Number.isFinite(eventId) && eventId > 0) { clauses.push("event_id=?"); params.push(eventId); }
        if (q) { clauses.push("(lower(person) LIKE ? OR lower(phone) LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }
        const rows = await all(env.DB, `SELECT * FROM gold_entries WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT 500`, ...params);
        return secure(json(await Promise.all(rows.map((row: any) => goldView(env, row)))));
      }

      if (method === "POST") {
        const data = await bodyOf(request);
        if (!cleanPerson(data.person)) return secure(fail("Person name is required"));
        if (cleanGrams(data.grams) <= 0) return secure(fail("Grams must be greater than zero"));
        const row = await insertGoldEntry(env, user, data, data.source === "voice" ? "voice" : "manual");
        await auditMoi(request, env, user, "gold.entry.create", String(row?.person ?? ""));
        return secure(json(await goldView(env, row), 201));
      }

      const id = Number(parts[4]);
      if (!Number.isFinite(id) || id <= 0) return secure(fail("Not found", 404));
      const existing = await first(env.DB, "SELECT * FROM gold_entries WHERE id=? AND user_id=?", id, user.id);
      if (!existing) return secure(fail("Entry not found", 404));

      if (method === "PUT") {
        const data = await bodyOf(request);
        const grams = data.grams !== undefined ? cleanGrams(data.grams) : Number(existing.grams);
        const returned = data.returned_grams !== undefined ? Math.min(cleanGrams(data.returned_grams), grams) : Number(existing.returned_grams);
        const status = returned >= grams && grams > 0 ? "settled" : cleanStatus(data.status ?? existing.status);
        await run(
          env.DB,
          `UPDATE gold_entries SET person=?, phone=?, direction=?, grams=?, purity=?, item_type=?, returned_grams=?, status=?, entry_date=?, notes_enc=?, updated_at=? WHERE id=? AND user_id=?`,
          cleanPerson(data.person ?? existing.person) || existing.person,
          data.phone !== undefined ? cleanPhone(data.phone) : existing.phone,
          data.direction !== undefined ? cleanDirection(data.direction) : existing.direction,
          grams,
          data.purity !== undefined ? cleanPurity(data.purity) : existing.purity,
          data.item_type !== undefined ? cleanItemType(data.item_type) : existing.item_type,
          returned,
          status,
          data.entry_date !== undefined ? cleanDate(data.entry_date) : existing.entry_date,
          data.notes !== undefined ? await encryptSecret(String(data.notes).slice(0, 500) || null, env.ENCRYPTION_KEY || env.SECRET_KEY) : existing.notes_enc,
          stamp(),
          id,
          user.id
        );
        await auditMoi(request, env, user, "gold.entry.update", String(existing.person));
        return secure(json(await goldView(env, await first(env.DB, "SELECT * FROM gold_entries WHERE id=?", id))));
      }

      if (method === "DELETE") {
        await run(env.DB, "DELETE FROM gold_entries WHERE id=? AND user_id=?", id, user.id);
        await auditMoi(request, env, user, "gold.entry.delete", String(existing.person));
        return secure(empty());
      }
      return secure(fail("Not found", 404));
    }
  }

  return secure(fail("Not found", 404));
};
