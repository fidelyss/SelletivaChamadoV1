import { defineConfig } from "tsup";

// Gera dist/server.js e dist/worker.js com o pacote @selletiva/shared embutido
export default defineConfig({
  entry: { server: "src/server.ts", worker: "src/worker.ts", seed: "prisma/seed.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  noExternal: ["@selletiva/shared"],
  banner: {
    // alguns pacotes CommonJS usam require() dinâmico
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
