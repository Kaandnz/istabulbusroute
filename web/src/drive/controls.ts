/** Klavye, oyun kolu ve dokunmatik pedallar tek direksiyonda birleşir. */
import type { Pedals } from "./physics";

export type Act = "view" | "horn" | "rescue" | "bare" | "cat" | "leave" | "start";

const KEYS: Record<string, keyof typeof HELD> = {
  KeyW: "gas", ArrowUp: "gas", KeyS: "brake", ArrowDown: "brake", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", Space: "hand", KeyB: "behind",
}; // prettier-ignore
const HELD = { gas: false, brake: false, left: false, right: false, hand: false, behind: false };
const ACTS: Record<string, Act> = { KeyC: "view", KeyH: "horn", KeyR: "rescue", KeyU: "bare", KeyK: "cat", Escape: "leave", Enter: "start" };

export class Controls {
  /** Ekrandaki pedallar ve direksiyon; `Drive.tsx` yazar. */
  readonly touch: Pedals = { gas: 0, brake: 0, steer: 0, hand: false };
  private held = { ...HELD };
  /** "Arkana bak" düğmesi basılı. */
  back = false;
  private buttons: boolean[] = [];
  private act: (what: Act) => void;

  constructor(act: (what: Act) => void) {
    this.act = act;
    addEventListener("keydown", this.down, true);
    addEventListener("keyup", this.up, true);
    addEventListener("blur", this.release);
    document.addEventListener("visibilitychange", this.release);
  }

  private down = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
    // Düğme klavyeyle seçilirken boşluk ve Enter onundur.
    const button = (e.target as Element | null)?.closest?.("button, a, input");
    if (button && (e.code === "Enter" || e.code === "Space") && button.matches(":focus-visible")) return;
    const key = KEYS[e.code];
    const act = ACTS[e.code];
    if (!key && !act) return;
    e.preventDefault();
    e.stopPropagation();
    if (key) this.held[key] = true;
    else if (!e.repeat) this.act(act);
  };
  private up = (e: KeyboardEvent) => {
    const key = KEYS[e.code];
    if (key) this.held[key] = false;
  };
  /** Sekme değişince basılı tuş takılı kalmasın. */
  private release = () => {
    Object.assign(this.held, HELD);
    this.back = false;
    Object.assign(this.touch, { gas: 0, brake: 0, steer: 0, hand: false });
  };

  /** Arkaya bakılıyor mu; basılı tutuldukça. */
  get behind(): boolean {
    return this.back || this.held.behind || !!navigator.getGamepads?.().find((p) => p?.connected)?.buttons[5]?.pressed;
  }

  /** Her karede bir kez; sonuç arabanın pedallarına yazılır. */
  read(out: Pedals) {
    const { held, touch } = this;
    out.gas = Math.max(held.gas ? 1 : 0, touch.gas);
    out.brake = Math.max(held.brake ? 1 : 0, touch.brake);
    out.steer = Math.min(1, Math.max(-1, (held.left ? 1 : 0) - (held.right ? 1 : 0) + touch.steer));
    out.hand = held.hand || touch.hand;
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) return;
    const stick = pad.axes[0] ?? 0;
    if (Math.abs(stick) > 0.12) out.steer = -Math.sign(stick) * ((Math.abs(stick) - 0.12) / 0.88) ** 1.5;
    out.gas = Math.max(out.gas, pad.buttons[7]?.value ?? 0);
    out.brake = Math.max(out.brake, pad.buttons[6]?.value ?? 0);
    out.hand ||= !!pad.buttons[0]?.pressed;
    for (const [i, act] of [[1, "horn"], [3, "view"], [2, "rescue"], [8, "bare"]] as const) {
      const now = !!pad.buttons[i]?.pressed;
      if (now && !this.buttons[i]) this.act(act);
      this.buttons[i] = now;
    }
  }

  dispose() {
    removeEventListener("keydown", this.down, true);
    removeEventListener("keyup", this.up, true);
    removeEventListener("blur", this.release);
    document.removeEventListener("visibilitychange", this.release);
  }
}
