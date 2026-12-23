/** İşçiye soru soran taraf. */
import type { Answers, FromWorker, ToWorker } from "./worker.ts";

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "yol-tarifi" });
const waiting = new Map<number, { resolve: (value: never) => void; reject: (err: Error) => void }>();
let last = 0;

worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  const who = waiting.get(data.id);
  waiting.delete(data.id);
  if (!who) return; // vazgeçilmiş soru
  if ("error" in data) who.reject(new Error(data.error));
  else who.resolve(data.value as never);
};
worker.onerror = (e) => {
  for (const who of waiting.values()) who.reject(new Error(e.message || "Hesaplama durdu"));
  waiting.clear();
};

export function give(message: Extract<ToWorker, { give: string }>) {
  worker.postMessage(message, message.give === "network" ? [message.value] : []);
}

export function ask<K extends keyof Answers>(what: K, args: Parameters<Answers[K]>, signal?: AbortSignal): Promise<Awaited<ReturnType<Answers[K]>>> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const id = ++last;
    waiting.set(id, { resolve, reject });
    signal?.addEventListener("abort", () => waiting.delete(id) && reject(signal.reason), { once: true });
    worker.postMessage({ id, ask: what, args } satisfies ToWorker);
  });
}
