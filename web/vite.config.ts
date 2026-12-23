import { createReadStream, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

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
    configureServer: (server) => serve((path, handler) => server.middlewares.use(path, handler)),
    configurePreviewServer: (server) => serve((path, handler) => server.middlewares.use(path, handler)),
  };
}

export default defineConfig({
  // Göreli adresler: site kök dizinde de alt klasörde de (GitHub Pages) çalışır.
  base: "./",
  plugins: [react(), data()],
  server: { port: 5173 },
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 2500 },
});
