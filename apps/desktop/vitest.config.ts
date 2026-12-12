import { resolve } from "node:path"
import { defineConfig } from "vitest/config"

const fonte = resolve(__dirname, "../../packages/tome/src")
export default defineConfig({
  resolve: { alias: [{ find: /^@runas\/tome$/, replacement: resolve(fonte, "index.ts") }, { find: /^@tome-fonte\//, replacement: fonte + "/" }] },
  test: { include: ["tests/**/*.test.ts"] },
})
