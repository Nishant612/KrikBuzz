import { useEffect, useRef, useState } from "react";
import { Mic, Volume2, Square, X } from "lucide-react";
type Recognition = {
  lang: string;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type Constructor = new () => Recognition;
const browser = window as Window & {
  SpeechRecognition?: Constructor;
  webkitSpeechRecognition?: Constructor;
};
const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
export function Voice({
  edit,
  answer,
}: {
  edit: (s: string) => void;
  answer: string | undefined;
}) {
  const [listening, listen] = useState(false),
    [speaking, speak] = useState(false),
    [message, report] = useState("");
  const active = useRef<Recognition | null>(null);
  const audio = useRef<SpeechSynthesisUtterance | null>(null);
  function quiet() {
    if (audio.current) {
      audio.current = null;
      window.speechSynthesis.cancel();
    }
    speak(false);
  }
  function cancel() {
    const r = active.current;
    active.current = null;
    r?.abort();
    listen(false);
    report("Dictation cancelled.");
  }
  useEffect(
    () => () => {
      const r = active.current;
      active.current = null;
      r?.abort();
      if (audio.current) {
        audio.current = null;
        window.speechSynthesis.cancel();
      }
    },
    [],
  );
  useEffect(() => {
    quiet();
  }, [answer]);
  function start() {
    if (!Recognizer) return;
    quiet();
    try {
      const r = (active.current = new Recognizer());
      r.lang = "en-IN";
      r.interimResults = false;
      r.onresult = (e) => {
        if (active.current !== r) return;
        const transcript = e.results[0]?.[0]?.transcript.trim();
        active.current = null;
        listen(false);
        if (!transcript) {
          report("No speech detected. Try again or type.");
          return;
        }
        edit(transcript.slice(0, 300));
        report("Review your question, then press Send.");
        document.getElementById("question")?.focus();
      };
      r.onerror = (e) => {
        if (active.current !== r) return;
        active.current = null;
        listen(false);
        report(
          ["not-allowed", "service-not-allowed"].includes(e.error)
            ? "Microphone permission denied. Type your question or allow microphone access in browser settings."
            : "Could not hear a question. Try again or type.",
        );
      };
      r.onend = () => {
        if (active.current === r) {
          active.current = null;
          listen(false);
          report("No transcript received. Try again or type.");
        }
      };
      r.start();
      listen(true);
      report("Listening…");
    } catch {
      active.current = null;
      listen(false);
      report("Microphone unavailable. Type your question.");
    }
  }
  function read() {
    if (!answer) return;
    const u = (audio.current = new SpeechSynthesisUtterance(answer));
    u.lang = "en-IN";
    u.onend = () => {
      if (audio.current === u) {
        audio.current = null;
        speak(false);
      }
    };
    u.onerror = () => {
      if (audio.current === u) {
        audio.current = null;
        speak(false);
        report("Read aloud unavailable.");
      }
    };
    speak(true);
    window.speechSynthesis.speak(u);
  }
  return (
    <div className="voice">
      <div className="flex flex-wrap gap-3">
        {Recognizer && window.isSecureContext ? (
          listening ? (
            <>
              <button className="small" onClick={() => active.current?.stop()}>
                <Square />
                Stop listening
              </button>
              <button className="small" onClick={cancel}>
                <X />
                Cancel
              </button>
            </>
          ) : (
            <button className="small" onClick={start}>
              <Mic />
              Dictate question
            </button>
          )
        ) : (
          <small>
            Voice input unavailable here. Type your question instead.
          </small>
        )}
        {answer &&
          window.speechSynthesis &&
          typeof SpeechSynthesisUtterance !== "undefined" &&
          !listening && (
            <button className="small" onClick={speaking ? quiet : read}>
              <Volume2 />
              {speaking ? "Stop reading" : "Read answer"}
            </button>
          )}
      </div>
      <small role="status">
        {message ||
          (Recognizer && window.isSecureContext
            ? "Your browser may process speech online. You choose when to send."
            : "")}
      </small>
    </div>
  );
}
