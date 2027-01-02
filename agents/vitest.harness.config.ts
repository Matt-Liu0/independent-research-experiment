import { defineConfig } from 'vitest/config'

// The harness end-to-end tests (a real browser, minutes long), kept out of `npm test`.
export default defineConfig({ test: { include: ['tests-harness/**/*.test.ts'], testTimeout: 60_000, fileParallelism: false } })
