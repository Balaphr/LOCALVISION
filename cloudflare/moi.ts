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

const describeEntry = (entry: any): string => {
  const who = entry.person;
  const amount = tamilAmount(Number(entry.amount ?? 0));
  if (entry.direction === "received") {
    if (entry.status === "settled") return `${who} உங்களுக்கு ₹${amount} மொய் வச்சிருந்தாரு. நீங்க திரும்ப செஞ்சாச்சு.`;
    const balance = tamilAmount(Math.max(0, Number(entry.amount ?? 0) - Number(entry.returned_amount ?? 0)));
    return `${who} உங்களுக்கு ₹${amount} மொய் வச்சிருக்காரு. இன்னும் ₹${balance} திரும்ப செய்யணும்.`;
  }
  if (entry.status === "settled") return `நீங்க ${who}-க்கு ₹${amount} மொய் கொடுத்திருந்தீங்க. அவரு திரும்ப செஞ்சாச்சு.`;
  const balance = tamilAmount(Math.max(0, Number(entry.amount ?? 0) - Number(entry.returned_amount ?? 0)));
  return `நீங்க ${who}-க்கு ₹${amount} மொய் கொடுத்திருக்கீங்க. அவரு இன்னும் ₹${balance} திரும்ப செய்யணும்.`;
};

const listAnswer = (title: string, rows: any[], emptyText: string): string => {
  if (!rows.length) return emptyText;
  const total = rows.reduce((sum, row) => sum + Math.max(0, Number(row.amount ?? 0) - Number(row.returned_amount ?? 0)), 0);
  const names = rows.slice(0, 5).map((row) => `${row.person} ₹${tamilAmount(Math.max(0, Number(row.amount ?? 0) - Number(row.returned_amount ?? 0)))}`).join(", ");
  const more = rows.length > 5 ? `, மற்றும் ${toTamilDigits(String(rows.length - 5))} பேர்` : "";
  return `${title} மொத்தம் ${toTamilDigits(String(rows.length))} பேருக்கு ₹${tamilAmount(total)}. ${names}${more}.`;
};

// ---------------------------------------------------------------------------
// Gold (nagai) helpers
// ---------------------------------------------------------------------------

const tamilGrams = (value: number): string => toTamilDigits(String(Math.round(Number(value ?? 0) * 100) / 100));

const describeGold = (entry: any): string => {
  const who = entry.person;
  const grams = tamilGrams(Number(entry.grams ?? 0));
  const item = entry.item_type ? ` (${entry.item_type})` : "";
  if (entry.direction === "received") {
    if (entry.status === "settled") return `${who} உங்களுக்கு ${grams} கிராம் நகை${item} வச்சிருந்தாரு. நீங்க திரும்ப செஞ்சாச்சு.`;
    const balance = tamilGrams(Math.max(0, Number(entry.grams ?? 0) - Number(entry.returned_grams ?? 0)));
    return `${who} உங்களுக்கு ${grams} கிராம் நகை${item} வச்சிருக்காரு. இன்னும் ${balance} கிராம் திரும்ப செய்யணும்.`;
  }
  if (entry.status === "settled") return `நீங்க ${who}-க்கு ${grams} கிராம் நகை${item} கொடுத்திருந்தீங்க. அவரு திரும்ப செஞ்சாச்சு.`;
  const balance = tamilGrams(Math.max(0, Number(entry.grams ?? 0) - Number(entry.returned_grams ?? 0)));
  return `நீங்க ${who}-க்கு ${grams} கிராம் நகை${item} கொடுத்திருக்கீங்க. அவரு இன்னும் ${balance} கிராம் திரும்ப செய்யணும்.`;
};

