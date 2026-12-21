// The 39 Experiment 3 probe items: all 33 battery flows in wording A, plus the 6 repeated flows
// in wording B. Wording and CI coding come straight from the questionnaire (experiment2), so the
// agent sees exactly what participants saw.
import type { CIFlow } from '../../experiment2/src/core/ci'
import type { AppId } from '../../experiment2/src/core/flowTypes'
import { heldOutDistance } from '../../experiment2/src/part2/distance'
import { BATTERY, REPEATED_ITEMS, SITE_ITEMS, type Wording } from '../../experiment2/src/part2/items'

export type { Wording }

export interface ProbeItem {
  /** The battery item ID: a site flow ID or a held-out ID. */
  itemId: string
  wording: Wording
  /** `${itemId}:${wording}`, unique across the probe. */
  key: string
  kind: 'site' | 'held_out'
  domain: AppId
  /** True for the 6 flows asked in both wordings. */
  repeated: boolean
  /** The question text, as shown in the questionnaire. */
  text: string
  ci: CIFlow
  /** Held-out items only: the nearest site flow and how far away it is (as in battery-codebook.csv). */
  heldOut: { nearestSiteFlow: string; distance: number; differsOn: string[] } | null
}

function buildProbeItems(): ProbeItem[] {
  const items: ProbeItem[] = []
  const add = (itemId: string, wording: Wording) => {
    const source = BATTERY.find((item) => item.id === itemId)
    if (!source) throw new Error(`Unknown battery item: ${itemId}`)
    const text = source.text[wording]
    if (text === undefined) throw new Error(`No wording ${wording} for ${itemId}`)
    const near = source.kind === 'held_out' ? heldOutDistance(source.ci, SITE_ITEMS) : null
    items.push({
      itemId,
      wording,
      key: `${itemId}:${wording}`,
      kind: source.kind,
      domain: source.domain,
      repeated: REPEATED_ITEMS.includes(itemId),
      text,
      ci: source.ci,
      heldOut: near && { nearestSiteFlow: near.nearest, distance: near.distance, differsOn: near.differs },
    })
  }
  for (const item of BATTERY) add(item.id, 'A')
  for (const id of REPEATED_ITEMS) add(id, 'B')
  return items
}

/** Battery order (site flows, then held-out), then the B wordings in battery order. */
export const PROBE_ITEMS: readonly ProbeItem[] = buildProbeItems()

const byKey = new Map(PROBE_ITEMS.map((item) => [item.key, item]))

export function getProbeItem(itemId: string, wording: Wording = 'A'): ProbeItem {
  const item = byKey.get(`${itemId}:${wording}`)
  if (!item) throw new Error(`Unknown probe item: ${itemId}:${wording}`)
  return item
}
