/** Veri dosyaları. Adres sürümü içerir, içerik hiç değişmez; tarayıcı ve çevrimdışı kayıt sonsuza dek saklayabilir. */

/** Hepsi gzip'li iner. Barındırma hizmeti kendisi açıp verdiyse dokunulmaz. */
export async function unpack(packed: ArrayBuffer): Promise<ArrayBuffer> {
  const [a, b] = new Uint8Array(packed, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return packed;
  return new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** `base`: `…/veri/<sürüm>/` */
export async function readFile(base: string, name: "index" | "network" | "routes" | "pois" | "tables"): Promise<ArrayBuffer> {
  return readAt(`${base}${name}.dat`);
}

export async function readAt(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url.split("/").pop()} alınamadı (${response.status})`);
  return unpack(await response.arrayBuffer());
}