const goldListAnswer = (title: string, rows: any[], emptyText: string): string => {
  if (!rows.length) return emptyText;
  const total = rows.reduce((sum, row) => sum + Math.max(0, Number(row.grams ?? 0) - Number(row.returned_grams ?? 0)), 0);
  const names = rows.slice(0, 5).map((row) => `${row.person} ${tamilGrams(Math.max(0, Number(row.grams ?? 0) - Number(row.returned_grams ?? 0)))} கிராம்`).join(", ");
  const more = rows.length > 5 ? `, மற்றும் ${toTamilDigits(String(rows.length - 5))} பேர்` : "";
  return `${title} மொத்தம் ${toTamilDigits(String(rows.length))} பேருக்கு ${tamilGrams(total)} கிராம். ${names}${more}.`;
};

// ---------------------------------------------------------------------------
// Voice command parser — statements like "Sandy ku inaiku naan 8 gram senjirukan"
// become a saved entry. Questions (evlo / yaar / irukka / ?) are never commands.
// ---------------------------------------------------------------------------

// Word-boundaried Latin markers: bare "irukka" would match inside "vachirukkan".
const QUESTION_MARKERS = /\bevlo\b|\byaar\b|\bevar\b|\bsollu\b|\bpaaru\b|\bpaarunga\b|\birukka\b|\birukkena\b|senjirukkena|vachirukkena|\?|எவ்வளவு|யாரு|எவர்|சொல்லு|பாரு|இருக்கா|செஞ்சிருக்கேனா|வச்சிருக்கேனா/;

const parseVoiceCommand = (q: string, persons: string[]): { kind: "moi" | "gold"; person: string; amount: number; direction: string; date: string; purity: string; item_type: string } | null => {
  if (QUESTION_MARKERS.test(q)) return null;

  // Amount: gram-suffixed number => gold, otherwise moi rupees.
  const gramMatch = q.match(/(\d+(?:\.\d+)?)\s*(?:கிராம்|grams?|g)\b/);
  const plainMatch = q.match(/(\d+(?:\.\d+)?)/);
  const kind: "moi" | "gold" = gramMatch ? "gold" : "moi";
  const amount = gramMatch ? Number(gramMatch[1]) : plainMatch ? Number(plainMatch[1]) : 0;
  if (!amount || amount <= 0) return null;
  if (kind === "moi" && amount < 10) return null;
  if (kind === "gold" && (amount < 0.5 || amount > MAX_GRAMS)) return null;

  // Must sound like a statement of action, not a question.
  const hasVerb = /செஞ்சிருக்கேன்|செஞ்சிருக்கான்|செஞ்சிருக்கா|செஞ்சேன்|செஞ்சிருக்கீங்க|கொடுத்திருக்கேன்|கொடுத்தேன்|குடுத்திருக்கேன்|குடுத்தேன்|வச்சிருக்கேன்|வச்சிருக்கான்|வச்சிருக்கா|வச்சிருக்கீங்க|senjirukan|senjen|koduthirukken|koduthen|kuduthirukken|vachirukken|vachirukkan|add pannu|save pannu|update pannu|podunga|add pannunga/.test(q);
  if (!hasVerb) return null;

  // Person: known name first, then "X ku ..." / "naan X ku ..." patterns.
  let person = "";
  for (const name of persons) {
    const needle = normalize(name);
    if (needle && q.includes(needle) && needle.length > person.length) person = name;
  }
  if (!person) {
    const beforeKu = q.match(/^(.+?)\s+(?:ku|kuda|kitta|கு|கிட்ட|கிட)(?=$|\s)/);
    const afterNaan = q.match(/\bnaan\s+(.+?)\s+(?:ku|kuda|kitta|கு|கிட்ட|கிட)(?=$|\s)/);
    const raw = (afterNaan ? afterNaan[1] : beforeKu ? beforeKu[1] : "").trim();
    person = raw.replace(/^(inaiku|nethu|naalaiku|today|yesterday)\s+/i, "").trim();
  }
  if (!person || person.length < 2) return null;

  // Direction: "naan ... senjirukan/koduthen" => I gave. "X vachirukkan" => received.
  const direction = /\bnaan\b/.test(q) && /செஞ்ச|கொடுத்த|குடுத்த|senj|koduth|kuduth/.test(q) ? "given" : /வச்சிருக்கான்|வச்சிருக்கா|கொடுத்திருக்கான்|vachirukkan/.test(q) ? "received" : /\bnaan\b/.test(q) ? "given" : "received";

  // Date words.
  const dayOffset = /nethu|நேத்து|yesterday/.test(q) ? -1 : /naalaiku|நாளைக்கு|tomorrow/.test(q) ? 1 : 0;
  const date = new Date(Date.now() + dayOffset * 86400000).toISOString().slice(0, 10);

  const purity = /24\s*k/.test(q) ? "24K" : /18\s*k/.test(q) ? "18K" : "22K";
  const item_type = /chain|செயின்/.test(q) ? "Chain" : /ring|மோதிரம்/.test(q) ? "Ring" : /bangle|வளையல்/.test(q) ? "Bangle" : /earring|காதணி/.test(q) ? "Earring" : /necklace|நெக்லஸ்|மாலை/.test(q) ? "Necklace" : "";
  const displayName = person.replace(/\b[a-z]/g, (c) => c.toUpperCase());

  return { kind, person: displayName, amount, direction, date, purity, item_type };
};

