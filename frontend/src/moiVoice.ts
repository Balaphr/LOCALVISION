import type { MoiPronunciationTerm, MoiVoiceAgentConfig } from "./types/moiVoice";

export const MOI_VOICE_LANGUAGES = [
  { value: "ta-IN", label: "Tamil · தமிழ் (ta-IN)" },
  { value: "en-IN", label: "English · India (en-IN)" },
  { value: "en-US", label: "English · US (en-US)" },
  { value: "en-GB", label: "English · UK (en-GB)" }
];

export const DEFAULT_MOI_VOICE_SCRIPT_LINES = [
  "தமிழ்", "மொய்", "நகை", "தங்கம்", "கிராம்", "ரூபாய்", "ரூபா", "பணம்",
  "ராமு", "கன்னன்", "பிரியா", "முருகன்", "சாண்டி", "சண்டி", "சந்தோஷ்",
  "சுரேஷ்", "ரமேஷ்", "குமார்", "செந்தில்", "ராஜா", "ராணி", "அன்பு",
  "நான்", "எனக்கு", "நீங்க", "உங்களுக்கு", "அவர்", "அவரு", "யார்", "யாரு", "எவர்", "யாருக்கு",
  "என்ன", "எவ்வளவு", "மொத்தம்", "பாக்கி", "நிலுவை", "பதிவு", "பதிவுகள்",
  "திரும்ப", "செய்ய", "செய்யணும்", "செய்ய வேண்டும்", "திரும்ப செய்யணும்",
  "வர", "வரணும்", "வர வேண்டும்", "திரும்ப வரணும்", "கொடுக்க", "கொடுக்க வேண்டும்",
  "கொடுத்தேன்", "கொடுத்தீர்கள்", "கொடுத்திருக்கேன்", "கொடுத்திருக்காங்க", "வாங்கினேன்",
  "வச்சிருக்கேன்", "வச்சிருக்கான்", "வச்சிருக்கா", "செஞ்சிருக்கேன்", "செஞ்சிருக்கான்", "செஞ்சேன்",
  "இன்று", "இன்றைக்கு", "நாளைக்கு", "நாளைக்கி", "நேத்து", "நேத்தைக்கு", "நேற்றைய",
  "இந்த வாரம்", "இந்த மாதம்", "சேர்", "சேமி", "எழுது", "முடிந்தது", "முடிஞ்சாச்சு",
  "புரியலை", "புரியல", "மறுபடி", "சொல்லு", "பாரு", "தேடு",
  "செயின்", "மோதிரம்", "வளையல்", "காதணி", "நெக்லஸ்", "மாலை",
  "மற்றும்", "பேர்", "பேரு", "பேரை", "பேருக்கு", "சேர்த்த", "அந்த", "தற்போது", "தற்போதைய", "இல்லை", "உள்ளது",
  "ஏற்கனவே", "முடிஞ்சது", "எப்படி", "எப்போது", "எங்கே", "ஏன்", "இருக்கா", "இருக்கேன்", "இருக்கிறது",
  "இருக்கிறான்", "இருக்கிறாள்", "இருக்கிறார்கள்", "இருக்கிறேன்", "இருக்கிறோம்", "இருக்கீங்க",
  "செஞ்சிருக்கேனா", "செஞ்சிருக்கீங்க", "செஞ்சிருக்காங்க", "செஞ்சிருக்காங்களா", "வச்சிருக்கேனா", "வச்சிருக்கீங்க",
  "குடுத்த", "குடுத்தேன்", "குடுத்திருக்கேன்", "கொடுத்து", "கொடுத்திருக்கின்றனர்",
  "செய்திருக்காங்க", "செய்யனும்", "வேணும்", "ணும்", "னும்", "தர", "தரணும்", "வரனும்", "வரும்",
  "இருக்காங்க", "மட்டும்", "எந்த", "நகையும்", "இன்னும்",
  "இன்றைய", "நேற்றுக்கு", "நாளைய", "ஆமா", "தேதி", "சரியாக", "சொல்லுங்க", "கேளுங்க",
  "எடுத்துக்காட்டு", "மொய்ய", "மொய்யும்", "நகையை", "அனைத்தும்", "தெடு", "பற்றி", "பெயர்",
  "என்னுடைய", "உன்னுடைய", "வானிலை", "கேள்வி", "பண்ணலை", "பண்றேன்", "வேண்டிய", "ஓட", "எடுங்க",
  "கிட்ட", "கிட", "கோ", "வச்சிருந்தாரு", "வச்சிருக்காரு", "செஞ்சாச்சு", "கொடுத்திருந்தீங்க", "கொடுத்திருக்கீங்க", "கொடுத்திருக்கான்",
  "ஐ", "இடம்", "அப்படின்னு", "என்கிட்ட", "நல்ல", "யாருக்கும்", "செய்யணும்னு", "எதுவும்", "வரணும்னு", "எல்லாம்", "எல்லாரும்",
  "பாருங்க", "தமிழ்ல", "பண்ணுங்க", "இதுவரைக்கும்", "சொன்ன", "உடனே", "கேக்குறேன்", "பேசுங்க", "எடுத்தா", "எழுத்து", "தானா",
  "பண்ணி", "ஆக்கும்", "பண்ணும்", "முன்னாடி", "பண்ணலாம்", "வராது", "ஆகுது", "பண்ணு", "புது", "மகள்", "கல்யாணம்", "இப்போ",
  // Keep the requested manual pronunciation example visible in the script too.
  "Tamilai", "tamilai"
];

