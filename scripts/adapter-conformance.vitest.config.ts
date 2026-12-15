import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["scripts/__tests__/adapter-*.test.ts"], testTimeout: 5000 } });
