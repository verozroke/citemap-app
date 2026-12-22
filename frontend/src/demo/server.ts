// The CiteMap API, answered inside the browser (build with VITE_DEMO=true).
//
// networks.json holds what the real backend computed for every demo paper:
// PageRank, clusters and summaries are its numbers, not approximations. Only
// the cheap part, filtering and formatting, is repeated here, line by line
// after backend/src/citemap_api/analysis.py and sources.py.

import type { Cluster, GraphLink, GraphNode, GraphView, Job, SearchHit, SourceInfo, Summary } from '../types'
import raw from './networks.json'

type SharedFields = Pick<
  GraphNode,
  'title' | 'year' | 'authors' | 'cited_by_count' | 'abstract' | 'doi' | 'url' | 'venue'
>
/** id, citations inside the network, references inside the network, PageRank, cluster */
type NodeRow = [string, number, number, number, number]

interface StoredNetwork {
  nodes: NodeRow[]
  links: [number, number][]
  clusters: Cluster[]
  summary: Summary
}

interface DemoData {
  provenance: Record<string, unknown>
  order: string[]
  papers: Record<string, SharedFields>
  networks: Record<string, StoredNetwork>
}

const data = raw as unknown as DemoData

const SOURCES: SourceInfo[] = [
  { name: 'demo', label: 'Demo dataset (synthetic, offline)', example: 'D042' },
  { name: 'openalex', label: 'OpenAlex (live, needs the CiteMap server)', example: '' },
]

export const LIVE_ONLY =
  'OpenAlex networks are fetched live by the CiteMap server. This demo runs entirely in your browser, so only the demo papers are available here.'

/** How long a graph "builds": long enough to see the job status, short enough not to wait. */
const QUEUED_MS = 250
const BUILD_MS = 900

class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// ------------------------------------------------------------------ sources.py
const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)

function checkSource(source: string): void {
  if (source === 'openalex') throw new HttpError(503, LIVE_ONLY)
  if (source !== 'demo') throw new HttpError(404, `Unknown data source: '${source}'`)
}

function normalise(seedId: string): string {
  const canonical = seedId.trim().toUpperCase()
  if (!/^D\d{3,}$/.test(canonical)) {
    throw new HttpError(400, `Not a demo paper id: '${seedId}' (expected e.g. D042)`)
  }
  return canonical
}

function tokens(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? []
  return new Set(words.map((t) => (t.length > 3 && t.endsWith('s') ? t.slice(0, -1) : t)))
}

function overlap(a: Set<string>, b: Set<string>): number {
  let count = 0
  for (const token of a) if (b.has(token)) count += 1
  return count
}

function hit(id: string): SearchHit {
  const { title, year, authors, cited_by_count } = data.papers[id]
  return { id, title, year, authors, cited_by_count }
}

export function search(q: string, limit: number): SearchHit[] {
  const query = q.trim()
  if (has(data.papers, query.toUpperCase())) return [hit(query.toUpperCase())]
  const wanted = tokens(query)
  const scored: { id: string; score: number; cited: number }[] = []
  for (const id of data.order) {
    const paper = data.papers[id]
    const score =
      3 * overlap(wanted, tokens(paper.title)) +
      2 * overlap(wanted, tokens(paper.authors.join(' '))) +
      overlap(wanted, tokens(paper.abstract ?? ''))
    if (score || !wanted.size) scored.push({ id, score, cited: paper.cited_by_count })
  }
  scored.sort((a, b) => b.score - a.score || b.cited - a.cited || (a.id < b.id ? -1 : 1))
  return scored.slice(0, limit).map((s) => hit(s.id))
}

// ----------------------------------------------------------------- analysis.py
export interface ViewFilters {
  fromYear: number | null
  toYear: number | null
  minCitations: number
  clusters: Set<number> | null
  limit: number
}

function enriched(seedId: string): { nodes: GraphNode[]; links: GraphLink[] } & StoredNetworkInfo {
  const network = data.networks[seedId]
  const nodes = network.nodes.map(([id, local, references, pagerank, cluster], index) => {
    const { title, year, authors, cited_by_count, ...meta } = data.papers[id]
    return {
      id,
      title,
      year,
      authors,
      cited_by_count,
      local_citations: local,
      references_in_network: references,
      pagerank,
      rank: index + 1,
      cluster,
      is_seed: id === seedId,
      ...meta,
    }
  })
  const links = network.links.map(([s, t]) => ({ source: nodes[s].id, target: nodes[t].id }))
  return { nodes, links, clusters: network.clusters, summary: network.summary }
}

type StoredNetworkInfo = Pick<StoredNetwork, 'clusters' | 'summary'>

export function buildView(seedId: string, filters: ViewFilters, fetchedAt: string): GraphView {
  const { nodes, links, clusters, summary } = enriched(seedId)
  const { fromYear, toYear, minCitations, limit } = filters
  const candidates = nodes.filter((node) => {
    if (node.is_seed) return true
    if (fromYear !== null && (node.year === null || node.year < fromYear)) return false
    if (toYear !== null && (node.year === null || node.year > toYear)) return false
    if (node.cited_by_count < minCitations) return false
    return filters.clusters === null || filters.clusters.has(node.cluster)
  })
  // The seed always stays; after it the most influential papers come first.
  candidates.sort((a, b) => Number(b.is_seed) - Number(a.is_seed) || a.rank - b.rank)
  const kept = candidates.slice(0, limit)
  const keptIds = new Set(kept.map((n) => n.id))
  return {
    source: 'demo',
    seed_id: seedId,
    provenance: data.provenance,
    nodes: kept.sort((a, b) => a.rank - b.rank),
    links: links.filter((l) => keptIds.has(l.source) && keptIds.has(l.target)),
    clusters,
    summary,
    total_nodes: nodes.length,
    matching_nodes: candidates.length,
    shown_nodes: keptIds.size,
    fetched_at: fetchedAt,
  }
}

