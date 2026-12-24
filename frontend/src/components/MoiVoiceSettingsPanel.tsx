import { useEffect, useRef, useState } from "react";
import { moiApi } from "../services/moi";
import { MoiIcon } from "./MoiIcon";
import { MOI_VOICE_LANGUAGES, normalizeMoiVoiceConfig, speakMoiVoiceText } from "../moiVoice";
import type { MoiPronunciationTerm, MoiVoiceAgentConfig } from "../types/moiVoice";

interface Props {
  config: MoiVoiceAgentConfig;
  onSaved: (config: MoiVoiceAgentConfig) => void;
}

export function MoiVoiceSettingsPanel({ config, onSaved }: Props) {
  const [draft, setDraft] = useState<MoiVoiceAgentConfig>(() => normalizeMoiVoiceConfig(config));
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [pronunciationTest, setPronunciationTest] = useState("Tamilai");
  const [scriptTest, setScriptTest] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const scriptRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { setDraft(normalizeMoiVoiceConfig(config)); }, [config]);
  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
    return () => window.speechSynthesis?.removeEventListener?.("voiceschanged", loadVoices);
  }, []);

  const update = (key: keyof MoiVoiceAgentConfig, value: any) => {
    setDraft(current => ({ ...current, [key]: value }));
    setNotice("");
    setError("");
  };

  const updateTerm = (id: string, key: keyof MoiPronunciationTerm, value: any) => {
    setDraft(current => ({
      ...current,
      pronunciationTerms: current.pronunciationTerms.map(term => term.id === id ? { ...term, [key]: value } : term)
    }));
  };

  const addTerm = () => {
    const id = `term-${Date.now()}-${draft.pronunciationTerms.length}`;
    setDraft(current => ({ ...current, pronunciationTerms: [...current.pronunciationTerms, { id, script: "", pronunciation: "", enabled: true }] }));
  };

  const removeTerm = (id: string) => {
    setDraft(current => ({ ...current, pronunciationTerms: current.pronunciationTerms.filter(term => term.id !== id) }));
  };

  const addScriptLine = () => {
    setDraft(current => ({ ...current, script: `${current.script}\n` }));
    window.setTimeout(() => scriptRef.current?.focus(), 0);
  };

  const syncScriptToTerms = () => {
    const lines = [...new Set(draft.script.split("\n").map(line => line.trim()).filter(Boolean))];
    setDraft(current => {
      const synced = lines.map((script, index) => {
        const existing = current.pronunciationTerms.find(term => term.script === script);
        return existing ?? { id: `script-${Date.now()}-${index}`, script, pronunciation: "", enabled: true };
      });
      // Keep manually added terms that are not in the script yet.
      const extras = current.pronunciationTerms.filter(term => term.script.trim() && !lines.includes(term.script));
      return { ...current, pronunciationTerms: [...synced, ...extras] };
    });
    setNotice("Script lines added as pronunciation terms. Add pronunciation where needed.");
  };

  const save = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await moiApi.saveVoiceSettings(draft);
      const saved = normalizeMoiVoiceConfig(result.settings);
      setDraft(saved);
      onSaved(saved);
      setNotice("Voice settings saved to your Moi Book account.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save voice settings");
    } finally {
      setBusy(false);
    }
  };

  const test = (text: string, kind: "pronunciation" | "script", applyPronunciation = true) => {
    const value = text.trim();
    if (!value) { setError(`Enter ${kind} text to test.`); return; }
    if (!speakMoiVoiceText(value, draft, applyPronunciation)) {
      setError("Browser speech synthesis is unavailable. Try Chrome, Edge, or Safari with audio enabled.");
      return;
    }
    setError("");
    setNotice(`Testing ${kind}: ${value}`);
  };

  const testTerm = (term: MoiPronunciationTerm) => {
    const value = term.pronunciation.trim() || term.script.trim();
    // The row already contains the spoken form; do not apply its mapping twice.
    if (value) test(value, "pronunciation", false);
  };

  const languageVoices = voices.filter(voice => voice.lang.toLowerCase().startsWith(draft.language.split("-")[0].toLowerCase()));
  const selectedVoiceMissing = draft.voiceURI && !voices.some(voice => voice.voiceURI === draft.voiceURI);

  return <section className="moi-voice-settings-panel" aria-label="Moi Voice Agent settings">
    <div className="moi-voice-settings-heading">
      <div><span className="moi-eyebrow">MOI BOOK · VOICE AGENT</span><h3><MoiIcon name="mic" /> Moi Voice Agent</h3><p>Your account’s voice, pronunciation key terms, and line-by-line TTS script.</p></div>
      <button type="button" className="moi-btn moi-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save voice settings"}</button>
    </div>
    {notice && <div className="moi-created" role="status">{notice}</div>}
    {error && <div className="moi-error" role="alert">{error}</div>}

    <div className="moi-voice-settings-grid">
      <label>Voice input language<select value={draft.inputLanguage} onChange={event => update("inputLanguage", event.target.value)}>{MOI_VOICE_LANGUAGES.map(language => <option key={language.value} value={language.value}>{language.label}</option>)}</select></label>
      <label>Answer language<select value={draft.language} onChange={event => update("language", event.target.value)}>{MOI_VOICE_LANGUAGES.map(language => <option key={language.value} value={language.value}>{language.label}</option>)}</select></label>
      <label>Browser voice<select value={draft.voiceURI} onChange={event => update("voiceURI", event.target.value)}><option value="">Browser default</option>{selectedVoiceMissing && <option value={draft.voiceURI}>{draft.voiceURI}</option>}{languageVoices.map(voice => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}</select></label>
      <label>Speed <span className="moi-voice-range-value">{draft.rate.toFixed(2)}×</span><input type="range" min="0.5" max="2" step="0.05" value={draft.rate} onChange={event => update("rate", Number(event.target.value))} /></label>
      <label>Volume <span className="moi-voice-range-value">{Math.round(draft.volume * 100)}%</span><input type="range" min="0" max="1" step="0.05" value={draft.volume} onChange={event => update("volume", Number(event.target.value))} /></label>
    </div>

    <div className="moi-voice-settings-block">
      <div className="moi-voice-block-heading"><div><h4>Pronunciation key terms</h4><p>Script is the key/text; pronunciation is the spoken form. Leave pronunciation blank to speak the script. Example: Tamilai / tamilai → tamil-ai.</p></div><button type="button" className="moi-btn" onClick={addTerm}>+ Add term</button></div>
      <div className="moi-pronunciation-table" role="table" aria-label="Pronunciation key terms">
        <div className="moi-pronunciation-row moi-pronunciation-header" role="row"><span role="columnheader">Script / key term</span><span role="columnheader">Pronunciation</span><span role="columnheader">Enabled</span><span role="columnheader">Actions</span></div>
        {draft.pronunciationTerms.map((term, index) => <div className="moi-pronunciation-row" role="row" key={term.id}>
          <input role="cell" aria-label={`Script term ${index + 1}`} value={term.script} placeholder="e.g. தமிழ்" onChange={event => updateTerm(term.id, "script", event.target.value)} />
          <input role="cell" aria-label={`Pronunciation term ${index + 1}`} value={term.pronunciation} placeholder="e.g. Tamilai" onChange={event => updateTerm(term.id, "pronunciation", event.target.value)} />
          <label className="moi-voice-enabled"><input type="checkbox" aria-label={`Enable term ${index + 1}`} checked={term.enabled} onChange={event => updateTerm(term.id, "enabled", event.target.checked)} /><span>On</span></label>
          <div className="moi-voice-term-actions"><button type="button" onClick={() => testTerm(term)} aria-label={`Test term ${index + 1}`}><MoiIcon name="volume" size={16} /></button><button type="button" className="danger" onClick={() => removeTerm(term.id)} aria-label={`Delete term ${index + 1}`}><MoiIcon name="close" size={14} /></button></div>
        </div>)}
        {!draft.pronunciationTerms.length && <p className="moi-empty">No pronunciation terms yet. Add a term or sync the script.</p>}
      </div>
    </div>

    <div className="moi-voice-settings-block">
      <div className="moi-voice-block-heading"><div><h4>TTS script · line by line</h4><p>Each line is saved as script text. Use “Sync to terms” to make every line a pronunciation key term.</p></div><div className="moi-voice-script-actions"><button type="button" className="moi-btn" onClick={addScriptLine}>+ Add line</button><button type="button" className="moi-btn" onClick={syncScriptToTerms}>Sync to terms</button></div></div>
      <textarea ref={scriptRef} className="moi-voice-script-editor" aria-label="TTS script" rows={10} value={draft.script} placeholder={"தமிழ்\nமொய்\nநகை"} onChange={event => update("script", event.target.value)} />
    </div>

    <div className="moi-voice-test-dock" aria-label="Voice pronunciation and script tests">
      <p className="moi-voice-test-hint">Test pronunciation maps the key text first. Leave script test blank to speak the full TTS script above.</p>
      <div className="moi-voice-test-row"><label>Pronunciation test<input aria-label="Pronunciation test text" value={pronunciationTest} placeholder="Tamilai" onChange={event => setPronunciationTest(event.target.value)} /></label><button type="button" className="moi-btn moi-btn-primary" onClick={() => test(pronunciationTest, "pronunciation")}><MoiIcon name="play" size={16} /> Test pronunciation</button></div>
      <div className="moi-voice-test-row"><label>Script test<input aria-label="Script test text" value={scriptTest} placeholder="Blank = full TTS script" onChange={event => setScriptTest(event.target.value)} /></label><button type="button" className="moi-btn moi-btn-primary" onClick={() => test(scriptTest.trim() || draft.script, "script")}><MoiIcon name="play" size={16} /> Test script</button></div>
    </div>
  </section>;
}
