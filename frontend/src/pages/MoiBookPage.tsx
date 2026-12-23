import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { goldApi, moiApi } from "../services/moi";
import type { GoldEntry, GoldSummary, MoiDirection, MoiEntry, MoiEvent, MoiScannedEntry, MoiSummary } from "../types/moi";

declare global {
  interface Window {
    SpeechRecognition?: any;
    webkitSpeechRecognition?: any;
    Tesseract?: any;
  }
}

const TAMIL_DIGITS = "௦௧௨௩௪௫௬௭௮௯";
const toTamilDigits = (value: string) => value.replace(/[0-9]/g, (ch) => TAMIL_DIGITS[Number(ch)]);
const inr = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN")}`;
const grams = (value: number) => `${Number(value || 0).toLocaleString("en-IN")} கிராம்`;
const today = () => new Date().toISOString().slice(0, 10);

const loadTesseract = (): Promise<any> =>
  new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve(window.Tesseract);
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/tesseract.min.js";
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => reject(new Error("Photo scan library load aagala. Internet connection check pannunga."));
    document.head.appendChild(script);
  });

export function MoiBookPage() {
  const [summary, setSummary] = useState<MoiSummary | null>(null);
  const [entries, setEntries] = useState<MoiEntry[]>([]);
  const [goldSummary, setGoldSummary] = useState<GoldSummary | null>(null);
  const [goldEntries, setGoldEntries] = useState<GoldEntry[]>([]);
  const [events, setEvents] = useState<MoiEvent[]>([]);
  const [search, setSearch] = useState("");
  const [eventFilter, setEventFilter] = useState<number | "">("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [form, setForm] = useState({ person: "", phone: "", direction: "received" as MoiDirection, amount: "", entry_date: today(), event_id: "", notes: "" });
  const [goldForm, setGoldForm] = useState({ person: "", phone: "", direction: "received" as MoiDirection, grams: "", purity: "22K", item_type: "", entry_date: today(), event_id: "", notes: "" });
  const [eventForm, setEventForm] = useState({ title: "", kind: "wedding", event_date: today(), place: "" });

  const [voice, setVoice] = useState({ listening: false, transcript: "", typed: "", answer: "", thinking: false, matches: [] as (MoiEntry | GoldEntry)[], created: null as (MoiEntry | GoldEntry) | null, createdKind: null as "moi" | "gold" | null });
  const [scan, setScan] = useState({ busy: false, progress: 0, status: "", ocrText: "", parsed: [] as MoiScannedEntry[], previewUrl: "", saving: false });
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, list, gs, glist, ev] = await Promise.all([moiApi.summary(), moiApi.entries(), goldApi.summary(), goldApi.entries(), moiApi.events()]);
      setSummary(s);
      setEntries(list);
      setGoldSummary(gs);
      setGoldEntries(glist);
      setEvents(ev);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Data load aagala");
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const flash = (message: string) => { setNotice(message); setError(""); window.setTimeout(() => setNotice(""), 4000); };

  // ---- voice assistant -------------------------------------------------------
  const speak = useCallback((text: string) => {
    try {
      window.speechSynthesis?.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "ta-IN";
      const tamilVoice = window.speechSynthesis?.getVoices().find((v) => v.lang.toLowerCase().startsWith("ta"));
      if (tamilVoice) utterance.voice = tamilVoice;
      utterance.rate = 0.95;
      window.speechSynthesis?.speak(utterance);
    } catch { /* speech is best-effort */ }
  }, []);

  const ask = useCallback(async (question: string) => {
    const q = question.trim();
    if (!q) return;
    setVoice((v) => ({ ...v, thinking: true, answer: "", matches: [], created: null, createdKind: null }));
    try {
      const result = await moiApi.ask(q);
      setVoice((v) => ({ ...v, thinking: false, answer: result.answer_ta, matches: result.matches, created: result.created, createdKind: result.created_kind }));
      speak(result.answer_ta);
      if (result.created) await refresh();
    } catch (reason) {
      setVoice((v) => ({ ...v, thinking: false, answer: reason instanceof Error ? reason.message : "Answer kidaikala" }));
    }
  }, [speak, refresh]);

  const startListening = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setVoice((v) => ({ ...v, answer: "Indha browser-la voice support illa. Keela type panni kelunga." }));
      return;
    }
    const recognition = new Recognition();
    recognition.lang = "ta-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setVoice((v) => ({ ...v, listening: true, transcript: "", answer: "" }));
    recognition.onresult = (event: any) => {
      const text = String(event.results[0][0].transcript || "");
      setVoice((v) => ({ ...v, transcript: text, listening: false }));
      void ask(text);
    };
    recognition.onerror = () => setVoice((v) => ({ ...v, listening: false, answer: "Voice puriyala. Thirumba sollunga, illa type pannunga." }));
    recognition.onend = () => setVoice((v) => ({ ...v, listening: false }));
    try { recognition.start(); } catch { setVoice((v) => ({ ...v, listening: false })); }
  };

  // ---- photo scan ------------------------------------------------------------
  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setScan({ busy: true, progress: 0, status: "Photo padikkiren…", ocrText: "", parsed: [], previewUrl: URL.createObjectURL(file), saving: false });
    try {
      const Tesseract = await loadTesseract();
      const { data } = await Tesseract.recognize(file, "tam+eng", {
        logger: (m: any) => {
          if (m.status === "recognizing text") setScan((s) => ({ ...s, progress: Math.round((m.progress || 0) * 100) }));
        }
      });
      const text = String(data?.text || "");
      const parsed = await moiApi.parseScan(text);
      setScan((s) => ({ ...s, busy: false, status: "", ocrText: text, parsed: parsed.entries }));
      if (!parsed.entries.length) flash("Photo-la irundhu entry eduka mudiyala. Clear-aana photo edunga, illa manual-a add pannunga.");
    } catch (reason) {
      setScan((s) => ({ ...s, busy: false, status: "", ocrText: reason instanceof Error ? reason.message : "Scan fail aachu" }));
    }
  };

  const saveScanned = async () => {
    const valid = scan.parsed.filter((p) => p.person.trim() && Number(p.amount) > 0);
    if (!valid.length) return;
    setScan((s) => ({ ...s, saving: true }));
    try {
      const result = await moiApi.bulkCreate(valid);
      flash(`${result.created} entry save aachu.`);
      setScan({ busy: false, progress: 0, status: "", ocrText: "", parsed: [], previewUrl: "", saving: false });
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Save aagala");
      setScan((s) => ({ ...s, saving: false }));
    }
  };

  // ---- entry actions -----------------------------------------------------------
  const addEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.person.trim() || !(Number(form.amount) > 0)) { setError("Peyar and thogai (amount) kandippa kudunga."); return; }
    try {
      await moiApi.create({
        person: form.person.trim(),
        phone: form.phone.trim(),
        direction: form.direction,
        amount: Number(form.amount),
        entry_date: form.entry_date || null,
        event_id: form.event_id ? Number(form.event_id) : null,
        notes: form.notes.trim()
      });
      flash("Moi entry add aachu.");
      setForm({ person: "", phone: "", direction: "received", amount: "", entry_date: today(), event_id: "", notes: "" });
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Add aagala");
    }
  };

  const settle = async (entry: MoiEntry) => {
    try {
      await moiApi.update(entry.id, { returned_amount: entry.amount, status: "settled" });
      flash(`${entry.person} — thirumba seiyya mudinjidhu.`);
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Update aagala"); }
  };

  const unsettle = async (entry: MoiEntry) => {
    try {
      await moiApi.update(entry.id, { returned_amount: 0, status: "pending" });
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Update aagala"); }
  };

  const remove = async (entry: MoiEntry) => {
    if (!window.confirm(`${entry.person} entry-a delete pannalama?`)) return;
    try { await moiApi.remove(entry.id); flash("Entry delete aachu."); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Delete aagala"); }
  };

  // ---- gold (nagai) actions ------------------------------------------------------
  const addGold = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!goldForm.person.trim() || !(Number(goldForm.grams) > 0)) { setError("Peyar and gram kandippa kudunga."); return; }
    try {
      await goldApi.create({
        person: goldForm.person.trim(),
        phone: goldForm.phone.trim(),
        direction: goldForm.direction,
        grams: Number(goldForm.grams),
        purity: goldForm.purity,
        item_type: goldForm.item_type.trim(),
        entry_date: goldForm.entry_date || null,
        event_id: goldForm.event_id ? Number(goldForm.event_id) : null,
        notes: goldForm.notes.trim()
      });
      flash("Nagai entry add aachu.");
      setGoldForm({ person: "", phone: "", direction: "received", grams: "", purity: "22K", item_type: "", entry_date: today(), event_id: "", notes: "" });
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Add aagala");
    }
  };

  const settleGold = async (entry: GoldEntry) => {
    try {
      await goldApi.update(entry.id, { returned_grams: entry.grams, status: "settled" });
      flash(`${entry.person} — nagai thirumba seiyya mudinjidhu.`);
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Update aagala"); }
  };

  const unsettleGold = async (entry: GoldEntry) => {
    try {
      await goldApi.update(entry.id, { returned_grams: 0, status: "pending" });
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Update aagala"); }
  };

  const removeGold = async (entry: GoldEntry) => {
    if (!window.confirm(`${entry.person} nagai entry-a delete pannalama?`)) return;
    try { await goldApi.remove(entry.id); flash("Entry delete aachu."); await refresh(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Delete aagala"); }
  };

  const addEvent = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!eventForm.title.trim()) return;
    try {
      await moiApi.createEvent({ title: eventForm.title.trim(), kind: eventForm.kind, event_date: eventForm.event_date || null, place: eventForm.place.trim() });
      flash("Function add aachu.");
      setEventForm({ title: "", kind: "wedding", event_date: today(), place: "" });
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Add aagala"); }
  };

  const removeEvent = async (id: number) => {
    if (!window.confirm("Indha function-a delete pannalama? Entries irundha apdiye irukkum.")) return;
    try { await moiApi.removeEvent(id); await refresh(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Delete aagala"); }
  };

  // ---- derived lists -----------------------------------------------------------
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) =>
      (!q || e.person.toLowerCase().includes(q) || e.phone.includes(q)) &&
      (eventFilter === "" || e.event_id === eventFilter)
    );
  }, [entries, search, eventFilter]);

  const owed = visible.filter((e) => e.direction === "received" && e.status === "pending");
  const receivable = visible.filter((e) => e.direction === "given" && e.status === "pending");
  const settled = visible.filter((e) => e.status === "settled");
  const goldVisible = goldEntries.filter((e) =>
    (!search.trim() || e.person.toLowerCase().includes(search.trim().toLowerCase()) || e.phone.includes(search.trim())) &&
    (eventFilter === "" || e.event_id === eventFilter)
  );
  const goldOwed = goldVisible.filter((e) => e.direction === "received" && e.status === "pending");
  const goldReceivable = goldVisible.filter((e) => e.direction === "given" && e.status === "pending");
  const goldSettled = goldVisible.filter((e) => e.status === "settled");
  const eventTitle = (id: number | null) => events.find((e) => e.id === id)?.title || "";

  const renderEntry = (entry: MoiEntry, bold: boolean) => (
    <li key={entry.id} className={`moi-row${bold ? " moi-row-owed" : ""}${entry.status === "settled" ? " moi-row-settled" : ""}`}>
      <div className="moi-row-main">
        <strong>{entry.person}</strong>
        <span className="moi-amount">{inr(entry.amount)}</span>
        {entry.balance > 0 && entry.status === "pending" && <span className="moi-balance">Balance: {inr(entry.balance)}</span>}
        {entry.status === "settled" && <span className="moi-settled-tag">✓ முடிஞ்சாச்சு</span>}
      </div>
      <div className="moi-row-meta">
        {entry.phone && <span>📞 {entry.phone}</span>}
        {entry.entry_date && <span>📅 {entry.entry_date}</span>}
        {eventTitle(entry.event_id) && <span>🎉 {eventTitle(entry.event_id)}</span>}
        {entry.source !== "manual" && <span>({entry.source === "scan" ? "photo scan" : "voice"})</span>}
        {entry.notes && <span>📝 {entry.notes}</span>}
      </div>
      <div className="moi-row-actions">
        {entry.status === "pending"
          ? <button type="button" className="moi-btn moi-btn-settle" onClick={() => void settle(entry)}>✓ திரும்ப செஞ்சாச்சு</button>
          : <button type="button" className="moi-btn" onClick={() => void unsettle(entry)}>↩ திரும்ப எடு</button>}
        <button type="button" className="moi-btn moi-btn-danger" onClick={() => void remove(entry)}>🗑</button>
      </div>
    </li>
  );

  const renderGoldEntry = (entry: GoldEntry, bold: boolean) => (
    <li key={entry.id} className={`moi-row${bold ? " moi-row-owed" : ""}${entry.status === "settled" ? " moi-row-settled" : ""}`}>
      <div className="moi-row-main">
        <strong>{entry.person}</strong>
        <span className="moi-amount">{grams(entry.grams)} · {entry.purity}</span>
        {entry.balance_grams > 0 && entry.status === "pending" && <span className="moi-balance">Balance: {grams(entry.balance_grams)}</span>}
        {entry.status === "settled" && <span className="moi-settled-tag">✓ முடிஞ்சாச்சு</span>}
      </div>
      <div className="moi-row-meta">
        {entry.item_type && <span>💍 {entry.item_type}</span>}
        {entry.phone && <span>📞 {entry.phone}</span>}
        {entry.entry_date && <span>📅 {entry.entry_date}</span>}
        {eventTitle(entry.event_id) && <span>🎉 {eventTitle(entry.event_id)}</span>}
        {entry.source !== "manual" && <span>({entry.source === "scan" ? "photo scan" : "voice"})</span>}
        {entry.notes && <span>📝 {entry.notes}</span>}
      </div>
      <div className="moi-row-actions">
        {entry.status === "pending"
          ? <button type="button" className="moi-btn moi-btn-settle" onClick={() => void settleGold(entry)}>✓ திரும்ப செஞ்சாச்சு</button>
          : <button type="button" className="moi-btn" onClick={() => void unsettleGold(entry)}>↩ திரும்ப எடு</button>}
        <button type="button" className="moi-btn moi-btn-danger" onClick={() => void removeGold(entry)}>🗑</button>
      </div>
    </li>
  );

  return (
    <div className="moi-page">
      <header className="moi-header">
        <div>
          <span className="moi-eyebrow">🪙 BALA SOFTWARE · TAMIL NADU SPECIAL</span>
          <h1>மொய் புக் <small>Moi Book</small></h1>
          <p>“யாருக்கு எவ்வளவு திரும்ப செய்யணும்” — மொய் + நகை (gold) ரெண்டுமே ஒரே இடத்தில், ஒரே AI bot. Voice-ல கேளுங்க, voice-லயே add பண்ணுங்க, photo எடுத்து scan பண்ணுங்க.</p>
        </div>
        <div className="moi-secure-badge">🔒 Private · உங்க data உங்களுக்கு மட்டும்</div>
      </header>

      {notice && <div className="moi-notice" role="status">{notice}</div>}
      {error && <div className="moi-error" role="alert">{error}</div>}

      {/* Summary */}
      <section className="moi-summary-grid" aria-label="Summary">
        <article className="moi-card moi-card-owed">
          <span className="moi-card-label">⚠️ நான் திரும்ப செய்யணும்</span>
          <strong className="moi-card-value">{summary ? toTamilDigits(String(summary.owed.total)) : "–"}</strong>
          <span className="moi-card-sub">{summary ? `${summary.owed.count} பேர் · ${inr(summary.owed.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-receivable">
          <span className="moi-card-label">💰 எனக்கு திரும்ப வரணும்</span>
          <strong className="moi-card-value">{summary ? toTamilDigits(String(summary.receivable.total)) : "–"}</strong>
          <span className="moi-card-sub">{summary ? `${summary.receivable.count} பேர் · ${inr(summary.receivable.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-settled">
          <span className="moi-card-label">✓ முடிஞ்சாச்சு</span>
          <strong className="moi-card-value">{summary ? toTamilDigits(String(summary.settled_count)) : "–"}</strong>
          <span className="moi-card-sub">{summary ? `${inr(summary.settled_total)} settled` : "Loading…"}</span>
        </article>
      </section>

      {/* Voice assistant */}
      <section className="moi-card moi-voice-card" aria-label="Voice assistant">
        <h2>🎤 Voice Assistant <small>தமிழ்ல கேளுங்க · add-ம் பண்ணுங்க</small></h2>
        <p className="moi-hint">கேள்வி: “ராமு கிட்ட எவ்வளவு மொய்?” · “யாருக்கு நகை திரும்ப செய்யணும்?” · “யார் யார் இதுவரைக்கும் செஞ்சிருக்காங்க?”<br />Add பண்ண: “Sandy ku inaiku naan 8 gram senjirukan” · “Ramu ku 5000 rooba moi vachirukkan” — சொன்ன உடனே data update aagi, “update panitten” nu sollum.</p>
        <div className="moi-voice-controls">
          <button type="button" className={`moi-mic${voice.listening ? " listening" : ""}`} onClick={startListening} disabled={voice.thinking}>
            {voice.listening ? "🔴 கேக்குறேன்… சொல்லுங்க" : "🎤 பேசுங்க"}
          </button>
          <form className="moi-typed" onSubmit={(e) => { e.preventDefault(); void ask(voice.typed); }}>
            <input value={voice.typed} onChange={(e) => setVoice((v) => ({ ...v, typed: e.target.value }))} placeholder="Type panni kelunga… (e.g. Ramu kitta evlo moi?)" aria-label="Type your question" />
            <button type="submit" className="moi-btn moi-btn-primary" disabled={voice.thinking}>{voice.thinking ? "தேடுறேன்…" : "கேளு"}</button>
          </form>
        </div>
        {voice.transcript && <p className="moi-transcript">நீங்க சொன்னது: “{voice.transcript}”</p>}
        {voice.answer && (
          <div className="moi-answer">
            <p>{voice.answer}</p>
            <button type="button" className="moi-btn" onClick={() => speak(voice.answer)}>🔊 மறுபடி கேளு</button>
            {voice.created && (
              <div className="moi-created" role="status">
                <strong>✓ புது entry save aachu:</strong>{" "}
                {"grams" in voice.created
                  ? `${voice.created.person} · ${grams(voice.created.grams)} நகை (${voice.created.purity}) · ${voice.created.direction === "received" ? "அவரு வச்சாரு" : "நீங்க கொடுத்தீங்க"} · ${voice.created.entry_date || ""}`
                  : `${voice.created.person} · ${inr(voice.created.amount)} மொய் · ${voice.created.direction === "received" ? "அவரு வச்சாரு" : "நீங்க கொடுத்தீங்க"} · ${voice.created.entry_date || ""}`}
              </div>
            )}
            {voice.matches.length > 0 && (
              <ul className="moi-matches">
                {voice.matches.slice(0, 8).map((m) => (
                  <li key={`${"grams" in m ? "g" : "m"}-${m.id}`}>
                    <strong>{m.person}</strong> · {"grams" in m ? `${grams(m.grams)} நகை (${m.purity})` : inr(m.amount)} · {m.direction === "received" ? "அவரு வச்சாரு → நீங்க திரும்ப செய்யணும்" : "நீங்க கொடுத்தீங்க → அவரு திரும்ப செய்யணும்"} · {m.status === "settled" ? "✓ முடிஞ்சாச்சு" : "Pending"}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Photo scan */}
      <section className="moi-card" aria-label="Photo scan">
        <h2>📷 Notebook Photo Scan <small>photo எடுத்தா auto entry</small></h2>
        <p className="moi-hint">Moi notebook page-ஓட photo எடுங்க. எழுத்து தானா read பண்ணி entry ஆக்கும். Save பண்ணும் முன்னாடி நீங்க check பண்ணலாம் — mistake வராது.</p>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onPhoto(e.target.files?.[0])} />
        <button type="button" className="moi-btn moi-btn-primary moi-scan-btn" onClick={() => fileRef.current?.click()} disabled={scan.busy}>
          {scan.busy ? `Scan ஆகுது… ${scan.progress}%` : "📸 Photo எடு / Upload பண்ணு"}
        </button>
        {scan.busy && <div className="moi-progress"><i style={{ width: `${scan.progress}%` }} /></div>}
        {scan.previewUrl && <img className="moi-preview" src={scan.previewUrl} alt="Scanned notebook photo" />}
        {scan.ocrText && !scan.busy && (
          <details className="moi-ocr">
            <summary>Scan ஆன text பாரு</summary>
            <pre>{scan.ocrText}</pre>
          </details>
        )}
        {scan.parsed.length > 0 && (
          <div className="moi-parsed">
            <h3>கிடைச்ச entry-கள் — check பண்ணிட்டு save பண்ணுங்க ({scan.parsed.length})</h3>
            <table className="moi-table">
              <thead><tr><th>பெயர்</th><th>{`தொகை (₹ / கிராம்)`}</th><th>மொய் / நகை</th><th>வகை</th><th></th></tr></thead>
              <tbody>
                {scan.parsed.map((p, i) => (
                  <tr key={i}>
                    <td><input value={p.person} onChange={(e) => setScan((s) => ({ ...s, parsed: s.parsed.map((x, j) => j === i ? { ...x, person: e.target.value } : x) }))} aria-label="Person name" /></td>
                    <td><input type="number" min="0" step={p.kind === "gold" ? "0.1" : "1"} value={p.amount} onChange={(e) => setScan((s) => ({ ...s, parsed: s.parsed.map((x, j) => j === i ? { ...x, amount: Number(e.target.value) } : x) }))} aria-label="Amount" /></td>
                    <td>
                      <select value={p.kind} onChange={(e) => setScan((s) => ({ ...s, parsed: s.parsed.map((x, j) => j === i ? { ...x, kind: e.target.value as "moi" | "gold" } : x) }))} aria-label="Moi or gold">
                        <option value="moi">🪙 மொய் (₹)</option>
                        <option value="gold">💍 நகை (கிராம்)</option>
                      </select>
                    </td>
                    <td>
                      <select value={p.direction} onChange={(e) => setScan((s) => ({ ...s, parsed: s.parsed.map((x, j) => j === i ? { ...x, direction: e.target.value as MoiDirection } : x) }))} aria-label="Direction">
                        <option value="received">அவரு வச்சாரு (நான் திரும்ப செய்யணும்)</option>
                        <option value="given">நான் கொடுத்தேன் (அவரு திரும்ப செய்யணும்)</option>
                      </select>
                    </td>
                    <td><button type="button" className="moi-btn moi-btn-danger" onClick={() => setScan((s) => ({ ...s, parsed: s.parsed.filter((_, j) => j !== i) }))}>🗑</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="moi-btn moi-btn-primary" onClick={() => void saveScanned()} disabled={scan.saving}>
              {scan.saving ? "Save ஆகுது…" : "✓ எல்லாம் Save பண்ணு"}
            </button>
          </div>
        )}
      </section>

      {/* Add entry */}
      <section className="moi-card" aria-label="Add entry">
        <h2>➕ புது Moi Add பண்ணு</h2>
        <form className="moi-form" onSubmit={(e) => void addEntry(e)}>
          <label>பெயர் (Name)<input value={form.person} onChange={(e) => setForm({ ...form, person: e.target.value })} placeholder="e.g. ராமு / Ramu" required /></label>
          <label>தொகை ₹ (Amount)<input type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="5000" required /></label>
          <label>வகை
            <select value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value as MoiDirection })}>
              <option value="received">அவரு எனக்கு மொய் வச்சாரு → நான் திரும்ப செய்யணும்</option>
              <option value="given">நான் அவருக்கு மொய் கொடுத்தேன் → அவரு திரும்ப செய்யணும்</option>
            </select>
          </label>
          <label>Phone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="10-digit" inputMode="numeric" /></label>
          <label>தேதி (Date)<input type="date" value={form.entry_date} onChange={(e) => setForm({ ...form, entry_date: e.target.value })} /></label>
          <label>Function
            <select value={form.event_id} onChange={(e) => setForm({ ...form, event_id: e.target.value })}>
              <option value="">— எதுவும் இல்லை —</option>
              {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
          </label>
          <label className="moi-form-wide">குறிப்பு (Notes)<input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional" /></label>
          <button type="submit" className="moi-btn moi-btn-primary">✓ Add பண்ணு</button>
        </form>
      </section>

      {/* Events */}
      <section className="moi-card" aria-label="Events">
        <h2>🎉 Functions</h2>
        <form className="moi-form" onSubmit={(e) => void addEvent(e)}>
          <label>Function பெயர்<input value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} placeholder="e.g. மகள் கல்யாணம்" required /></label>
          <label>வகை
            <select value={eventForm.kind} onChange={(e) => setEventForm({ ...eventForm, kind: e.target.value })}>
              <option value="wedding">கல்யாணம் (Wedding)</option>
              <option value="funeral">இழவு (Funeral)</option>
              <option value="birthday">பிறந்தநாள் (Birthday)</option>
              <option value="other">மற்றவை (Other)</option>
            </select>
          </label>
          <label>தேதி<input type="date" value={eventForm.event_date} onChange={(e) => setEventForm({ ...eventForm, event_date: e.target.value })} /></label>
          <label>இடம்<input value={eventForm.place} onChange={(e) => setEventForm({ ...eventForm, place: e.target.value })} placeholder="Place" /></label>
          <button type="submit" className="moi-btn moi-btn-primary">✓ Add</button>
        </form>
        {events.length > 0 && (
          <ul className="moi-events">
            {events.map((ev) => (
              <li key={ev.id}><strong>{ev.title}</strong> · {ev.kind} · {ev.event_date || "—"} {ev.place && `· ${ev.place}`}
                <button type="button" className="moi-btn moi-btn-danger" onClick={() => void removeEvent(ev.id)}>🗑</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Lists */}
      <section className="moi-card" aria-label="Moi lists">
        <h2>📋 Moi Lists</h2>
        <div className="moi-filters">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 பெயர் / phone தேடு…" aria-label="Search entries" />
          <select value={eventFilter} onChange={(e) => setEventFilter(e.target.value === "" ? "" : Number(e.target.value))} aria-label="Filter by function">
            <option value="">எல்லா function-ம்</option>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
          </select>
        </div>

        <h3 className="moi-list-title moi-list-title-owed">⚠️ நான் திரும்ப செய்யணும் ({owed.length}) — Bold-ஆ highlight பண்ணிருக்கு</h3>
        {owed.length ? <ul className="moi-list">{owed.map((e) => renderEntry(e, true))}</ul> : <p className="moi-empty">இப்போ யாருக்கும் திரும்ப செய்யணும்னு இல்லை. 🎉</p>}

        <h3 className="moi-list-title moi-list-title-receivable">💰 எனக்கு திரும்ப வரணும் ({receivable.length})</h3>
        {receivable.length ? <ul className="moi-list">{receivable.map((e) => renderEntry(e, false))}</ul> : <p className="moi-empty">உங்களுக்கு திரும்ப வரணும்னு எதுவும் இல்லை.</p>}

        {settled.length > 0 && (
          <>
            <h3 className="moi-list-title">✓ முடிஞ்சாச்சு ({settled.length})</h3>
            <ul className="moi-list">{settled.map((e) => renderEntry(e, false))}</ul>
          </>
        )}
      </section>

      {/* Gold (nagai) summary */}
      <section className="moi-summary-grid" aria-label="Gold summary">
        <article className="moi-card moi-card-owed">
          <span className="moi-card-label">💍 நகை — நான் திரும்ப செய்யணும்</span>
          <strong className="moi-card-value">{goldSummary ? toTamilDigits(String(goldSummary.owed.total)) : "–"}</strong>
          <span className="moi-card-sub">{goldSummary ? `${goldSummary.owed.count} பேர் · ${grams(goldSummary.owed.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-receivable">
          <span className="moi-card-label">💍 நகை — எனக்கு திரும்ப வரணும்</span>
          <strong className="moi-card-value">{goldSummary ? toTamilDigits(String(goldSummary.receivable.total)) : "–"}</strong>
          <span className="moi-card-sub">{goldSummary ? `${goldSummary.receivable.count} பேர் · ${grams(goldSummary.receivable.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-settled">
          <span className="moi-card-label">✓ நகை முடிஞ்சாச்சு</span>
          <strong className="moi-card-value">{goldSummary ? toTamilDigits(String(goldSummary.settled_count)) : "–"}</strong>
          <span className="moi-card-sub">{goldSummary ? `${grams(goldSummary.settled_total)} settled` : "Loading…"}</span>
        </article>
      </section>

      {/* Add gold entry */}
      <section className="moi-card" aria-label="Add gold entry">
        <h2>💍 புது நகை (Gold) Add பண்ணு</h2>
        <form className="moi-form" onSubmit={(e) => void addGold(e)}>
          <label>பெயர் (Name)<input value={goldForm.person} onChange={(e) => setGoldForm({ ...goldForm, person: e.target.value })} placeholder="e.g. Sandy" required /></label>
          <label>எடை (கிராம்)<input type="number" min="0.1" step="0.1" value={goldForm.grams} onChange={(e) => setGoldForm({ ...goldForm, grams: e.target.value })} placeholder="8" required /></label>
          <label>தரம் (Purity)
            <select value={goldForm.purity} onChange={(e) => setGoldForm({ ...goldForm, purity: e.target.value })}>
              <option value="22K">22K</option>
              <option value="24K">24K</option>
              <option value="18K">18K</option>
            </select>
          </label>
          <label>நகை வகை (Item)<input value={goldForm.item_type} onChange={(e) => setGoldForm({ ...goldForm, item_type: e.target.value })} placeholder="Chain / Ring / Bangle" /></label>
          <label>வகை
            <select value={goldForm.direction} onChange={(e) => setGoldForm({ ...goldForm, direction: e.target.value as MoiDirection })}>
              <option value="received">அவரு எனக்கு நகை வச்சாரு → நான் திரும்ப செய்யணும்</option>
              <option value="given">நான் அவருக்கு நகை கொடுத்தேன் → அவரு திரும்ப செய்யணும்</option>
            </select>
          </label>
          <label>Phone<input value={goldForm.phone} onChange={(e) => setGoldForm({ ...goldForm, phone: e.target.value })} placeholder="10-digit" inputMode="numeric" /></label>
          <label>தேதி (Date)<input type="date" value={goldForm.entry_date} onChange={(e) => setGoldForm({ ...goldForm, entry_date: e.target.value })} /></label>
          <label>Function
            <select value={goldForm.event_id} onChange={(e) => setGoldForm({ ...goldForm, event_id: e.target.value })}>
              <option value="">— எதுவும் இல்லை —</option>
              {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
          </label>
          <label className="moi-form-wide">குறிப்பு (Notes)<input value={goldForm.notes} onChange={(e) => setGoldForm({ ...goldForm, notes: e.target.value })} placeholder="Optional" /></label>
          <button type="submit" className="moi-btn moi-btn-primary">✓ நகை Add பண்ணு</button>
        </form>
      </section>

      {/* Gold lists */}
      <section className="moi-card" aria-label="Gold lists">
        <h2>💍 நகை Lists</h2>
        <h3 className="moi-list-title moi-list-title-owed">⚠️ நான் நகை திரும்ப செய்யணும் ({goldOwed.length}) — Bold-ஆ highlight</h3>
        {goldOwed.length ? <ul className="moi-list">{goldOwed.map((e) => renderGoldEntry(e, true))}</ul> : <p className="moi-empty">இப்போ யாருக்கும் நகை திரும்ப செய்யணும்னு இல்லை. 🎉</p>}

        <h3 className="moi-list-title moi-list-title-receivable">💰 எனக்கு நகை திரும்ப வரணும் ({goldReceivable.length})</h3>
        {goldReceivable.length ? <ul className="moi-list">{goldReceivable.map((e) => renderGoldEntry(e, false))}</ul> : <p className="moi-empty">உங்களுக்கு நகை திரும்ப வரணும்னு எதுவும் இல்லை.</p>}

        {goldSettled.length > 0 && (
          <>
            <h3 className="moi-list-title">✓ நகை முடிஞ்சாச்சு ({goldSettled.length})</h3>
            <ul className="moi-list">{goldSettled.map((e) => renderGoldEntry(e, false))}</ul>
          </>
        )}
      </section>
    </div>
  );
}
