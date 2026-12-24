import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { goldApi, moiApi } from "../services/moi";
import { authApi } from "../services/api";
import { MoiBookLogo } from "../components/MoiBookLogo";
import { MoiIcon, type MoiIconName } from "../components/MoiIcon";
import { MoiVoiceWidget } from "../components/MoiVoiceWidget";
import { MoiVoiceSettingsPanel } from "../components/MoiVoiceSettingsPanel";
import { MoiThemeSwitcher, useMoiThemeMode } from "../moiTheme";
import { normalizeMoiVoiceConfig, speakMoiVoiceText } from "../moiVoice";
import type { MoiVoiceAgentConfig } from "../types/moiVoice";
import type { User } from "../types/auth";
import type { GoldEntry, GoldSummary, MoiDirection, MoiEntry, MoiEvent, MoiScannedEntry, MoiSummary } from "../types/moi";

declare global {
  interface Window {
    SpeechRecognition?: any;
    webkitSpeechRecognition?: any;
    Tesseract?: any;
  }
}

type VoiceRecognitionSession = {
  recognition: any;
  forceSpeak: boolean;
  cancelled: boolean;
  stopped: boolean;
  transcript: string;
  finalTranscript: string;
  interimTranscript: string;
  submitted: boolean;
  endTimer: number | null;
  submit: (text: string) => void;
  finish: () => void;
};

const voiceRecognitionError = (error?: string): string => {
  if (error === "not-allowed" || error === "service-not-allowed") return "Mic permission kidaikala. Browser settings-la Mic allow pannunga.";
  if (error === "audio-capture") return "Mic kidaikkala. Phone-la mic working-a irukka check pannunga.";
  if (error === "network") return "Voice service connect aagala. Internet check pannunga, illa type panni kelunga.";
  if (error === "language-not-supported") return "Indha browser-la Tamil voice support kidaikkala. English-la speak pannunga, illa type panni kelunga.";
  if (error === "no-speech") return "Mic-la speech kidaikkala. Long press pannu, clear-aana voice-la speak pannunga.";
  return "Voice recognize aagala. Thirumba long press pannunga, illa type panni kelunga.";
};

const looksLikeVoiceQuestion = (value: string): boolean =>
  /[?？]|\b(?:evlo|yaar|yaaru|evar|who|what|when|where|how|balance|total|summary)\b|எவ்வளவு|யார்|யாரு|எவர்|என்ன|பாக்கி/.test(value);

const TAMIL_DIGITS = "௦௧௨௩௪௫௬௭௮௯";
const toTamilDigits = (value: string) => value.replace(/[0-9]/g, (ch) => TAMIL_DIGITS[Number(ch)]);
const inr = (value: number) => `₹${Number(value || 0).toLocaleString("en-IN")}`;
const grams = (value: number) => `${Number(value || 0).toLocaleString("en-IN")} கிராம்`;
const today = () => new Date().toISOString().slice(0, 10);
const readPreference = (key: string) => {
  try { return localStorage.getItem(key) !== "false"; } catch { return true; }
};
const writePreference = (key: string, value: boolean) => {
  try { localStorage.setItem(key, String(value)); } catch { /* preference is best-effort */ }
};

const loadTesseract = (): Promise<any> =>
  new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve(window.Tesseract);
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/tesseract.min.js";
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => reject(new Error("Photo scan library load aagala. Internet connection check pannunga."));
    document.head.appendChild(script);
  });

const MOI_SECTIONS: ReadonlyArray<{ id: string; icon: MoiIconName; label: string }> = [
  { id: "overview", icon: "home", label: "Overview" },
  { id: "voice-section", icon: "mic", label: "Voice AI" },
  { id: "scan-section", icon: "camera", label: "Photo Scan" },
  { id: "add-moi", icon: "plus", label: "Add Moi" },
  { id: "moi-lists", icon: "list", label: "Moi Lists" },
  { id: "gold-section", icon: "gold", label: "Gold Overview" },
  { id: "add-gold", icon: "sparkles", label: "Add Gold" },
  { id: "gold-lists", icon: "chart", label: "Gold Lists" },
  { id: "events-section", icon: "calendar", label: "Functions" },
  { id: "profile-section", icon: "user", label: "Profile" },
  { id: "settings-section", icon: "settings", label: "Settings" }
];

