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

// ---------------------------------------------------------------------------
// Notebook photo scan — parse OCR text into structured entries
// ---------------------------------------------------------------------------

const DIRECTION_GIVEN = /கொடுத்த|குடுத்த|கொடுத்தேன்|குடுத்தேன்|koduth|given|kuduth/i;
const DIRECTION_RECEIVED = /வாங்க|வச்ச|வைத்த|vaang|received|vach/i;

export const parseScanText = (rawText: string): { person: string; amount: number; direction: string; phone: string; raw: string }[] => {
  const text = fromTamilDigits(String(rawText ?? ""));
  const lines = text.split(/\r?\n/);
  const entries: { person: string; amount: number; direction: string; phone: string; raw: string }[] = [];

  for (const line of lines) {
    const raw = line.trim();
    if (raw.length < 3) continue;

    const phoneMatch = raw.match(/(?:\+?91[\s-]?)?([6-9]\d{9})\b/);
    const phone = phoneMatch ? phoneMatch[1] : "";

    // Amount: first plausible number (>= 10) that is not a phone number.
    let amount = 0;
    let amountToken = "";
    const numberPattern = /\d[\d,]*(?:\.\d+)?/g;
    let match: RegExpExecArray | null;
    while ((match = numberPattern.exec(raw)) !== null) {
      const token = match[0];
      const value = Number(token.replace(/,/g, ""));
      if (phone && token.replace(/,/g, "") === phone) continue;
      if (value >= 10 && value <= MAX_AMOUNT) {
        amount = Math.round(value);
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
      .replace(/கொடுத்தேன்|குடுத்தேன்|வாங்கினேன்|வச்சிருக்கேன்|கொடுத்த|குடுத்த|வாங்க|வச்ச|koduthen|vaanginen|given|received/gi, " ")
      .replace(/^[\s\-–—•·*|]+/, "")
      .replace(/[\s\-–—•·*|]+$/, "")
      .replace(/\s+/g, " ")
      .trim();
    // Drop trailing serial numbers like "1." left at the start of a line.
    name = name.replace(/^\d{1,3}[\.\)]\s*/, "").trim();
    if (!name || name.length < 2) continue;

    entries.push({ person: name.slice(0, 120), amount, direction, phone, raw });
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

const answerQuestion = async (env: any, user: any, question: string) => {
  const q = normalize(question);
  const persons = (await all(env.DB, "SELECT DISTINCT person FROM moi_entries WHERE user_id=? ORDER BY person LIMIT 500", user.id)).map((row: any) => String(row.person));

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
    if (extracted) matchedPerson = extracted[1].trim();
  }

  const amountInQuestion = (() => {
    const m = q.match(/\b(\d{2,9})\b/);
    return m ? Number(m[1]) : 0;
  })();

  const pending = async (direction: string) =>
    all(env.DB, "SELECT * FROM moi_entries WHERE user_id=? AND direction=? AND status='pending' ORDER BY created_at DESC", user.id, direction);

  // 1) Person-specific question: "Ramu kitta evlo moi vachirukken?" / "already moi vachirukken, paarunga"
  if (matchedPerson) {
    const rows = await all(
      env.DB,
      "SELECT * FROM moi_entries WHERE user_id=? AND lower(person) LIKE ? ORDER BY created_at DESC LIMIT 20",
      user.id,
      `%${matchedPerson}%`
    );
    if (!rows.length) {
      return { intent: "person_not_found", answer_ta: `“${matchedPerson}” அப்படின்னு எந்த மொய்யும் என்கிட்ட இல்லை. பேரை மறுபடி சொல்லுங்க.`, matches: [] };
    }
    if (amountInQuestion > 0) {
      const hit = rows.find((row: any) => Number(row.amount) === amountInQuestion);
      const answer = hit
        ? `ஆமா, ${describeEntry(hit)}`
        : `${rows[0].person} கிட்ட ₹${tamilAmount(amountInQuestion)} மொய் இல்லை. ${describeEntry(rows[0])}`;
      return { intent: "person_amount_check", answer_ta: answer, matches: rows };
    }
    const answer = rows.length === 1 ? describeEntry(rows[0]) : `${rows[0].person} பத்தி ${toTamilDigits(String(rows.length))} பதிவு இருக்கு. ${rows.map(describeEntry).join(" ")}`;
    return { intent: "person", answer_ta: answer, matches: rows };
  }

  // 2) "Yaaruku evlo thirumba seiyanum?" — the core question (Tamil script + Tanglish).
  if (/திரும்ப செய்யணும்|செய்யணும்|தர வேணும்|திரும்ப தர|thirumba seiyanum|seiyanum|seiyyanum|thara vendum|thirumba thara|thirumba seiyya/.test(q)) {
    const rows = await pending("received");
    return {
      intent: "owed",
      answer_ta: listAnswer("நீங்க திரும்ப செய்யணும்:", rows, "நல்ல செய்தி! யாருக்கும் திரும்ப செய்யணும்னு எதுவும் இல்லை. எல்லாம் முடிஞ்சாச்சு."),
      matches: rows
    };
  }

  // 3) "Enakku thirumba evlo varanum?" (Tamil script + Tanglish)
  if (/திரும்ப வரணும்|வரணும்|திரும்ப வரும்|thirumba varanum|thirumba varum|varanum|thirumba varathu/.test(q)) {
    const rows = await pending("given");
    return {
      intent: "receivable",
      answer_ta: listAnswer("உங்களுக்கு திரும்ப வரணும்:", rows, "உங்களுக்கு திரும்ப வரணும்னு எதுவும் இல்லை. எல்லாரும் திரும்ப செஞ்சாச்சு."),
      matches: rows
    };
  }

  // 4) Totals / summary (Tamil script + Tanglish)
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

  // 5) Generic keyword search
  const tokens = q.split(" ").filter((t) => t.length >= 3 && !["moi", "evlo", "yaar", "evar", "sollu", "paarunga", "paaru", "thedu", "find", "மொய்", "எவ்வளவு", "யாரு", "எவர்", "சொல்லு", "பாருங்க", "பாரு", "தேடு", "கிட்ட", "kitta"].includes(t));
  if (tokens.length) {
    const clauses = tokens.slice(0, 3).map(() => "lower(person) LIKE ?").join(" OR ");
    const rows = await all(env.DB, `SELECT * FROM moi_entries WHERE user_id=? AND (${clauses}) ORDER BY created_at DESC LIMIT 20`, user.id, ...tokens.slice(0, 3).map((t) => `%${t}%`));
    if (rows.length) {
      return { intent: "search", answer_ta: rows.map(describeEntry).join(" "), matches: rows };
    }
  }

  return {
    intent: "unknown",
    answer_ta: "புரியலை. “ராமு கிட்ட எவ்வளவு மொய் வச்சிருக்கேன்?” அல்லது “யாருக்கு திரும்ப செய்யணும்?”னு கேளுங்க.",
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

  // ---- voice/text question ---------------------------------------------------
  if (sub === "ask" && method === "POST") {
    const data = await bodyOf(request);
    const question = String(data.question ?? "").trim().slice(0, 500);
    if (!question) return secure(fail("Question is required", 422));
    const result = await answerQuestion(env, user, question);
    await auditMoi(request, env, user, "moi.ask", question.slice(0, 120));
    return secure(json({
      answer_ta: result.answer_ta,
      intent: result.intent,
      matches: await Promise.all(result.matches.map((row: any) => moiView(env, row)))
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
        if (!cleanPerson(item?.person) || cleanAmount(item?.amount) <= 0) continue;
        await insertEntry(env, user, item, "scan");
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

  return secure(fail("Not found", 404));
};
