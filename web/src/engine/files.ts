/** Veri dosyaları. Adres sürümü içerir, içerik hiç değişmez; tarayıcı ve çevrimdışı kayıt sonsuza dek saklayabilir. */

/** Hepsi gzip'li iner. Barındırma hizmeti kendisi açıp verdiyse dokunulmaz. */
export async function unpack(packed: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = new Uint8Array(packed, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return packed;
  return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** `base`: `…/veri/<sürüm>/` */
export async function readFile(base: string, name: "index" | "network" | "routes" | "pois" | "tables"): Promise<ArrayBuffer> {
  const response = await fetch(`${base}${name}.dat`);
  if (!response.ok) throw new Error(`${name} alınamadı (${response.status})`);
  return unpack(await response.arrayBuffer());
}
