/** Arayüz dili. Anahtar Türkçe metnin kendisidir; İngilizcesi `en.ts`'te. */
import { createElement, Fragment, type ReactNode, useSyncExternalStore } from "react";
import { EN } from "./en";

export type Lang = "tr" | "en";
const KEY = "dil";

const initial = (): Lang => {
  const saved = localStorage.getItem(KEY);
  if (saved === "tr" || saved === "en") return saved;
  return navigator.language.toLowerCase().startsWith("tr") ? "tr" : "en";
};

let lang: Lang = initial();
document.documentElement.lang = lang;
const listeners = new Set<() => void>();

export const getLang = () => lang;
export function setLang(next: Lang) {
  lang = next;
  localStorage.setItem(KEY, next);
  document.documentElement.lang = next;
  listeners.forEach((f) => f());
}
export function onLang(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
export const useLang = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    getLang,
  );

/** `t("{n} durak", { n: 5 })` */
export function t(text: string, values?: Record<string, string | number>): string {
  let found = lang === "en" ? (EN[text] ?? text) : text;
  if (lang === "en" && Number(values?.n) === 1) found = found.replace(/(\{n\}(?: more)? \w+?)s\b/, "$1"); // "1 line"
  return values ? found.replace(/\{(\w+)\}/g, (all, k) => String(values[k] ?? all)) : found;
}

/** `t` gibi, ama yer tutuculara bileşen konur: dillerin söz dizimi farklı olduğu için. */
export function tx(text: string, nodes: Record<string, ReactNode>): ReactNode {
  const found = lang === "en" ? (EN[text] ?? text) : text;
  return found
    .split(/(\{\w+\})/)
    .map((part, i) => createElement(Fragment, { key: i }, part[0] === "{" ? nodes[part.slice(1, -1)] : part));
}

export const locale = () => (lang === "en" ? "en-GB" : "tr-TR");
/** Cümle içinde geçen Türkçe adı küçük harfe çevirirken I/İ bozulmasın. */
export const lower = (text: string) => text.toLocaleLowerCase(locale());
