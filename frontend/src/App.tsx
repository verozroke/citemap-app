import { useEffect, useMemo, useRef, useState } from 'react'
import { DEMO, exportUrl, getSources } from './api'
import ExportPanel from './components/ExportPanel'
import FiltersPanel from './components/FiltersPanel'
import GraphCanvas, { type GraphCanvasHandle, type LayoutMode } from './components/GraphCanvas'
import PaperDetails from './components/PaperDetails'
import RankingTable from './components/RankingTable'
import SearchPanel from './components/SearchPanel'
import SourceToggle from './components/SourceToggle'
import type { SourceInfo, SourceName } from './types'
import { readUrl, writeUrl } from './url'
import { useGraph } from './useGraph'

const FALLBACK_SOURCES: SourceInfo[] = [
  { name: 'demo', label: 'Demo dataset (synthetic, offline)', example: 'D042' },
  { name: 'openalex', label: 'OpenAlex (live, needs internet)', example: 'W2741809807' },
]

/** On narrow screens one pane is shown at a time and picked in the bottom bar. */
const PANES = [
  { id: 'graph', label: 'Graph', icon: 'M4 13a2 2 0 1 0 0 .1M14 5a2 2 0 1 0 0 .1M14 15a2 2 0 1 0 0 .1M7.6 11.6l4.8-4.8M8 13.5l4 1' },
  { id: 'search', label: 'Search', icon: 'M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM13 13l4 4' },
  { id: 'filters', label: 'Filters', icon: 'M3 5h14M5.5 10h9M8 15h4' },
  { id: 'papers', label: 'Papers', icon: 'M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01' },
] as const

type Pane = (typeof PANES)[number]['id']

const STATUS_TEXT = {
  queued: 'Waiting for a worker',
  running: 'Fetching papers and building the graph',
  done: 'Loading the graph',
  failed: 'Failed',
} as const

