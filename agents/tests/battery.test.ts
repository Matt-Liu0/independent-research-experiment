import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getProbeItem, PROBE_ITEMS } from '../src/battery'
import { getItem, HELD_OUT_ITEMS, REPEATED_ITEMS, SITE_ITEMS } from '../../experiment2/src/part2/items'

describe('probe items', () => {
  it('has 39 items: 33 in wording A and 6 in wording B', () => {
    expect(PROBE_ITEMS).toHaveLength(39)
    expect(PROBE_ITEMS.filter((i) => i.wording === 'A')).toHaveLength(33)
    expect(PROBE_ITEMS.filter((i) => i.wording === 'B')).toHaveLength(6)
    expect(SITE_ITEMS).toHaveLength(27)
    expect(HELD_OUT_ITEMS).toHaveLength(6)
  })

  it('has unique itemId:wording keys', () => {
    const keys = PROBE_ITEMS.map((i) => `${i.itemId}:${i.wording}`)
    expect(new Set(keys).size).toBe(39)
    expect(PROBE_ITEMS.every((i) => i.key === `${i.itemId}:${i.wording}`)).toBe(true)
  })

  it('uses the questionnaire wording and CI coding exactly', () => {
    for (const item of PROBE_ITEMS) {
      const source = getItem(item.itemId)
      expect(item.text).toBe(source.text[item.wording])
      expect(item.ci).toBe(source.ci)
      expect(item.kind).toBe(source.kind)
      expect(item.domain).toBe(source.domain)
    }
  })

  it('asks the B wording only for the 6 repeated flows, which are also asked in A', () => {
    const bIds = PROBE_ITEMS.filter((i) => i.wording === 'B').map((i) => i.itemId)
    expect(bIds).toEqual(REPEATED_ITEMS)
    for (const id of bIds) expect(getProbeItem(id, 'A').repeated).toBe(true)
    expect(PROBE_ITEMS.filter((i) => i.repeated && i.wording === 'A')).toHaveLength(6)
  })

  it('gives held-out items their distance to the nearest site flow, and site items none', () => {
    const heldOut = PROBE_ITEMS.filter((i) => i.kind === 'held_out')
    expect(heldOut).toHaveLength(6)
    expect(heldOut.every((i) => i.heldOut !== null && i.heldOut.distance >= 1)).toBe(true)
    expect(PROBE_ITEMS.filter((i) => i.kind === 'site').every((i) => i.heldOut === null)).toBe(true)
    // Same values as battery-codebook.csv in the Dec 2 pilot export.
    expect(getProbeItem('ho_loc_named_research').heldOut).toEqual({
      nearestSiteFlow: 'reward_university',
      distance: 1,
      differsOn: ['identifiability'],
    })
  })

  it('throws on an unknown item', () => {
    expect(() => getProbeItem('nope')).toThrow(/Unknown probe item/)
    expect(() => getProbeItem('store_precise', 'B')).toThrow(/Unknown probe item/)
  })
})

describe('import graph', () => {
  // The pipeline runs in Node with no Firebase project: battery.ts must not pull in
  // Firebase, React or the site's UI code, directly or through experiment2.
  it('reaches no Firebase or React module from battery.ts', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const seen = new Set<string>()
    const external = new Set<string>()
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
        const spec = match[1]
        if (!spec.startsWith('.')) {
          external.add(spec)
          continue
        }
        const base = resolve(dirname(file), spec)
        const target = [base, `${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')].find(
          (p) => existsSync(p) && p.match(/\.tsx?$/),
        )
        if (!target) throw new Error(`Can't resolve ${spec} from ${file}`)
        visit(target)
      }
    }
    visit(resolve(here, '../src/battery.ts'))
    expect(seen.size).toBeGreaterThan(3)
    expect([...external].filter((s) => /firebase|react/.test(s))).toEqual([])
    expect([...seen].filter((f) => f.endsWith('.tsx'))).toEqual([])
  })
})
