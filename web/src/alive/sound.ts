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

/** İnme uyarısı: ortam sesinin üstünde duyulsun diye tiz ve üç vuruş; `now` şimdi inilecekse. */
export function alarm(now: boolean) {
  const audio = context();
  void audio.resume();
  const notes = now ? [880, 1174.7, 880, 1174.7, 1568] : [784, 1046.5, 1318.5];
  notes.forEach((frequency, i) => {
    const at = audio.currentTime + i * (now ? 0.16 : 0.2);
    const volume = audio.createGain();
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.42, at + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.42);
    volume.connect(audio.destination);
    for (const [type, ratio] of [["triangle", 1], ["sine", 2]] as const) {
      const tone = audio.createOscillator();
      tone.type = type;
      tone.frequency.value = frequency * ratio;
      tone.connect(volume);
      tone.start(at);
      tone.stop(at + 0.45);
    }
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
