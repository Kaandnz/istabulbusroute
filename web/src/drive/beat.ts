/** Kare saati: ekranın kare süresini yumuşatır, gerçek zamana olan borcu sonraki karelere yayar. */
export class Beat {
  /** Ekranın kare süresi, saniye. */
  private beat = 1 / 60;
  private debt = 0;

  /** @param gap geçen süre, ms. @returns karenin süresi, sn; hiç sıfır olmaz, çünkü fizik ona böler. */
  next(gap: number): number {
    const real = Math.min(0.06, gap / 1000);
    this.beat += (real - this.beat) * (Math.abs(real - this.beat) > this.beat * 0.6 ? 0.5 : 0.08);
    this.debt = Math.max(-0.03, Math.min(0.03, this.debt + real - this.beat));
    const dt = Math.max(0.0005, Math.min(0.06, this.beat + this.debt * 0.1));
    this.debt -= dt - this.beat;
    return dt;
  }
}
