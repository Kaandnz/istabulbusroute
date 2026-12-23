/** Uygulamanın saati. Gerçek zamanı izler, sarılabilir veya hızlandırılabilir. */
import type { Service } from "./types";

export const DAY_SECONDS = 86400;

const istanbul = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Istanbul",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function istanbulNow(): { seconds: number; service: Service } {
  const parts = Object.fromEntries(
    istanbul.formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const seconds =
    Number(parts.hour) * 3600 +
    Number(parts.minute) * 60 +
    Number(parts.second) +
    (Date.now() % 1000) / 1000;
  const service = parts.weekday === "Sat" ? 6 : parts.weekday === "Sun" ? 7 : 0;
  return { seconds, service };
}

const wrap = (t: number) => ((t % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;

class Clock {
  service: Service = istanbulNow().service;
  /** Gerçek bir saniyede geçen saniye. 1: canlı hız, 0: durmuş. */
  rate = 1;
  /** Gerçek İstanbul saatine bağlı mı. */
  live = true;

  private base = istanbulNow().seconds;
  private since = performance.now();
  private listeners = new Set<() => void>();
  private version = 0;
  private lastMinute = -1;

  /** Günün saniyesi, kesirli. Her karede çağrılabilir. */
  now(): number {
    return wrap(this.base + ((performance.now() - this.since) / 1000) * this.rate);
  }

  private rebase(t: number) {
    this.base = wrap(t);
    this.since = performance.now();
  }

  private emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  seek(t: number) {
    this.rebase(t);
    this.live = false;
    this.emit();
  }

  setRate(rate: number) {
    this.rebase(this.now());
    this.rate = rate;
    this.live = false;
    this.emit();
  }

  /** Bugünün tarifesi, seçilen günden bağımsız. */
  today = () => istanbulNow().service;

  setService(service: Service) {
    this.service = service;
    this.live = false;
    this.emit();
  }

  goLive() {
    const real = istanbulNow();
    this.rebase(real.seconds);
    this.service = real.service;
    this.rate = 1;
    this.live = true;
    this.emit();
  }

  /** Şu anki ayarı saklar; dönen işlev saati aynı hâle getirir (canlıysa yine canlıya). */
  remember(): () => void {
    const { live, rate, service } = this;
    const at = this.now();
    return () => {
      if (live) {
        this.goLive();
        return;
      }
      this.rebase(at);
      this.rate = rate > 60 ? 1 : rate;
      this.service = service;
      this.live = false;
      this.emit();
    };
  }

  /** Açılış: son `span` saniyeyi hızla oynatıp şu ana yumuşakça oturur. */
  sweepIn(span = 2700, ms = 3200) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const begin = performance.now();
    const step = () => {
      if (!this.live) return;
      const k = Math.min(1, (performance.now() - begin) / ms);
      const eased = 1 - (1 - k) ** 3;
      this.rebase(istanbulNow().seconds - span * (1 - eased));
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }

  /** Dakika değişince veya ayar değişince React'i uyarır; saniyede bir kareyi geçmez. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = () => this.version;

  tick() {
    const minute = Math.floor(this.now() / 60);
    if (minute !== this.lastMinute) {
      this.lastMinute = minute;
      this.emit();
    }
  }
}

export const clock = new Clock();
setInterval(() => clock.tick(), 100);
