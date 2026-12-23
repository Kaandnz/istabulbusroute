/** Araçtaki durak anonsu: iki notalık zil ve tarayıcının kendi sesiyle durak adı. */
let audio: AudioContext | null = null;
export const context = () => (audio ??= new AudioContext());

function chime() {
  audio ??= new AudioContext();
  const now = audio.currentTime;
  [659.25, 523.25].forEach((frequency, i) => {
    const tone = audio!.createOscillator();
    const volume = audio!.createGain();
    tone.type = "sine";
    tone.frequency.value = frequency;
    const at = now + i * 0.24;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.16, at + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0008, at + 0.7);
    tone.connect(volume).connect(audio!.destination);
    tone.start(at);
    tone.stop(at + 0.75);
  });
}

/** Kart okuyucunun kısa sesi. */
export const chimeOnce = () => chime();

export function announce(text: string, lang: "tr" | "en") {
  chime();
  if (!("speechSynthesis" in window)) return;
  const speech = new SpeechSynthesisUtterance(text);
  // Durak adları Türkçe; İngilizce arayüzde de Türkçe ses doğru okur.
  speech.lang = lang === "tr" ? "tr-TR" : "en-GB";
  speech.rate = 0.96;
  speechSynthesis.cancel();
  setTimeout(() => speechSynthesis.speak(speech), 620);
}

export function hush() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}