export function MoiBookPage({ user }: { user?: User }) {
  const [moiTheme, setMoiTheme] = useMoiThemeMode();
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
  const [voiceAgentConfig, setVoiceAgentConfig] = useState<MoiVoiceAgentConfig>(() => normalizeMoiVoiceConfig(null));
  const [scan, setScan] = useState({ busy: false, progress: 0, status: "", ocrText: "", confidence: 0, parsed: [] as MoiScannedEntry[], previewUrl: "", saving: false, autoSaved: 0 });
  const fileRef = useRef<HTMLInputElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<VoiceRecognitionSession | null>(null);
  const [menuOpen, setMenuOpen] = useState(() => typeof window === "undefined" || window.innerWidth > 900);
  const [activeSection, setActiveSection] = useState("overview");
  const [accountOpen, setAccountOpen] = useState(false);
  const [voiceReplay, setVoiceReplay] = useState(() => readPreference("moi-voice-replay"));
  const [compactLists, setCompactLists] = useState(() => readPreference("moi-compact-lists"));
  const [autoScanSave, setAutoScanSave] = useState(() => readPreference("moi-auto-scan-save"));
  const [passwordForm, setPasswordForm] = useState({ current: "", next: "" });
  const [passwordBusy, setPasswordBusy] = useState(false);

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
  useEffect(() => {
    let active = true;
    // Do not carry one account's voice configuration into another account.
    setVoiceAgentConfig(normalizeMoiVoiceConfig(null));
    void moiApi.voiceSettings().then(result => {
      if (active) setVoiceAgentConfig(normalizeMoiVoiceConfig(result.settings));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.id]);
  useEffect(() => () => { if (scan.previewUrl) URL.revokeObjectURL(scan.previewUrl); }, [scan.previewUrl]);
  useEffect(() => {
    const onResize = () => { if (window.innerWidth <= 900) setMenuOpen(false); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useLayoutEffect(() => {
    const root = pageRef.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-moi-reveal]"));
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches || !("IntersectionObserver" in window)) {
      items.forEach((item) => item.classList.add("moi-revealed"));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("moi-revealed");
        observer.unobserve(entry.target);
      });
    }, { rootMargin: "0px 0px -40px", threshold: 0 });
    items.forEach((item, index) => {
      item.style.setProperty("--moi-reveal-delay", `${Math.min(index % 4, 3) * 35}ms`);
      observer.observe(item);
    });
    return () => observer.disconnect();
  }, []);

  const flash = (message: string) => { setNotice(message); setError(""); window.setTimeout(() => setNotice(""), 4000); };
  const navigateSection = (id: string) => {
    setActiveSection(id);
    setAccountOpen(false);
    if (window.innerWidth <= 900) setMenuOpen(false);
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };
  const updateVoiceReplay = (value: boolean) => { setVoiceReplay(value); writePreference("moi-voice-replay", value); };
  const updateCompactLists = (value: boolean) => { setCompactLists(value); writePreference("moi-compact-lists", value); };
  const updateAutoScanSave = (value: boolean) => { setAutoScanSave(value); writePreference("moi-auto-scan-save", value); };
  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!passwordForm.current || passwordForm.next.length < 8) {
      setError("Current password and a new password (minimum 8 characters) are required.");
      return;
    }
    setPasswordBusy(true);
    setError("");
    try {
      await authApi.changePassword(passwordForm.current, passwordForm.next);
      setPasswordForm({ current: "", next: "" });
      flash("Password updated successfully.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Password update failed");
    } finally {
      setPasswordBusy(false);
    }
  };
  const logout = async () => {
    try {
      await authApi.logout();
      window.location.assign("/moibook/");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Logout failed");
    }
  };

  // ---- voice assistant -------------------------------------------------------
  const speak = useCallback((text: string) => {
    speakMoiVoiceText(text, voiceAgentConfig);
  }, [voiceAgentConfig]);

  const ask = useCallback(async (question: string, forceSpeak = false) => {
    const q = question.trim();
    if (!q) return;
    setVoice((v) => ({ ...v, thinking: true, answer: "", matches: [], created: null, createdKind: null }));
    try {
      const result = await moiApi.ask(q);
      setVoice((v) => ({ ...v, thinking: false, answer: result.answer_ta, matches: result.matches, created: result.created, createdKind: result.created_kind }));
      // The floating widget explicitly requests spoken replies. The full
      // panel continues to honor the Voice replay preference.
      if (forceSpeak || voiceReplay) speak(result.answer_ta);
      if (result.created) await refresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Answer kidaikala";
      setVoice((v) => ({ ...v, thinking: false, answer: message }));
      if (forceSpeak || voiceReplay) speak(message);
    }
  }, [speak, refresh, voiceReplay]);

  const stopListening = useCallback((cancel = false) => {
    const session = recognitionRef.current;
    if (session) {
      if (session.endTimer !== null) window.clearTimeout(session.endTimer);
      session.endTimer = null;
      if (cancel) {
        // Invalidate the session before aborting so its error/end events cannot
        // overwrite a newer voice interaction.
        session.cancelled = true;
        recognitionRef.current = null;
        try { session.recognition.abort(); } catch {
          try { session.recognition.stop(); } catch { /* already stopped */ }
        }
      } else {
        // Keep the session until onresult/onend. Continuous recognition keeps
        // the hold active; stop() finalizes the transcript for the agent.
        session.stopped = true;
        try {
          session.recognition.stop();
          // Some browsers do not emit end reliably after stop(). Finish from
          // the best transcript rather than leaving the user stuck listening.
          if (recognitionRef.current === session && !session.submitted) {
            session.endTimer = window.setTimeout(() => session.finish(), 1200);
          }
        } catch {
          session.finish();
        }
      }
    }
    setVoice((v) => ({ ...v, listening: false }));
  }, []);

  const startListening = useCallback((forceSpeak = false) => {
    if (recognitionRef.current || voice.thinking) return false;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      const message = "Indha browser-la voice support illa. Keela type panni kelunga.";
      setVoice((v) => ({ ...v, answer: message }));
      if (forceSpeak) speak(message);
      return false;
    }
    const recognition = new Recognition();
    const session: VoiceRecognitionSession = {
      recognition,
      forceSpeak,
      cancelled: false,
      stopped: false,
      transcript: "",
      finalTranscript: "",
      interimTranscript: "",
      submitted: false,
      endTimer: null,
      submit: () => undefined,
      finish: () => undefined
    };
    recognitionRef.current = session;
    recognition.lang = voiceAgentConfig.inputLanguage;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    session.submit = (text) => {
      if (recognitionRef.current !== session || session.cancelled || session.submitted) return;
      const question = (session.finalTranscript.trim() || text).trim();
      if (!question) return;
      // Never turn a partial command into a write. Interim text is submitted
      // only when it is clearly a question; a final result is always allowed.
      if (!session.finalTranscript.trim() && !looksLikeVoiceQuestion(question)) {
        if (session.endTimer !== null) window.clearTimeout(session.endTimer);
        session.endTimer = null;
        recognitionRef.current = null;
        try { session.recognition.stop(); } catch { /* already stopped */ }
        const message = "Voice final-aaga varaala. Thirumba long press pannunga, illa type panni kelunga.";
        setVoice((v) => ({ ...v, listening: false, answer: message }));
        if (session.forceSpeak) speak(message);
        return;
      }
      if (session.endTimer !== null) window.clearTimeout(session.endTimer);
      session.endTimer = null;
      session.submitted = true;
      recognitionRef.current = null;
      try { session.recognition.stop(); } catch { /* already ended */ }
      setVoice((v) => ({ ...v, transcript: question, listening: false }));
      void ask(question, session.forceSpeak);
    };
    session.finish = () => {
      if (recognitionRef.current !== session || session.cancelled || session.submitted) return;
      if (session.endTimer !== null) window.clearTimeout(session.endTimer);
      session.endTimer = null;
      if (session.transcript.trim()) {
        session.submit(session.transcript);
        return;
      }
      recognitionRef.current = null;
      try { session.recognition.stop(); } catch { /* already stopped */ }
      const message = voiceRecognitionError("no-speech");
      setVoice((v) => ({ ...v, listening: false, answer: message }));
      if (session.forceSpeak) speak(message);
    };

    setVoice((v) => ({ ...v, listening: true, transcript: "", answer: "" }));
    recognition.onresult = (event: any) => {
      if (recognitionRef.current !== session || session.cancelled) return;
      const results = Array.from(event.results ?? []) as any[];
      const transcriptOf = (result: any) => String(result?.[0]?.transcript || "").trim();
      const finalText = results.filter((result) => result?.isFinal).map(transcriptOf).filter(Boolean).join(" ");
      const interimText = results.filter((result) => !result?.isFinal).map(transcriptOf).filter(Boolean).join(" ");
      if (finalText) session.finalTranscript = finalText;
      session.interimTranscript = interimText;
      session.transcript = [session.finalTranscript, interimText].filter(Boolean).join(" ");
      setVoice((v) => ({ ...v, transcript: session.transcript }));
    };
    recognition.onerror = (event: any) => {
      if (recognitionRef.current !== session || session.cancelled) return;
      if (session.endTimer !== null) window.clearTimeout(session.endTimer);
      session.endTimer = null;
      // A final/interim transcript is more useful than discarding it because
      // the browser emitted an error while finalizing the recognition.
      if (session.transcript.trim()) {
        session.submit(session.transcript);
        return;
      }
      recognitionRef.current = null;
      try { session.recognition.abort(); } catch { /* already stopped */ }
      if (event?.error === "aborted") {
        setVoice((v) => ({ ...v, listening: false }));
        return;
      }
      const message = voiceRecognitionError(event?.error);
      setVoice((v) => ({ ...v, listening: false, answer: message }));
      if (session.forceSpeak) speak(message);
    };
    recognition.onend = () => session.finish();
    try {
      recognition.start();
      return true;
    } catch {
      if (recognitionRef.current === session) recognitionRef.current = null;
      const message = "Mic start aagala. Thirumba try pannunga.";
      setVoice((v) => ({ ...v, listening: false, answer: message }));
      if (session.forceSpeak) speak(message);
      return false;
    }
  }, [ask, speak, voice.thinking, voiceAgentConfig.inputLanguage]);

  useEffect(() => () => {
    const session = recognitionRef.current;
    if (session) {
      if (session.endTimer !== null) window.clearTimeout(session.endTimer);
      session.endTimer = null;
      session.cancelled = true;
      recognitionRef.current = null;
      try { session.recognition.abort(); } catch { /* already stopped */ }
    }
    window.speechSynthesis?.cancel();
  }, []);

  // ---- photo scan ------------------------------------------------------------
  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setScan({ busy: true, progress: 0, status: "Photo padikkiren…", ocrText: "", confidence: 0, parsed: [], previewUrl: URL.createObjectURL(file), saving: false, autoSaved: 0 });
    try {
      const Tesseract = await loadTesseract();
      const { data } = await Tesseract.recognize(file, "tam+eng", {
        logger: (m: any) => {
          if (m.status === "recognizing text") setScan((s) => ({ ...s, progress: Math.round((m.progress || 0) * 100) }));
        }
      });
      const text = String(data?.text || "");
      const confidence = Number(data?.confidence ?? 0);
      const parsed = await moiApi.parseScan(text);
      const valid = parsed.entries.filter((entry) => entry.person.trim() && Number(entry.amount) > 0);
      // Do not turn uncertain OCR into permanent ledger rows. Low-confidence
      // scans stay editable in the review table instead.
      const canAutoSave = autoScanSave && valid.length > 0 && Number.isFinite(confidence) && confidence >= 70;

      if (canAutoSave) {
        setScan((s) => ({ ...s, busy: true, status: "Saving photo entries…", ocrText: text, confidence }));
        try {
          const result = await moiApi.bulkCreate(valid);
          setScan((s) => ({ ...s, busy: false, status: "", ocrText: text, confidence, parsed: [], autoSaved: result.created }));
          await refresh();
          flash(`${result.created} photo entries auto-saved. Check Moi/Gold lists.`);
        } catch (reason) {
          setScan((s) => ({ ...s, busy: false, status: "", ocrText: text, confidence, parsed: valid, autoSaved: 0 }));
          setError(reason instanceof Error ? `${reason.message} Review and save manually.` : "Auto-save failed. Review and save manually.");
        }
      } else {
        setScan((s) => ({ ...s, busy: false, status: "", ocrText: text, confidence, parsed: parsed.entries, autoSaved: 0 }));
        if (autoScanSave && valid.length && !canAutoSave) flash("OCR confidence low-a irukku. Review and save manually; auto-save skipped.");
        else if (!parsed.entries.length) flash("Photo-la irundhu entry eduka mudiyala. Clear-aana photo edunga, illa manual-a add pannunga.");
      }
    } catch (reason) {
      setScan((s) => ({ ...s, busy: false, status: "", ocrText: reason instanceof Error ? reason.message : "Scan fail aachu", confidence: 0, parsed: [], autoSaved: 0 }));
      setError(reason instanceof Error ? reason.message : "Scan fail aachu");
    }
  };

  const saveScanned = async () => {
    const valid = scan.parsed.filter((p) => p.person.trim() && Number(p.amount) > 0);
    if (!valid.length) return;
    setScan((s) => ({ ...s, saving: true }));
    try {
      const result = await moiApi.bulkCreate(valid);
      flash(`${result.created} entry save aachu.`);
      setScan({ busy: false, progress: 0, status: "", ocrText: "", confidence: 0, parsed: [], previewUrl: "", saving: false, autoSaved: result.created });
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
        {entry.status === "settled" && <span className="moi-settled-tag"><MoiIcon name="check" /> முடிஞ்சாச்சு</span>}
      </div>
      <div className="moi-row-meta">
        {entry.phone && <span><MoiIcon name="phone" /> {entry.phone}</span>}
        {entry.entry_date && <span><MoiIcon name="calendar" /> {entry.entry_date}</span>}
        {eventTitle(entry.event_id) && <span><MoiIcon name="calendar" /> {eventTitle(entry.event_id)}</span>}
        {entry.source !== "manual" && <span>({entry.source === "scan" ? "photo scan" : "voice"})</span>}
        {entry.notes && <span><MoiIcon name="note" /> {entry.notes}</span>}
      </div>
      <div className="moi-row-actions">
        {entry.status === "pending"
          ? <button type="button" className="moi-btn moi-btn-settle" onClick={() => void settle(entry)}><MoiIcon name="check" /> திரும்ப செஞ்சாச்சு</button>
          : <button type="button" className="moi-btn" onClick={() => void unsettle(entry)}><MoiIcon name="undo" /> திரும்ப எடு</button>}
        <button type="button" className="moi-btn moi-btn-danger" onClick={() => void remove(entry)} aria-label="Delete Moi entry"><MoiIcon name="trash" /></button>
      </div>
    </li>
  );

  const renderGoldEntry = (entry: GoldEntry, bold: boolean) => (
    <li key={entry.id} className={`moi-row${bold ? " moi-row-owed" : ""}${entry.status === "settled" ? " moi-row-settled" : ""}`}>
      <div className="moi-row-main">
        <strong>{entry.person}</strong>
        <span className="moi-amount">{grams(entry.grams)} · {entry.purity}</span>
        {entry.balance_grams > 0 && entry.status === "pending" && <span className="moi-balance">Balance: {grams(entry.balance_grams)}</span>}
        {entry.status === "settled" && <span className="moi-settled-tag"><MoiIcon name="check" /> முடிஞ்சாச்சு</span>}
      </div>
      <div className="moi-row-meta">
        {entry.item_type && <span><MoiIcon name="gold" /> {entry.item_type}</span>}
        {entry.phone && <span><MoiIcon name="phone" /> {entry.phone}</span>}
        {entry.entry_date && <span><MoiIcon name="calendar" /> {entry.entry_date}</span>}
        {eventTitle(entry.event_id) && <span><MoiIcon name="calendar" /> {eventTitle(entry.event_id)}</span>}
        {entry.source !== "manual" && <span>({entry.source === "scan" ? "photo scan" : "voice"})</span>}
        {entry.notes && <span><MoiIcon name="note" /> {entry.notes}</span>}
      </div>
      <div className="moi-row-actions">
        {entry.status === "pending"
          ? <button type="button" className="moi-btn moi-btn-settle" onClick={() => void settleGold(entry)}><MoiIcon name="check" /> திரும்ப செஞ்சாச்சு</button>
          : <button type="button" className="moi-btn" onClick={() => void unsettleGold(entry)}><MoiIcon name="undo" /> திரும்ப எடு</button>}
        <button type="button" className="moi-btn moi-btn-danger" onClick={() => void removeGold(entry)} aria-label="Delete gold entry"><MoiIcon name="trash" /></button>
      </div>
    </li>
  );

  return (
    <div ref={pageRef} className={`moi-pro-layout moi-motion-ready ${menuOpen ? "menu-open" : "menu-closed"}`} data-moi-theme={moiTheme}>
      <aside className={`moi-pro-sidebar${menuOpen ? " open" : ""}`}>
        <div className="moi-pro-brand-row">
          <div className="moi-pro-brand">
            <MoiBookLogo className="moi-pro-logo" />
            <div><strong>Moi Book</strong><small>Tamil Nadu ledger</small></div>
          </div>
          <button type="button" className="moi-pro-dots" onClick={() => setMenuOpen(false)} aria-label="Close Moi Book menu"><MoiIcon name="close" /></button>
        </div>
        <nav className="moi-pro-nav" aria-label="Moi Book sections">
          <span className="moi-pro-nav-label">Workspace sections</span>
          {MOI_SECTIONS.map((section) => (
            <button type="button" key={section.id} className={activeSection === section.id ? "active" : ""} onClick={() => navigateSection(section.id)}>
              <span className="moi-nav-icon-wrap" aria-hidden="true"><MoiIcon name={section.icon} /></span>{section.label}
            </button>
          ))}
        </nav>
        <div className="moi-pro-sidebar-footer"><span><MoiIcon name="lock" /> Private ledger</span><small>balasoftware.in / moibook</small></div>
      </aside>
      {menuOpen && <button type="button" className="moi-pro-overlay" aria-label="Close Moi Book menu" onClick={() => setMenuOpen(false)} />}
      <main className="moi-pro-main">
        <header className="moi-pro-topbar">
          <div className="moi-pro-topbar-left">
            <button type="button" className="moi-pro-icon-button" onClick={() => setMenuOpen((open) => !open)} aria-label="Toggle Moi Book menu" aria-expanded={menuOpen}><MoiIcon name="menu" /></button>
            <div className="moi-pro-topbar-brand"><MoiBookLogo className="moi-pro-topbar-logo" /><span>Moi Book</span></div>
          </div>
          <MoiThemeSwitcher mode={moiTheme} onChange={setMoiTheme} compact />
          <div className="moi-pro-account">
            <button type="button" className="moi-pro-account-button" onClick={() => setAccountOpen((open) => !open)} aria-label="Open account menu" aria-expanded={accountOpen}>
              <span className="moi-pro-avatar">{user?.username.slice(0, 2).toUpperCase() || "MB"}</span>
              <span className="moi-pro-account-copy"><strong>{user?.username || "Moi Book"}</strong><small>{user?.role || "Private workspace"}</small></span>
              <span className="moi-account-chevron" aria-hidden="true"><MoiIcon name="chevron-down" size={16} /></span>
            </button>
            {accountOpen && (
              <div className="moi-pro-account-menu">
                <button type="button" onClick={() => navigateSection("profile-section")}><MoiIcon name="user" /> Profile</button>
                <button type="button" onClick={() => navigateSection("settings-section")}><MoiIcon name="settings" /> Settings</button>
                <button type="button" className="danger" onClick={() => void logout()}><MoiIcon name="logout" /> Logout</button>
              </div>
            )}
          </div>
        </header>
        <div className={`moi-page${compactLists ? " moi-compact" : ""}`}>
      <header className="moi-header moi-hero">
        <div className="moi-hero-copy">
          <span className="moi-eyebrow"><MoiIcon name="coins" /> BALA SOFTWARE · TAMIL NADU SPECIAL</span>
          <h1>மொய் புக் <small>Moi Book</small></h1>
          <p>“யாருக்கு எவ்வளவு திரும்ப செய்யணும்” — மொய் + நகை (gold) ரெண்டுமே ஒரே இடத்தில், ஒரே AI bot. Voice-ல கேளுங்க, voice-லயே add பண்ணுங்க, photo எடுத்து scan பண்ணுங்க.</p>
          <div className="moi-hero-features" aria-label="Moi Book capabilities">
            <span><MoiIcon name="mic" /> Voice assistant</span><span><MoiIcon name="camera" /> Photo scan</span><span><MoiIcon name="gold" /> Moi + gold</span>
          </div>
        </div>
        <div className="moi-secure-badge"><MoiIcon name="shield" /> Private · உங்க data உங்களுக்கு மட்டும்</div>
      </header>

      {notice && <div className="moi-notice" role="status">{notice}</div>}
      {error && <div className="moi-error" role="alert">{error}</div>}

      {/* Summary */}
      <section id="overview" data-moi-reveal className="moi-summary-grid" aria-label="Summary">
        <article className="moi-card moi-card-owed">
          <span className="moi-card-label"><MoiIcon name="trend" /> நான் திரும்ப செய்யணும்</span>
          <strong className="moi-card-value">{summary ? toTamilDigits(String(summary.owed.total)) : "–"}</strong>
          <span className="moi-card-sub">{summary ? `${summary.owed.count} பேர் · ${inr(summary.owed.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-receivable">
          <span className="moi-card-label"><MoiIcon name="wallet" /> எனக்கு திரும்ப வரணும்</span>
          <strong className="moi-card-value">{summary ? toTamilDigits(String(summary.receivable.total)) : "–"}</strong>
          <span className="moi-card-sub">{summary ? `${summary.receivable.count} பேர் · ${inr(summary.receivable.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-settled">
          <span className="moi-card-label"><MoiIcon name="check" /> முடிஞ்சாச்சு</span>
          <strong className="moi-card-value">{summary ? toTamilDigits(String(summary.settled_count)) : "–"}</strong>
          <span className="moi-card-sub">{summary ? `${inr(summary.settled_total)} settled` : "Loading…"}</span>
        </article>
      </section>

      {/* Voice assistant */}
      <section id="voice-section" data-moi-reveal className={`moi-card moi-voice-card${voice.listening ? " is-listening" : ""}`} aria-label="Voice assistant">
        <h2><MoiIcon name="mic" /> Voice Assistant <small>தமிழ்ல கேளுங்க · add-ம் பண்ணுங்க</small></h2>
        <div className="moi-voice-wave" aria-hidden="true"><span /><span /><span /><span /><span /><span /><span /></div>
        <p className="moi-hint">கேள்வி: “ராமு கிட்ட எவ்வளவு மொய்?” · “யாருக்கு நகை திரும்ப செய்யணும்?” · “யார் யார் இதுவரைக்கும் செஞ்சிருக்காங்க?”<br />Add பண்ண: “Sandy ku inaiku naan 8 gram senjirukan” · “Ramu ku 5000 rooba moi vachirukkan” — சொன்ன உடனே data update aagi, “update panitten” nu sollum.</p>
        <div className="moi-voice-controls">
          <button type="button" className={`moi-mic${voice.listening ? " listening" : ""}`} onClick={() => voice.listening ? stopListening() : startListening()} disabled={voice.thinking}>
            {voice.listening ? <><span className="moi-live-dot" /> கேக்குறேன்… சொல்லுங்க</> : <><MoiIcon name="mic" /> பேசுங்க</>}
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
            <button type="button" className="moi-btn" onClick={() => speak(voice.answer)}><MoiIcon name="volume" /> மறுபடி கேளு</button>
            {voice.created && (
              <div className="moi-created" role="status">
                <strong><MoiIcon name="check" /> புது entry save aachu:</strong>{" "}
                {"grams" in voice.created
                  ? `${voice.created.person} · ${grams(voice.created.grams)} நகை (${voice.created.purity}) · ${voice.created.direction === "received" ? "அவரு வச்சாரு" : "நீங்க கொடுத்தீங்க"} · ${voice.created.entry_date || ""}`
                  : `${voice.created.person} · ${inr(voice.created.amount)} மொய் · ${voice.created.direction === "received" ? "அவரு வச்சாரு" : "நீங்க கொடுத்தீங்க"} · ${voice.created.entry_date || ""}`}
              </div>
            )}
            {voice.matches.length > 0 && (
              <ul className="moi-matches">
                {voice.matches.slice(0, 8).map((m) => (
                  <li key={`${"grams" in m ? "g" : "m"}-${m.id}`}>
                    <strong>{m.person}</strong> · {"grams" in m ? `${grams(m.grams)} நகை (${m.purity})` : inr(m.amount)} · {m.direction === "received" ? "அவரு வச்சாரு → நீங்க திரும்ப செய்யணும்" : "நீங்க கொடுத்தீங்க → அவரு திரும்ப செய்யணும்"} · {m.status === "settled" ? <><MoiIcon name="check" size={14} /> முடிஞ்சாச்சு</> : "Pending"}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Photo scan */}
      <section id="scan-section" data-moi-reveal className="moi-card" aria-label="Photo scan">
        <h2><MoiIcon name="camera" /> Notebook Photo Scan <small>photo எடுத்தா auto entry</small></h2>
        <p className="moi-hint">Moi notebook page-ஓட photo எடுங்க. High-confidence valid OCR entries automatically save-aagum; low-confidence scans review-a irukkum. Settings-la auto-save off pannina review-before-save mode irukkum.</p>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void onPhoto(file); }} />
        <button type="button" className="moi-btn moi-btn-primary moi-scan-btn" onClick={() => fileRef.current?.click()} disabled={scan.busy}>
          {scan.busy ? `Scan ஆகுது… ${scan.progress}%` : <><MoiIcon name="camera" /> Photo எடு / Upload பண்ணு</>}
        </button>
        {scan.busy && <div className="moi-progress"><i style={{ width: `${scan.progress}%` }} /></div>}
        {scan.autoSaved > 0 && <div className="moi-created" role="status"><MoiIcon name="check" /> {scan.autoSaved} photo entries auto-saved. Check Moi/Gold lists.</div>}
        {scan.confidence > 0 && <p className="moi-hint" role="status">OCR confidence: {Math.round(scan.confidence)}% {scan.confidence < 70 ? "— review recommended" : ""}</p>}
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
                        <option value="moi">மொய் (₹)</option>
                        <option value="gold">நகை (கிராம்)</option>
                      </select>
                    </td>
                    <td>
                      <select value={p.direction} onChange={(e) => setScan((s) => ({ ...s, parsed: s.parsed.map((x, j) => j === i ? { ...x, direction: e.target.value as MoiDirection } : x) }))} aria-label="Direction">
                        <option value="received">அவரு வச்சாரு (நான் திரும்ப செய்யணும்)</option>
                        <option value="given">நான் கொடுத்தேன் (அவரு திரும்ப செய்யணும்)</option>
                      </select>
                    </td>
                    <td><button type="button" className="moi-btn moi-btn-danger" aria-label={`Remove scanned entry ${i + 1}`} onClick={() => setScan((s) => ({ ...s, parsed: s.parsed.filter((_, j) => j !== i) }))}><MoiIcon name="trash" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="moi-btn moi-btn-primary" onClick={() => void saveScanned()} disabled={scan.saving}>
              {scan.saving ? "Save ஆகுது…" : <><MoiIcon name="save" size={16} /> எல்லாம் Save பண்ணு</>}
            </button>
          </div>
        )}
      </section>

      {/* Add entry */}
      <section data-moi-reveal id="add-moi" className="moi-card" aria-label="Add entry">
        <h2><MoiIcon name="plus" /> புது Moi Add பண்ணு</h2>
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
          <button type="submit" className="moi-btn moi-btn-primary"><MoiIcon name="check" /> Add பண்ணு</button>
        </form>
      </section>

      {/* Events */}
      <section data-moi-reveal id="events-section" className="moi-card" aria-label="Events">
        <h2><MoiIcon name="sparkles" /> Functions</h2>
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
          <button type="submit" className="moi-btn moi-btn-primary"><MoiIcon name="check" /> Add</button>
        </form>
        {events.length > 0 && (
          <ul className="moi-events">
            {events.map((ev) => (
              <li key={ev.id}><strong>{ev.title}</strong> · {ev.kind} · {ev.event_date || "—"} {ev.place && `· ${ev.place}`}
                <button type="button" className="moi-btn moi-btn-danger" aria-label="Delete event" onClick={() => void removeEvent(ev.id)}><MoiIcon name="trash" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Lists */}
      <section data-moi-reveal id="moi-lists" className="moi-card" aria-label="Moi lists">
        <h2><MoiIcon name="list" /> Moi Lists</h2>
        <div className="moi-filters">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="பெயர் / phone தேடு…" aria-label="Search entries" />
          <select value={eventFilter} onChange={(e) => setEventFilter(e.target.value === "" ? "" : Number(e.target.value))} aria-label="Filter by function">
            <option value="">எல்லா function-ம்</option>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
          </select>
        </div>

        <h3 className="moi-list-title moi-list-title-owed"><MoiIcon name="trend" /> நான் திரும்ப செய்யணும் ({owed.length}) — Bold-ஆ highlight பண்ணிருக்கு</h3>
        {owed.length ? <ul className="moi-list">{owed.map((e) => renderEntry(e, true))}</ul> : <p className="moi-empty">இப்போ யாருக்கும் திரும்ப செய்யணும்னு இல்லை. <MoiIcon name="sparkles" /></p>}

        <h3 className="moi-list-title moi-list-title-receivable"><MoiIcon name="wallet" /> எனக்கு திரும்ப வரணும் ({receivable.length})</h3>
        {receivable.length ? <ul className="moi-list">{receivable.map((e) => renderEntry(e, false))}</ul> : <p className="moi-empty">உங்களுக்கு திரும்ப வரணும்னு எதுவும் இல்லை.</p>}

        {settled.length > 0 && (
          <>
            <h3 className="moi-list-title"><MoiIcon name="check" /> முடிஞ்சாச்சு ({settled.length})</h3>
            <ul className="moi-list">{settled.map((e) => renderEntry(e, false))}</ul>
          </>
        )}
      </section>

      {/* Gold (nagai) summary */}
      <section id="gold-section" data-moi-reveal className="moi-summary-grid" aria-label="Gold summary">
        <article className="moi-card moi-card-owed">
          <span className="moi-card-label"><MoiIcon name="gold" /> நகை — நான் திரும்ப செய்யணும்</span>
          <strong className="moi-card-value">{goldSummary ? toTamilDigits(String(goldSummary.owed.total)) : "–"}</strong>
          <span className="moi-card-sub">{goldSummary ? `${goldSummary.owed.count} பேர் · ${grams(goldSummary.owed.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-receivable">
          <span className="moi-card-label"><MoiIcon name="gold" /> நகை — எனக்கு திரும்ப வரணும்</span>
          <strong className="moi-card-value">{goldSummary ? toTamilDigits(String(goldSummary.receivable.total)) : "–"}</strong>
          <span className="moi-card-sub">{goldSummary ? `${goldSummary.receivable.count} பேர் · ${grams(goldSummary.receivable.total)}` : "Loading…"}</span>
        </article>
        <article className="moi-card moi-card-settled">
          <span className="moi-card-label"><MoiIcon name="check" /> நகை முடிஞ்சாச்சு</span>
          <strong className="moi-card-value">{goldSummary ? toTamilDigits(String(goldSummary.settled_count)) : "–"}</strong>
          <span className="moi-card-sub">{goldSummary ? `${grams(goldSummary.settled_total)} settled` : "Loading…"}</span>
        </article>
      </section>

      {/* Add gold entry */}
      <section data-moi-reveal id="add-gold" className="moi-card" aria-label="Add gold entry">
        <h2><MoiIcon name="gold" /> புது நகை (Gold) Add பண்ணு</h2>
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
          <button type="submit" className="moi-btn moi-btn-primary"><MoiIcon name="check" /> நகை Add பண்ணு</button>
        </form>
      </section>

      {/* Gold lists */}
      <section data-moi-reveal id="gold-lists" className="moi-card" aria-label="Gold lists">
        <h2><MoiIcon name="gold" /> நகை Lists</h2>
        <h3 className="moi-list-title moi-list-title-owed"><MoiIcon name="trend" /> நான் நகை திரும்ப செய்யணும் ({goldOwed.length}) — Bold-ஆ highlight</h3>
        {goldOwed.length ? <ul className="moi-list">{goldOwed.map((e) => renderGoldEntry(e, true))}</ul> : <p className="moi-empty">இப்போ யாருக்கும் நகை திரும்ப செய்யணும்னு இல்லை. <MoiIcon name="sparkles" /></p>}

        <h3 className="moi-list-title moi-list-title-receivable"><MoiIcon name="wallet" /> எனக்கு நகை திரும்ப வரணும் ({goldReceivable.length})</h3>
        {goldReceivable.length ? <ul className="moi-list">{goldReceivable.map((e) => renderGoldEntry(e, false))}</ul> : <p className="moi-empty">உங்களுக்கு நகை திரும்ப வரணும்னு எதுவும் இல்லை.</p>}

        {goldSettled.length > 0 && (
          <>
            <h3 className="moi-list-title"><MoiIcon name="check" /> நகை முடிஞ்சாச்சு ({goldSettled.length})</h3>
            <ul className="moi-list">{goldSettled.map((e) => renderGoldEntry(e, false))}</ul>
          </>
        )}
      </section>

      <section data-moi-reveal id="profile-section" className="moi-card moi-pro-section" aria-label="Profile">
        <span className="moi-eyebrow">ACCOUNT</span>
        <h2><MoiIcon name="user" /> Profile</h2>
        <p className="moi-hint">Your Moi Book account and private workspace details.</p>
        <div className="moi-pro-profile-card">
          <span className="moi-pro-avatar moi-pro-avatar-large">{user?.username.slice(0, 2).toUpperCase() || "MB"}</span>
          <div><h3>{user?.username || "Moi Book user"}</h3><p>Private Tamil moi and gold ledger</p></div>
          <span className="moi-pro-status-pill"><span className="moi-status-dot" /> Active session</span>
        </div>
        <dl className="moi-pro-profile-grid">
          <div><dt>Username</dt><dd>{user?.username || "—"}</dd></div>
          <div><dt>Role</dt><dd>{user?.role || "—"}</dd></div>
          <div><dt>User ID</dt><dd>{user?.id ?? "—"}</dd></div>
          <div><dt>Data privacy</dt><dd>Private · per-account</dd></div>
        </dl>
      </section>

      <section data-moi-reveal id="settings-section" className="moi-card moi-pro-section" aria-label="Settings">
        <span className="moi-eyebrow">PREFERENCES</span>
        <h2><MoiIcon name="settings" /> Settings</h2>
        <p className="moi-hint">Make Moi Book comfortable for your daily use.</p>
        <div className="moi-pro-settings-grid">
          <div className="moi-pro-setting-row moi-pro-theme-setting">
            <div><strong>Colour theme</strong><small>Day, soft-dusk Night, or Light. Saved on this device.</small></div>
            <MoiThemeSwitcher mode={moiTheme} onChange={setMoiTheme} />
          </div>
          <div className="moi-pro-setting-row">
            <div><strong>Voice replay</strong><small>Speak AI answers automatically after a question.</small></div>
            <label className="moi-pro-toggle"><input type="checkbox" checked={voiceReplay} onChange={(event) => updateVoiceReplay(event.target.checked)} /><span>{voiceReplay ? "On" : "Off"}</span></label>
          </div>
          <div className="moi-pro-setting-row">
            <div><strong>Compact lists</strong><small>Reduce row spacing for smaller phone screens.</small></div>
            <label className="moi-pro-toggle"><input type="checkbox" checked={compactLists} onChange={(event) => updateCompactLists(event.target.checked)} /><span>{compactLists ? "On" : "Off"}</span></label>
          </div>
          <div className="moi-pro-setting-row">
            <div><strong>Auto-save photo entries</strong><small>Valid OCR entries save automatically. Turn off to review before saving.</small></div>
            <label className="moi-pro-toggle"><input type="checkbox" checked={autoScanSave} onChange={(event) => updateAutoScanSave(event.target.checked)} /><span>{autoScanSave ? "On" : "Off"}</span></label>
          </div>
        </div>
        <h3>Change password</h3>
        <form className="moi-form moi-pro-password-form" onSubmit={(event) => void changePassword(event)}>
          <label>Current password<input type="password" autoComplete="current-password" value={passwordForm.current} onChange={(event) => setPasswordForm({ ...passwordForm, current: event.target.value })} required /></label>
          <label>New password<input type="password" autoComplete="new-password" minLength={8} value={passwordForm.next} onChange={(event) => setPasswordForm({ ...passwordForm, next: event.target.value })} required /></label>
          <button type="submit" className="moi-btn moi-btn-primary" disabled={passwordBusy}>{passwordBusy ? "Updating…" : "Update password"}</button>
        </form>
        <div className="moi-pro-settings-actions">
          <button type="button" className="moi-btn moi-btn-danger" onClick={() => void logout()}><MoiIcon name="logout" /> Logout from Moi Book</button>
          <a className="moi-btn" href="/"><MoiIcon name="arrow-left" /> LocalVision AI</a>
        </div>
        <MoiVoiceSettingsPanel config={voiceAgentConfig} onSaved={setVoiceAgentConfig} />
      </section>
        </div>
      </main>
      <MoiVoiceWidget
        transcript={voice.transcript}
        answer={voice.answer}
        listening={voice.listening}
        thinking={voice.thinking}
        created={voice.created}
        matchCount={voice.matches.length}
        onStartListening={startListening}
        onStopListening={stopListening}
        onSpeak={speak}
      />
    </div>
  );
}
