/** Araçtaki durak anonsu: iki notalık gong; cihazda doğal bir ses varsa durak adını da söyler. */
let audio: AudioContext | null = null;
export const context = () => (audio ??= new AudioContext());

function chime() {
  audio ??= new AudioContext();
  const now = audio.currentTime;
  // Gong metaldir: üst sesleri tam kat değildir ve temelden önce söner.
  [587.33, 466.16].forEach((frequency, i) => {
    const at = now + i * 0.42;
    for (const [ratio, loud, long] of [[1, 0.13, 1.7], [2.004, 0.045, 1.1], [2.76, 0.03, 0.6], [5.41, 0.012, 0.25]]) {
      const tone = audio!.createOscillator();
      const volume = audio!.createGain();
      tone.frequency.value = frequency * ratio;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(loud, at + 0.006);
      volume.gain.exponentialRampToValueAtTime(0.0004, at + long);
      tone.connect(volume).connect(audio!.destination);
      tone.start(at);
      tone.stop(at + long + 0.05);
    }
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

/** İnsan gibi konuşan ses; telefonların hazır sesi robot gibi olduğundan o hiç kullanılmaz. */
function natural(lang: "tr" | "en"): SpeechSynthesisVoice | null {
  if (!("speechSynthesis" in window)) return null;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang));
  return voices.find((v) => /natural|neural|premium|enhanced|geliştirilmiş|siri/i.test(`${v.name} ${v.voiceURI}`)) ?? null;
}
// Ses listesi ilk istekte boş gelir; önceden istenir.
if ("speechSynthesis" in globalThis) speechSynthesis.getVoices();

/** `gong`: durak anonsu. Yön tarifinde gong çalmaz. */
export function announce(text: string, lang: "tr" | "en", gong = true) {
  if (gong) chime();
  const voice = natural(lang);
  if (!voice) return;
  const speech = new SpeechSynthesisUtterance(text);
  speech.voice = voice;
  speech.lang = voice.lang;
  speech.rate = 0.95;
  speechSynthesis.cancel();
  setTimeout(() => speechSynthesis.speak(speech), gong ? 1150 : 0);
}

export function hush() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}
