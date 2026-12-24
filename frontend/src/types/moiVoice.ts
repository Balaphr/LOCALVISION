export interface MoiPronunciationTerm {
  id: string;
  script: string;
  pronunciation: string;
  enabled: boolean;
}

export interface MoiVoiceAgentConfig {
  inputLanguage: string;
  language: string;
  voiceURI: string;
  rate: number;
  volume: number;
  script: string;
  pronunciationTerms: MoiPronunciationTerm[];
}
