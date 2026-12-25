// Writes agents/schema/policy.schema.json from src/policy/schema.ts, so the file can never drift
// from what the agents are actually sent. A test fails if the committed file is out of date.
//   npm run schema
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { POLICY_SCHEMA_FILE } from '../src/policy/schema'

const out = fileURLToPath(new URL('../schema/policy.schema.json', import.meta.url))
mkdirSync(fileURLToPath(new URL('../schema/', import.meta.url)), { recursive: true })
writeFileSync(out, JSON.stringify(POLICY_SCHEMA_FILE, null, 2) + '\n')
console.log(`Wrote ${out}`)