/** Same quoting as Python's csv.writer with its default dialect. */
function csvCell(value: string | number): string {
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function viewToCsv(view: GraphView): string {
  const header = ['rank', 'id', 'title', 'year', 'pagerank', 'local_citations', 'global_citations', 'cluster', 'doi']
  const rows = view.nodes.map((n) => [
    n.rank,
    n.id,
    n.title,
    n.year ?? '',
    n.pagerank.toFixed(6),
    n.local_citations,
    n.cited_by_count,
    n.cluster,
    n.doi ?? '',
  ])
  return [header, ...rows].map((row) => `${row.map(csvCell).join(',')}\n`).join('')
}

// --------------------------------------------------------------------- jobs.py
const jobs = new Map<string, { job: Job; started: number }>()
const built = new Map<string, string>()

/** Forget every built graph and job; used by tests. */
export function resetDemo(): void {
  jobs.clear()
  built.clear()
}

function currentJob(id: string): Job {
  const entry = jobs.get(id)
  if (!entry) throw new HttpError(404, `Unknown job: ${id}`)
  const { job, started } = entry
  if (job.status === 'queued' || job.status === 'running') {
    const elapsed = Date.now() - started
    if (elapsed >= BUILD_MS) {
      job.updated_at = new Date().toISOString()
      if (has(data.networks, job.seed_id)) {
        job.status = 'done'
        built.set(job.seed_id, job.updated_at)
      } else {
        job.status = 'failed'
        job.error = `Paper ${job.seed_id} is not in the demo dataset`
      }
    } else if (elapsed >= QUEUED_MS) {
      job.status = 'running'
    }
  }
  return { ...job }
}

function submit(source: string, seedId: string, refresh: boolean): Job {
  checkSource(source)
  const seed = normalise(seedId)
  const cached = !refresh && built.has(seed)
  const now = new Date().toISOString()
  const id = `demo${jobs.size + 1}`
  const job: Job = {
    id,
    source: 'demo',
    seed_id: seed,
    status: cached ? 'done' : 'queued',
    error: null,
    cached,
    created_at: now,
    updated_at: now,
  }
  jobs.set(id, { job, started: Date.now() })
  return { ...job }
}

// --------------------------------------------------------------------- main.py
function integer(params: URLSearchParams, name: string, min: number, max: number): number | null {
  const text = params.get(name)
  if (text === null) return null
  const value = Number(text)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(422, `${name} must be a whole number between ${min} and ${max}`)
  }
  return value
}

function parseClusters(text: string | null): Set<number> | null {
  if (text === null || !text.trim()) return null
  const parts = text.split(',').filter((part) => part.trim())
  if (parts.some((part) => !/^\s*[+-]?\d+\s*$/.test(part))) {
    throw new HttpError(400, `clusters must be comma-separated integers, got '${text}'`)
  }
  return new Set(parts.map(Number))
}

function loadView(source: string, seedId: string, params: URLSearchParams): GraphView {
  const filters: ViewFilters = {
    fromYear: integer(params, 'from_year', 0, 3000),
    toYear: integer(params, 'to_year', 0, 3000),
    minCitations: integer(params, 'min_citations', 0, Number.MAX_SAFE_INTEGER) ?? 0,
    limit: integer(params, 'limit', 1, 2000) ?? 150,
    clusters: parseClusters(params.get('clusters')),
  }
  checkSource(source)
  const seed = normalise(seedId)
  const fetchedAt = built.get(seed)
  if (!fetchedAt) {
    throw new HttpError(404, `No graph for ${seed} yet. Start one with POST /api/graphs.`)
  }
  return buildView(seed, filters, fetchedAt)
}

function route(method: string, path: string, params: URLSearchParams, body: string): unknown {
  const parts = path.split('/').slice(2).map(decodeURIComponent) // drop "" and "api"
  const [resource, first, second, file] = parts
  if (method === 'POST' && resource === 'graphs' && parts.length === 1) {
    const request = JSON.parse(body) as { source: string; seed_id: string; refresh?: boolean }
    return submit(request.source, request.seed_id, request.refresh ?? false)
  }
  if (method === 'GET') {
    if (resource === 'sources') return SOURCES
    if (resource === 'search') {
      const limit = integer(params, 'limit', 1, 25) ?? 10
      checkSource(params.get('source') ?? 'demo')
      return search(params.get('q') ?? '', limit)
    }
    if (resource === 'jobs' && first) return currentJob(first)
    if (resource === 'graphs' && second) {
      if (!file) return loadView(first, second, params)
      if (file === 'export.json') return loadView(first, second, params)
      if (file === 'export.csv') return viewToCsv(loadView(first, second, params))
    }
  }
  throw new HttpError(404, 'Not Found')
}

export type DemoResponse = Pick<Response, 'ok' | 'status' | 'json' | 'text'>

/** Drop-in replacement for `fetch` that understands the CiteMap API paths. */
export async function demoFetch(url: string, init?: RequestInit): Promise<DemoResponse> {
  const [path, query = ''] = url.split('?')
  let status = 200
  let body: unknown
  try {
    body = route(init?.method ?? 'GET', path, new URLSearchParams(query), String(init?.body ?? ''))
    if (init?.method === 'POST') status = 202
  } catch (error) {
    if (!(error instanceof HttpError)) throw error
    status = error.status
    body = { detail: error.message }
  }
  return {
    ok: status < 400,
    status,
    json: async () => structuredClone(body),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body, null, 2)),
  }
}