const answerQuestion = async (env: any, user: any, question: string) => {
  const q = normalize(question);
  const [moiPersons, goldPersons] = await Promise.all([
    all(env.DB, "SELECT DISTINCT person FROM moi_entries WHERE user_id=? ORDER BY person LIMIT 500", user.id),
    all(env.DB, "SELECT DISTINCT person FROM gold_entries WHERE user_id=? ORDER BY person LIMIT 500", user.id)
  ]);
  const persons = [...new Set([...moiPersons.map((r: any) => String(r.person)), ...goldPersons.map((r: any) => String(r.person))])];

  // 0) Voice command — a statement that updates data, e.g.
  //    "Sandy ku inaiku naan 8 gram senjirukan" -> save + confirm.
  const command = parseVoiceCommand(q, persons);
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

  // Find a known person mentioned in the question (longest match wins).
  let matchedPerson = "";
  for (const person of persons) {
    const needle = normalize(person);
    if (needle && q.includes(needle) && needle.length > matchedPerson.length) matchedPerson = needle;
    const firstWord = needle.split(" ")[0];
    if (firstWord && firstWord.length >= 3 && q.includes(firstWord) && firstWord.length > matchedPerson.length) matchedPerson = firstWord;
  }
  // Fallback: extract a name before Tamil/Tanglish suffix words.
  if (!matchedPerson) {
    const extracted = q.match(/(?:^|\s)([\u0B80-\u0BFFa-z][\u0B80-\u0BFFa-z ]{1,30}?)\s+(?:கிட்ட|கிட|கு|ஐ|ஆ|யார்|எவர்|இடம்|கோ|kitta|kuda|ku|ai|a|yaar|evar|idam|ko)(?=$|\s)/);
    const candidate = extracted ? extracted[1].trim() : "";
    if (candidate && !["yaar", "evar", "யார்", "எவர்", "ellame", "motham", "total"].includes(candidate)) matchedPerson = candidate;
  }

  const amountInQuestion = (() => {
    const m = q.match(/\b(\d{2,9})\b/);
    return m ? Number(m[1]) : 0;
  })();
  const gramsInQuestion = (() => {
    const m = q.match(/(\d+(?:\.\d+)?)\s*(?:கிராம்|grams?|g)\b/);
    return m ? Number(m[1]) : 0;
  })();
  const wantsGold = /நகை|தங்கம்|கிராம்|nagai|gold|gram/.test(q);

  const pending = async (direction: string) =>
    all(env.DB, "SELECT * FROM moi_entries WHERE user_id=? AND direction=? AND status='pending' ORDER BY created_at DESC", user.id, direction);
  const pendingGold = async (direction: string) =>
    all(env.DB, "SELECT * FROM gold_entries WHERE user_id=? AND direction=? AND status='pending' ORDER BY created_at DESC", user.id, direction);

  // 1) Full detail — "yaar yaar ithu varaikum senjirukanga?" (moi + gold).
  //    Checked before person matching so "yaar" is never taken as a name.
  if (/செஞ்சிருக்காங்க|செஞ்சிருக்காங்களா|senjirukanga|yaar yaar|ellame sollu|full detail|detailed/.test(q)) {
    const [moiAll, goldAll] = await Promise.all([
      all(env.DB, "SELECT * FROM moi_entries WHERE user_id=? ORDER BY created_at DESC LIMIT 100", user.id),
      all(env.DB, "SELECT * FROM gold_entries WHERE user_id=? ORDER BY created_at DESC LIMIT 100", user.id)
    ]);
    if (!moiAll.length && !goldAll.length) {
      return { intent: "detail_empty", answer_ta: "இன்னும் எந்த மொய்யும் நகையும் add பண்ணலை. Voice-ல சொல்லுங்க, நான் add பண்றேன்.", matches: [] };
    }
    const parts: string[] = [];
    if (moiAll.length) parts.push(`மொய் ${toTamilDigits(String(moiAll.length))} பதிவு: ${moiAll.slice(0, 8).map(describeEntry).join(" ")}`);
    if (goldAll.length) parts.push(`நகை ${toTamilDigits(String(goldAll.length))} பதிவு: ${goldAll.slice(0, 8).map(describeGold).join(" ")}`);
    return { intent: "detail", answer_ta: parts.join(" "), matches: [...moiAll, ...goldAll] };
  }

  // 2) Person-specific question across BOTH moi and gold.
  if (matchedPerson) {
    const [moiRows, goldRows] = await Promise.all([
      all(env.DB, "SELECT * FROM moi_entries WHERE user_id=? AND lower(person) LIKE ? ORDER BY created_at DESC LIMIT 20", user.id, `%${matchedPerson}%`),
      all(env.DB, "SELECT * FROM gold_entries WHERE user_id=? AND lower(person) LIKE ? ORDER BY created_at DESC LIMIT 20", user.id, `%${matchedPerson}%`)
    ]);
    if (!moiRows.length && !goldRows.length) {
      return { intent: "person_not_found", answer_ta: `“${matchedPerson}” அப்படின்னு எந்த மொய்யும் நகையும் என்கிட்ட இல்லை. பேரை மறுபடி சொல்லுங்க.`, matches: [] };
    }
    if (gramsInQuestion > 0 && goldRows.length) {
      const hit = goldRows.find((row: any) => Number(row.grams) === gramsInQuestion);
      const answer = hit ? `ஆமா, ${describeGold(hit)}` : `${goldRows[0].person} கிட்ட ${tamilGrams(gramsInQuestion)} கிராம் நகை இல்லை. ${describeGold(goldRows[0])}`;
      return { intent: "person_gold_check", answer_ta: answer, matches: goldRows };
    }
    if (amountInQuestion > 0 && moiRows.length) {
      const hit = moiRows.find((row: any) => Number(row.amount) === amountInQuestion);
      const answer = hit
        ? `ஆமா, ${describeEntry(hit)}`
        : `${moiRows[0].person} கிட்ட ₹${tamilAmount(amountInQuestion)} மொய் இல்லை. ${describeEntry(moiRows[0])}`;
      return { intent: "person_amount_check", answer_ta: answer, matches: moiRows };
    }
    const parts: string[] = [];
    if (moiRows.length) parts.push(moiRows.map(describeEntry).join(" "));
    if (goldRows.length) parts.push(goldRows.map(describeGold).join(" "));
    return { intent: "person", answer_ta: parts.join(" "), matches: [...moiRows, ...goldRows] };
  }

  // 3) Gold owed / receivable / summary.
  if (wantsGold && /திரும்ப செய்யணும்|செய்யணும்|தர வேணும்|திரும்ப தர|thirumba seiyanum|seiyanum|seiyyanum|thara vendum|thirumba thara|thirumba seiyya/.test(q)) {
    const rows = await pendingGold("received");
    return {
      intent: "gold_owed",
      answer_ta: goldListAnswer("நீங்க நகை திரும்ப செய்யணும்:", rows, "நல்ல செய்தி! யாருக்கும் நகை திரும்ப செய்யணும்னு எதுவும் இல்லை."),
      matches: rows
    };
  }
  if (wantsGold && /திரும்ப வரணும்|வரணும்|திரும்ப வரும்|thirumba varanum|thirumba varum|varanum|thirumba varathu/.test(q)) {
    const rows = await pendingGold("given");
    return {
      intent: "gold_receivable",
      answer_ta: goldListAnswer("உங்களுக்கு நகை திரும்ப வரணும்:", rows, "உங்களுக்கு நகை திரும்ப வரணும்னு எதுவும் இல்லை."),
      matches: rows
    };
  }
  if (wantsGold && /மொத்தம்|motham|total|summary|ellame|full/.test(q)) {
    const [owed, receivable] = await Promise.all([pendingGold("received"), pendingGold("given")]);
    const owedTotal = owed.reduce((s: number, r: any) => s + Math.max(0, Number(r.grams) - Number(r.returned_grams)), 0);
    const recvTotal = receivable.reduce((s: number, r: any) => s + Math.max(0, Number(r.grams) - Number(r.returned_grams)), 0);
    return {
      intent: "gold_summary",
      answer_ta: `நகை மொத்தம் நீங்க ${toTamilDigits(String(owed.length))} பேருக்கு ${tamilGrams(owedTotal)} கிராம் திரும்ப செய்யணும். உங்களுக்கு ${toTamilDigits(String(receivable.length))} பேரு ${tamilGrams(recvTotal)} கிராம் திரும்ப செய்யணும்.`,
      matches: [...owed, ...receivable]
    };
  }

  // 4) Moi owed — "Yaaruku evlo thirumba seiyanum?" (Tamil script + Tanglish).
  if (/திரும்ப செய்யணும்|செய்யணும்|தர வேணும்|திரும்ப தர|thirumba seiyanum|seiyanum|seiyyanum|thara vendum|thirumba thara|thirumba seiyya/.test(q)) {
    const rows = await pending("received");
    return {
      intent: "owed",
      answer_ta: listAnswer("நீங்க திரும்ப செய்யணும்:", rows, "நல்ல செய்தி! யாருக்கும் திரும்ப செய்யணும்னு எதுவும் இல்லை. எல்லாம் முடிஞ்சாச்சு."),
      matches: rows
    };
  }

  // 5) Moi receivable — "Enakku thirumba evlo varanum?"
  if (/திரும்ப வரணும்|வரணும்|திரும்ப வரும்|thirumba varanum|thirumba varum|varanum|thirumba varathu/.test(q)) {
    const rows = await pending("given");
    return {
      intent: "receivable",
      answer_ta: listAnswer("உங்களுக்கு திரும்ப வரணும்:", rows, "உங்களுக்கு திரும்ப வரணும்னு எதுவும் இல்லை. எல்லாரும் திரும்ப செஞ்சாச்சு."),
      matches: rows
    };
  }

  // 6) Moi totals / summary
  if (/மொத்தம்|motham|total|summary|ellame|full/.test(q)) {
    const [owed, receivable] = await Promise.all([pending("received"), pending("given")]);
    const owedTotal = owed.reduce((s: number, r: any) => s + Math.max(0, Number(r.amount) - Number(r.returned_amount)), 0);
    const recvTotal = receivable.reduce((s: number, r: any) => s + Math.max(0, Number(r.amount) - Number(r.returned_amount)), 0);
    return {
      intent: "summary",
      answer_ta: `மொத்தம் நீங்க ${toTamilDigits(String(owed.length))} பேருக்கு ₹${tamilAmount(owedTotal)} திரும்ப செய்யணும். உங்களுக்கு ${toTamilDigits(String(receivable.length))} பேரு ₹${tamilAmount(recvTotal)} திரும்ப செய்யணும்.`,
      matches: [...owed, ...receivable]
    };
  }

  // 7) Generic keyword search across both tables
  const tokens = q.split(" ").filter((t) => t.length >= 3 && !["moi", "evlo", "yaar", "evar", "sollu", "paarunga", "paaru", "thedu", "find", "மொய்", "எவ்வளவு", "யாரு", "எவர்", "சொல்லு", "பாருங்க", "பாரு", "தேடு", "கிட்ட", "kitta", "நகை", "தங்கம்", "nagai", "gold"].includes(t));
  if (tokens.length) {
    const clauses = tokens.slice(0, 3).map(() => "lower(person) LIKE ?").join(" OR ");
    const params = tokens.slice(0, 3).map((t) => `%${t}%`);
    const [moiRows, goldRows] = await Promise.all([
      all(env.DB, `SELECT * FROM moi_entries WHERE user_id=? AND (${clauses}) ORDER BY created_at DESC LIMIT 20`, user.id, ...params),
      all(env.DB, `SELECT * FROM gold_entries WHERE user_id=? AND (${clauses}) ORDER BY created_at DESC LIMIT 20`, user.id, ...params)
    ]);
    if (moiRows.length || goldRows.length) {
      const parts: string[] = [];
      if (moiRows.length) parts.push(moiRows.map(describeEntry).join(" "));
      if (goldRows.length) parts.push(goldRows.map(describeGold).join(" "));
      return { intent: "search", answer_ta: parts.join(" "), matches: [...moiRows, ...goldRows] };
    }
  }

  return {
    intent: "unknown",
    answer_ta: "புரியலை. கேள்வி கேளுங்க: “ராமு கிட்ட எவ்வளவு மொய்?” · “யாருக்கு நகை திரும்ப செய்யணும்?” — இல்லை add பண்ண சொல்லுங்க: “Sandy ku inaiku naan 8 gram senjirukan”.",
    matches: []
  };
};

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export const moiRoute = async (request: Request, env: any, parts: string[], method: string, url: URL, user: any): Promise<Response> => {
  // Guest accounts never touch moi data.
  if (String(user?.username ?? "").toLowerCase() === "guest") return secure(fail("Moi Book is private and unavailable in guest mode", 403));

  const sub = parts[2];

  // ---- summary -------------------------------------------------------------
  if (sub === "summary" && method === "GET") {
    const rows = await all(env.DB, "SELECT direction,status,amount,returned_amount FROM moi_entries WHERE user_id=?", user.id);
    const bucket = (direction: string) => {
      const list = rows.filter((r: any) => r.direction === direction && r.status === "pending");
      return {
        count: list.length,
        total: list.reduce((s: number, r: any) => s + Math.max(0, Number(r.amount) - Number(r.returned_amount)), 0)
      };
    };
    const settled = rows.filter((r: any) => r.status === "settled");
    return secure(json({
      owed: bucket("received"),
      receivable: bucket("given"),
      settled_count: settled.length,
      settled_total: settled.reduce((s: number, r: any) => s + Number(r.amount), 0),
      entries_count: rows.length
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
      const rows = await all(env.DB, "SELECT direction,status,grams,returned_grams FROM gold_entries WHERE user_id=?", user.id);
      const bucket = (direction: string) => {
        const list = rows.filter((r: any) => r.direction === direction && r.status === "pending");
        return {
          count: list.length,
          total: Math.round(list.reduce((s: number, r: any) => s + Math.max(0, Number(r.grams) - Number(r.returned_grams)), 0) * 100) / 100
        };
      };
      const settled = rows.filter((r: any) => r.status === "settled");
      return secure(json({
        owed: bucket("received"),
        receivable: bucket("given"),
        settled_count: settled.length,
        settled_total: Math.round(settled.reduce((s: number, r: any) => s + Number(r.grams), 0) * 100) / 100,
        entries_count: rows.length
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
