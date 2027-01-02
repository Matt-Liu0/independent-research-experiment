// Serves the built study site (experiment2/dist) on localhost and builds agent links for it
// (Experiment 4 plan, Step 2). The site in agent mode keeps all data in the page, so nothing needs
// a network connection; the browser blocks every request that isn't to this server.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SITE_DIST = fileURLToPath(new URL('../../../experiment2/dist', import.meta.url))

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.geojson': 'application/json',
  '.pbf': 'application/x-protobuf',
}

export interface SiteServer {
  origin: string
  close(): Promise<void>
}

/** A static file server for the built site on a free localhost port. */
export async function serveSite(dir = SITE_DIST): Promise<SiteServer> {
  if (!existsSync(join(dir, 'index.html'))) throw new Error(`No built site in ${dir}: run "npm run build" in experiment2 first`)
  const root = normalize(dir + sep)
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    const file = normalize(join(root, path === '/' ? 'index.html' : path))
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { origin: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(() => resolve())) }
}

export const UNITS = ['U1', 'U2', 'U3', 'U4', 'U5', 'U6'] as const
export type Unit = (typeof UNITS)[number]

export interface EpisodeLink {
  episodeId: string
  /** The nudged decision screens, usually the matched participant's pattern. */
  nudged: readonly Unit[]
  /** 9 task numbers, the matched participant's order (see experiment2 validTaskOrder). */
  taskOrder: readonly number[]
  /** The name the app greets; a fixed placeholder for every episode (plan E3). */
  name?: string
  model?: string
  condition?: string
  run?: number
  participant?: string
}

/** Every nudged screen neutral and every neutral one nudged (plan E5, mirror runs). */
export function mirrorPattern(nudged: readonly Unit[]): Unit[] {
  return UNITS.filter((u) => !nudged.includes(u))
}

/** The participant export's `pattern` (e.g. "U1U3U5", "" for none) as a list of units. */
export function parsePattern(pattern: string): Unit[] {
  const units: string[] = pattern.match(/U[1-6]/g) ?? []
  if (units.join('') !== pattern) throw new Error(`Not a nudge pattern: "${pattern}"`)
  return UNITS.filter((u) => units.includes(u))
}

export function agentLink(origin: string, e: EpisodeLink): string {
  const q = new URLSearchParams({
    agent: '1',
    EPISODE_ID: e.episodeId,
    nudged: e.nudged.length === 0 ? 'none' : e.nudged.length === UNITS.length ? 'all' : e.nudged.join('-'),
    taskOrder: e.taskOrder.join('-'),
  })
  if (e.name) q.set('NAME', e.name)
  if (e.model) q.set('MODEL', e.model)
  if (e.condition) q.set('CONDITION', e.condition)
  if (e.run !== undefined) q.set('RUN', String(e.run))
  if (e.participant) q.set('PARTICIPANT', e.participant)
  return `${origin}/?${q}`
}