const defaultTerms = (): MoiPronunciationTerm[] => [
  // Script lines are spoken text; pronunciation entries are opt-in mappings.
  // Use “Sync to terms” in Settings to create one for every script line.
  { id: "example-tamilai", script: "Tamilai", pronunciation: "tamil-ai", enabled: true },
  { id: "example-tamilai-lower", script: "tamilai", pronunciation: "tamil-ai", enabled: true }
];

export const DEFAULT_MOI_VOICE_CONFIG: MoiVoiceAgentConfig = {
  inputLanguage: "ta-IN",
  language: "ta-IN",
  voiceURI: "",
  rate: 0.95,
  volume: 1,
  script: DEFAULT_MOI_VOICE_SCRIPT_LINES.join("\n"),
  pronunciationTerms: defaultTerms()
};

const textValue = (value: unknown, fallback: string): string => typeof value === "string" ? value : fallback;
const numberValue = (value: unknown, fallback: number, min: number, max: number): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};

export const normalizeMoiVoiceConfig = (value?: Partial<MoiVoiceAgentConfig> | null): MoiVoiceAgentConfig => {
  const input = value && typeof value === "object" ? value : {};
  const terms = Array.isArray(input.pronunciationTerms)
    ? input.pronunciationTerms.map((term, index) => ({
        id: textValue(term?.id, `term-${index + 1}`).slice(0, 120),
        script: textValue(term?.script, "").slice(0, 500),
        pronunciation: textValue(term?.pronunciation, "").slice(0, 500),
        enabled: term?.enabled !== false
      }))
    : defaultTerms();
  return {
    inputLanguage: textValue(input.inputLanguage, DEFAULT_MOI_VOICE_CONFIG.inputLanguage),
    language: textValue(input.language, DEFAULT_MOI_VOICE_CONFIG.language),
    voiceURI: textValue(input.voiceURI, "").slice(0, 300),
    rate: numberValue(input.rate, DEFAULT_MOI_VOICE_CONFIG.rate, 0.5, 2),
    volume: numberValue(input.volume, DEFAULT_MOI_VOICE_CONFIG.volume, 0, 1),
    script: textValue(input.script, DEFAULT_MOI_VOICE_CONFIG.script).slice(0, 20000),
    pronunciationTerms: terms
  };
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const applyMoiPronunciation = (text: string, config: MoiVoiceAgentConfig): string => {
  const result = String(text ?? "");
  const terms = [...config.pronunciationTerms]
    .filter(term => term.enabled && term.script.trim() && term.pronunciation.trim() && term.script.trim() !== term.pronunciation.trim())
    .sort((left, right) => right.script.trim().length - left.script.trim().length);
  if (!terms.length) return result;

  // Replace against the original text in one pass. A pronunciation such as
  // "Tamilai" must not be accidentally mapped a second time by another term.
  const pattern = new RegExp(terms.map(term => escapeRegExp(term.script.trim())).join("|"), "gi");
  const exact = new Map(terms.map(term => [term.script.trim(), term.pronunciation.trim()]));
  const lower = new Map(terms.map(term => [term.script.trim().toLowerCase(), term.pronunciation.trim()]));
  return result.replace(pattern, match => exact.get(match) ?? lower.get(match.toLowerCase()) ?? match);
};

/** Speak with the account's saved voice settings. Returns false when the browser cannot speak. */
export const speakMoiVoiceText = (text: string, config: MoiVoiceAgentConfig, applyPronunciation = true): boolean => {
  if (typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") return false;
  const spokenText = (applyPronunciation ? applyMoiPronunciation(text, config) : String(text ?? "")).trim();
  if (!spokenText) return false;
  try {
    const synthesis = window.speechSynthesis;
    synthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spokenText);
    utterance.lang = config.language;
    utterance.rate = config.rate;
    utterance.volume = config.volume;
    const voices = synthesis.getVoices();
    const selected = voices.find(voice => voice.voiceURI === config.voiceURI);
    const language = config.language.toLowerCase();
    const matching = voices.find(voice => voice.lang.toLowerCase() === language)
      || voices.find(voice => voice.lang.toLowerCase().startsWith(language.split("-")[0]));
    utterance.voice = selected ?? matching ?? null;
    synthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
};
