/** Arama metnini sadeleştirme. `pipeline/pois.py` içindeki `fold` ile aynı kural. */

const PLAIN: Record<string, string> = {
  ı: "i", ş: "s", ç: "c", ğ: "g", ö: "o", ü: "u", â: "a", î: "i", û: "u", é: "e", è: "e", ê: "e", á: "a", à: "a", ä: "a", ó: "o", í: "i", ñ: "n",
}; // prettier-ignore
const MARKS = /\p{Mn}/gu;
const OTHER = /[^\p{L}\p{N}]+/gu;

/** "Şişli" ile "sisli" aynı aramadır. Kesme işareti atılır, öteki noktalama boşluk sayılır. */
export function plain(text: string): string {
  let out = text.replaceAll("I", "ı").replaceAll("İ", "i").toLowerCase();
  // Adların çoğunda bu birkaç harf var; on binlerce adda Unicode ayrıştırması pahalı.
  out = out.replace(/[^\x00-\x7f]/g, (c) => PLAIN[c] ?? c);
  if (/[^\x00-\x7f]/.test(out)) out = out.normalize("NFKD").replace(MARKS, "").toLowerCase();
  return out.replace(/['’]/g, "").replace(OTHER, " ").trim();
}
