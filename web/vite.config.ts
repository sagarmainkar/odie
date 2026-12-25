import { defineConfig, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

/** The commit this build is made from ("a1b2c3d"); "unknown" without git (a snapshot). */
function commit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim() || "unknown";
  } catch {
    return "unknown";
  }
}

/** What pdf.js fetches by name while it draws: the decoders for scanned pictures and the character maps (src/pdf.ts). */
const PDF_PARTS = ["wasm", "cmaps"];

export default defineConfig(({ command }) => {
  // The page knows its build (freshness.ts), and dist/build.txt tells the server which build it serves (/api/health).
  // The dev server says "dev": it reloads by itself.
  const build = command === "build" ? commit() : "dev";
  return {
    define: { __ODIE_BUILD__: JSON.stringify(build) },
    plugins: [
      {
        name: "odie-build-file",
        apply: "build" as const,
        generateBundle() { this.emitFile({ type: "asset", fileName: "build.txt", source: build + "\n" }); },
      },
      {
        name: "odie-pdf-parts",
        apply: "build" as const,
        generateBundle() {
          for (const part of PDF_PARTS) {
            const folder = `node_modules/pdfjs-dist/${part}`;
            for (const file of readdirSync(folder)) {
              this.emitFile({ type: "asset", fileName: `pdf/${part}/${file}`, source: readFileSync(`${folder}/${file}`) });
            }
          }
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        strategies: "injectManifest",
        srcDir: "src",
        filename: "sw.ts",
        registerType: "autoUpdate",
        injectRegister: "auto",
        includeAssets: ["icon.svg"],
        manifest: {
          name: "Odie",
          short_name: "Odie",
          description: "Your personal assistant",
          display: "standalone",
          start_url: "/",
          scope: "/",
          background_color: "#F7F3EE",
          theme_color: "#F7F3EE",
          icons: [
            { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
            { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
          ],
        },
        injectManifest: { globPatterns: ["**/*.{js,css,html,svg,png,woff2}"], globIgnores: ["pdf/**"] },
        devOptions: { enabled: false },
      }),
    ],
    server: {
      proxy: { "/api": { target: "http://127.0.0.1:8000", changeOrigin: false } },
      fs: { allow: [searchForWorkspaceRoot(process.cwd()), "../evals/sample"] },  // the #sample screen's chat
    },
    preview: { allowedHosts: [".ts.net"], proxy: { "/api": { target: "http://127.0.0.1:8000", changeOrigin: false } } },  // branch preview over Tailscale
    test: { environment: "node", setupFiles: ["src/test-setup.ts"] },
  };
}) as any;
