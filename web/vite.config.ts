import { createReadStream, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";

const BUILD = join(import.meta.dirname, "../data/build");

/** Geliştirirken ve `vite preview`da `/veri/`, kurulmuş son veri sürümünden okunur. */
function data(): Plugin {
  const serve = (use: (path: string, handler: (req: { url?: string }, res: import("node:http").ServerResponse, next: () => void) => void) => void) =>
    use("/veri", ({ url = "" }, res, next) => {
      const version = readFileSync(join(BUILD, "current"), "utf8").trim();
      const [, folder, name] = url.match(/^\/(\d{8}-\d{6})\/(\w+\.dat)$/) ?? [];
      const file = url.startsWith("/meta.json") ? join(BUILD, version, "meta.json") : folder && join(BUILD, folder, "veri", name);
      if (!file || !existsSync(file)) return next();
      res.setHeader("Content-Type", file.endsWith(".json") ? "application/json" : "application/octet-stream");
      createReadStream(file).pipe(res);
    });
  return {
    name: "istanbul-veri",
    // Dönen işlevi Vite sonradan çağırır; bu yüzden hiçbir şey dönmez.
    configureServer: (server) => void serve((path, handler) => server.middlewares.use(path, handler)),
    configurePreviewServer: (server) => void serve((path, handler) => server.middlewares.use(path, handler)),
  };
}

/** İlk kare (gökyüzü ve siluet) index.html'in içine gömülür: ekrana gelmek için hiçbir dosyayı beklemez. */
function splash(): Plugin {
  const folder = join(import.meta.dirname, "src/opening");
  const make = async () => {
    const out = await build({
      configFile: false,
      logLevel: "error",
      build: { write: false, minify: true, lib: { entry: join(folder, "splash.ts"), formats: ["iife"], name: "acilis" } },
    });
    const [{ output }] = out as unknown as { output: { code: string }[] }[];
    const css = readFileSync(join(folder, "splash.css"), "utf8").replace(/\s*\n\s*/g, "");
    return `<style>${css}</style><script>${output[0].code.replaceAll("</script", "<\\/script").trim()}</script>`;
  };
  return {
    name: "istanbul-acilis",
    transformIndexHtml: { order: "post", handler: async (html, { bundle }) => {
      const stage = Object.keys(bundle ?? {}).find((name) => /stage-[^/]*\.js$/.test(name));
      return html.replace("<!-- acilis -->", await make()).replace("</title>", stage ? `</title>\n    <link rel="modulepreload" crossorigin href="./${stage}" />` : "</title>");
    } },
  };
}

export default defineConfig({
  // Göreli adresler: site kök dizinde de alt klasörde de (GitHub Pages) çalışır.
  base: "./",
  plugins: [react(), data(), splash()],
  server: { port: 5173 },
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 2500 },
});
