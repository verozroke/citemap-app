import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../components/GraphCanvas', () => ({
  default: (props: { nodes: { id: string }[] }) => <p data-testid="graph">{props.nodes.length} nodes</p>,
}))

beforeEach(() => {
  vi.stubEnv('VITE_DEMO', 'true')
  vi.resetModules()
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('works without a server: opens a graph, searches, filters and exports', async () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const { default: App } = await import('../App')
  render(<App />)
  expect(await screen.findByTestId('summary', {}, { timeout: 5000 })).toHaveTextContent('57 of 57 papers shown')

  await userEvent.type(screen.getByLabelText('Minimum citations'), '500')
  await waitFor(() => expect(screen.getByTestId('summary')).not.toHaveTextContent('57 of 57'))

  await userEvent.click(screen.getByRole('button', { name: 'Ranking CSV' }))
  const contents = await screen.findByLabelText('File contents')
  expect((contents as HTMLTextAreaElement).value).toMatch(/^rank,id,title,year,pagerank/)
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))

  await userEvent.click(screen.getByRole('radio', { name: 'OpenAlex' }))
  expect(screen.getByText('OpenAlex needs the server')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Search demo papers' }))
  await userEvent.type(screen.getByLabelText('Search papers'), 'layout{Enter}')
  expect(await screen.findByRole('list', { name: 'Search results' })).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
}, 15_000)
