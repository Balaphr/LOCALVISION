import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { GoldEntry, MoiEntry } from "../types/moi";
import { MoiIcon } from "./MoiIcon";

interface Props {
  transcript: string;
  answer: string;
  listening: boolean;
  thinking: boolean;
  created: MoiEntry | GoldEntry | null;
  matchCount: number;
  onStartListening: (forceSpeak?: boolean) => boolean | void;
  onStopListening: (cancel?: boolean) => void;
  onSpeak: (text: string) => void;
}

/** A small, always-available voice entry point for the Moi Book workspace. */
export function MoiVoiceWidget({
  transcript,
  answer,
  listening,
  thinking,
  created,
  matchCount,
  onStartListening,
  onStopListening,
  onSpeak
}: Props) {
  const [open, setOpen] = useState(false);
  const [pressing, setPressing] = useState(false);
  const pressTimer = useRef<number | null>(null);
  const pressActive = useRef(false);
  const pressHeld = useRef(false);
  const listeningRef = useRef(listening);

  useEffect(() => {
    listeningRef.current = listening;
    if (!listening) setPressing(false);
  }, [listening]);

  const clearPressTimer = () => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };

  const resetPress = () => {
    clearPressTimer();
    pressActive.current = false;
    pressHeld.current = false;
    setPressing(false);
  };

  useEffect(() => () => {
    clearPressTimer();
    if (pressActive.current || listeningRef.current) onStopListening(true);
  }, [onStopListening]);

  const close = () => {
    // Always invalidate the session: the prop can lag one render behind a
    // recognition that was just started by a keyboard or pointer gesture.
    onStopListening(true);
    resetPress();
    setOpen(false);
  };

  const beginPress = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (thinking) return;
    event.preventDefault();
    clearPressTimer();
    pressHeld.current = false;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* best-effort */ }

    // Stop a recognition started by the keyboard/assistive-technology toggle.
    if (listening) {
      onStopListening(false);
      return;
    }

    // Start inside the pointer gesture for browser microphone permission.
    // Release finalizes a long press; a short press cancels instead.
    const started = onStartListening(true);
    if (started === false) {
      resetPress();
      return;
    }
    pressActive.current = true;
    pressTimer.current = window.setTimeout(() => {
      pressHeld.current = true;
      setPressing(true);
      pressTimer.current = null;
    }, 450);
  };

  const endPress = () => {
    if (!pressActive.current) return;
    const wasHeld = pressHeld.current;
    resetPress();
    // stop() allows Web Speech to deliver the final transcript and ask the
    // agent. abort() is used for a short press or an interrupted gesture.
    onStopListening(!wasHeld);
  };

  const cancelPress = () => {
    if (pressActive.current) onStopListening(true);
    resetPress();
  };

  const click = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    // Keyboard and assistive-technology clicks provide an accessible toggle.
    if (event.detail !== 0) return;
    if (listening) onStopListening(false);
    else if (!thinking) onStartListening(true);
  };

  return <div className="moi-voice-fab-wrap">
    {open && <section id="moi-voice-mini" className="moi-voice-mini" aria-label="Mini Moi Book voice assistant" onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      <div className="moi-voice-mini-header">
        <div><strong><MoiIcon name="mic" /> Moi Voice</strong><small>Hold to speak · release to send · answer speaks aloud</small></div>
        <button type="button" onClick={close} aria-label="Close mini voice assistant"><MoiIcon name="close" size={16} /></button>
      </div>
      <div className="moi-voice-mini-body" aria-live="polite">
        {thinking && <p className="moi-voice-mini-status">Teidum… / Thinking…</p>}
        {transcript && <p className="moi-voice-mini-transcript">நீங்க: “{transcript}”</p>}
        {answer ? <p className="moi-voice-mini-answer">{answer}</p> : <p className="moi-voice-mini-status">Mic-ஐ long press பண்ணி பேசுங்க.</p>}
        {created && <p className="moi-voice-mini-status"><MoiIcon name="check" /> {created.person} entry save aachu.</p>}
        {matchCount > 0 && <small className="moi-voice-mini-status">{matchCount} matching {matchCount === 1 ? "entry" : "entries"} · full list-la check pannunga</small>}
      </div>
      <button
        type="button"
        className={`moi-voice-long-press${listening ? " listening" : ""}${pressing ? " pressing" : ""}`}
        onPointerDown={beginPress}
        onPointerUp={endPress}
        onPointerCancel={cancelPress}
        onLostPointerCapture={cancelPress}
        onClick={click}
        onContextMenu={(event) => event.preventDefault()}
        disabled={thinking}
        aria-label="Hold to speak. Release to send."
        aria-pressed={listening}
        aria-busy={thinking}
      >
        {listening
          ? (pressing ? <><span className="moi-live-dot" /> Release to send</> : <><span className="moi-live-dot" /> Listening… keep holding</>)
          : <><MoiIcon name="mic" /> Hold to speak</>}
      </button>
      {answer && <button type="button" className="moi-voice-replay" onClick={() => onSpeak(answer)}><MoiIcon name="volume" /> Answer-ஐ மறுபடி கேளு</button>}
    </section>}
    <button
      type="button"
      className={`moi-voice-fab${open ? " open" : ""}`}
      onClick={() => open ? close() : setOpen(true)}
      aria-label={open ? "Close Moi Book voice assistant" : "Open Moi Book voice assistant"}
      aria-expanded={open}
      aria-controls="moi-voice-mini"
      title="Moi Voice · click to open"
    >
      <span aria-hidden="true">{open ? <MoiIcon name="close" /> : <MoiIcon name="mic" />}</span><small>Voice</small>
    </button>
  </div>;
}