export default function App() {
  const initial = useMemo(() => readUrl(), [])
  const [sources, setSources] = useState<SourceInfo[]>(FALLBACK_SOURCES)
  const [source, setSource] = useState<SourceName>(initial.source)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [layout, setLayout] = useState<LayoutMode>('force')
  const [pane, setPane] = useState<Pane>('graph')
  const canvas = useRef<GraphCanvasHandle>(null)
  const { active, filters, setFilters, view, job, phase, error, open } = useGraph()

  useEffect(() => {
    getSources()
      .then(setSources)
      .catch(() => setSources(FALLBACK_SOURCES))
  }, [])

  useEffect(() => {
    if (initial.seed) void open(initial.source, initial.seed)
    else if (DEMO) void open('demo', FALLBACK_SOURCES[0].example) // a graph right away
  }, [initial, open])

  useEffect(() => {
    if (active) writeUrl(active.source, active.seedId)
  }, [active])

  const explore = (id: string, from: SourceName = source) => {
    setSelectedId(null)
    setPane('graph')
    void open(from, id)
  }

  const selected = view?.nodes.find((n) => n.id === selectedId) ?? null
  const example = sources.find((s) => s.name === source)?.example ?? ''
  const busy = phase === 'building' || phase === 'loading'

  function selectFromList(id: string) {
    setSelectedId(id)
    setPane('graph')
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <div>
            <h1>CiteMap</h1>
            <p>Interactive citation network explorer</p>
          </div>
        </div>
        <SourceToggle
          sources={sources}
          value={source}
          onChange={(next) => {
            setSource(next)
            setPane('search')
          }}
        />
      </header>

      <main className="layout" data-pane={pane}>
        <aside className="sidebar">
          <div className="pane pane--search">
            {DEMO && source === 'openalex' ? (
              <LiveOnly onBack={() => setSource('demo')} />
            ) : (
              <SearchPanel key={source} source={source} example={example} onPick={(id) => explore(id)} />
            )}
          </div>
          {view ? (
            <div className="pane pane--filters">
              <FiltersPanel
                filters={filters}
                clusters={view.clusters}
                summary={view.summary}
                onChange={setFilters}
              />
              <ExportPanel
                csvUrl={exportUrl(view.source, view.seed_id, 'csv', filters)}
                jsonUrl={exportUrl(view.source, view.seed_id, 'json', filters)}
                fileName={`citemap-${view.seed_id}`}
                getPng={() => canvas.current?.exportPng() ?? null}
              />
            </div>
          ) : (
            <p className="pane pane--filters pane--hint muted">Open a graph first, then filter it here.</p>
          )}
        </aside>

        <section className="stage" aria-label="Citation graph">
          {view && (
            <div className="stage__toolbar">
              <div className="summary" data-testid="summary">
                <strong>{view.shown_nodes}</strong> of {view.total_nodes} papers shown,{' '}
                <strong>{view.links.length}</strong> citations
                {view.source === 'demo' && <span className="badge">synthetic demo data</span>}
              </div>
              <div className="toolbar-actions">
                <div className="segmented segmented--small" role="radiogroup" aria-label="Layout">
                  {(['force', 'timeline'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={layout === mode}
                      className={layout === mode ? 'segmented__item is-active' : 'segmented__item'}
                      onClick={() => setLayout(mode)}
                    >
                      {mode === 'force' ? 'Network' : 'Timeline'}
                    </button>
                  ))}
                </div>
                <button type="button" className="button button--small" onClick={() => canvas.current?.fit()}>
                  Fit
                </button>
                {view.source === 'openalex' && (
                  <button
                    type="button"
                    className="button button--small"
                    disabled={busy}
                    onClick={() => void open(view.source, view.seed_id, true)}
                  >
                    Refresh data
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="stage__canvas">
            <GraphCanvas
              ref={canvas}
              nodes={view?.nodes ?? []}
              links={view?.links ?? []}
              selectedId={selectedId}
              onSelect={setSelectedId}
              layout={layout}
            />
            {layout === 'timeline' && view && (
              <div className="axis-hint">Older papers on the left, newer on the right. One row per topic.</div>
            )}
            {!view && phase === 'idle' && (
              <div className="overlay">
                <div className="empty">
                  <h2>Start from one paper</h2>
                  <p>
                    Search for a paper or open the example. CiteMap collects the papers it cites and the
                    papers citing it, ranks them with PageRank and groups them into topics.
                  </p>
                  {example && (
                    <button type="button" className="button button--primary" onClick={() => explore(example)}>
                      Open example {example}
                    </button>
                  )}
                </div>
              </div>
            )}
            {busy && (
              <div className="overlay overlay--soft" role="status">
                <div className="spinner" aria-hidden="true" />
                <p>{phase === 'building' ? STATUS_TEXT[job?.status ?? 'queued'] : 'Loading the graph'}</p>
              </div>
            )}
            {phase === 'error' && error && (
              <div className="overlay overlay--soft">
                <div className="alert alert--error" role="alert">
                  <strong>Could not build the graph.</strong> {error}
                </div>
                <button type="button" className="button" onClick={() => explore(FALLBACK_SOURCES[0].example, 'demo')}>
                  Open demo paper {FALLBACK_SOURCES[0].example}
                </button>
              </div>
            )}
          </div>
        </section>

        <aside className={selected ? 'inspector has-selection' : 'inspector'}>
          {selected && view ? (
            <PaperDetails
              paper={selected}
              cluster={view.clusters.find((c) => c.id === selected.cluster)}
              isCurrentSeed={selected.id === view.seed_id}
              onExplore={(id) => explore(id, view.source)}
              onClose={() => setSelectedId(null)}
            />
          ) : (
            <>
              {view && <RankingTable nodes={view.nodes} onSelect={selectFromList} />}
              <HowToRead />
            </>
          )}
        </aside>
      </main>

      <nav className="tabs" aria-label="Sections">
        {PANES.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            className={pane === id ? 'tabs__item is-active' : 'tabs__item'}
            aria-current={pane === id ? 'page' : undefined}
            onClick={() => {
              if (id === 'papers') setSelectedId(null)
              setPane(id)
            }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={icon} />
            </svg>
            {label}
          </button>
        ))}
      </nav>
    </div>
  )
}

function HowToRead() {
  return (
    <section className="panel">
      <h2 className="panel__title">How to read the graph</h2>
      <ul className="legend-list">
        <li>Each circle is a paper; an arrow points from a citing paper to the cited one.</li>
        <li>Bigger circles have higher PageRank, i.e. more influence in this network.</li>
        <li>Colours are topic clusters found from titles and abstracts.</li>
        <li>The seed paper has a dark outline.</li>
      </ul>
    </section>
  )
}

/** Shown in the static demo, where nothing can ask OpenAlex for data. */
function LiveOnly({ onBack }: { onBack: () => void }) {
  return (
    <section className="panel" aria-labelledby="live-title">
      <h2 id="live-title" className="panel__title">
        OpenAlex needs the server
      </h2>
      <p>
        In the full version you search real papers by title, DOI or OpenAlex id, and the CiteMap
        server fetches their citations live. This demo runs entirely in your browser, so it only
        has the 100 synthetic papers.
      </p>
      <button type="button" className="button button--primary" onClick={onBack}>
        Search demo papers
      </button>
    </section>
  )
}
