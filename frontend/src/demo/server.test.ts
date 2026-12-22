import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import samples from './api-samples.json'
import { demoFetch, LIVE_ONLY, resetDemo } from './server'

interface Sample {
  path: string
  status: number
  body: unknown
}

async function build(seed: string) {
  const post = await demoFetch('/api/graphs', {
    method: 'POST',
    body: JSON.stringify({ source: 'demo', seed_id: seed, refresh: false }),
  })
  return (await post.json()) as { id: string; status: string; cached: boolean }
}

async function status(id: string) {
  return (await demoFetch(`/api/jobs/${id}`)).json()
}

beforeEach(() => {
  vi.useFakeTimers()
  resetDemo()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('answers recorded from the real API', () => {
  beforeEach(async () => {
    const jobs = await Promise.all(['D001', 'D042', 'D077', 'D100'].map(build))
    vi.advanceTimersByTime(2000)
    for (const job of jobs) expect((await status(job.id)).status).toBe('done')
  })

  it.each(samples as Sample[])('$path', async (sample) => {
    const response = await demoFetch(sample.path)
    expect(response.status).toBe(sample.status)
    if (typeof sample.body === 'string') {
      expect(await response.text()).toBe(sample.body)
      return
    }
    const body = await response.json()
    if (body && typeof body === 'object') delete body.fetched_at
    expect(body).toEqual(sample.body)
  })
})

describe('jobs', () => {
  it('goes through queued and running, then reuses the finished graph', async () => {
    const job = await build('d042')
    expect(job).toMatchObject({ status: 'queued', cached: false, seed_id: 'D042' })
    vi.advanceTimersByTime(300)
    expect((await status(job.id)).status).toBe('running')
    expect((await demoFetch('/api/graphs/demo/D042')).status).toBe(404)
    vi.advanceTimersByTime(700)
    expect((await status(job.id)).status).toBe('done')
    expect(await build('D042')).toMatchObject({ status: 'done', cached: true })
  })

  it('fails for papers outside the dataset', async () => {
    const job = await build('D999')
    vi.advanceTimersByTime(1000)
    expect(await status(job.id)).toMatchObject({
      status: 'failed',
      error: 'Paper D999 is not in the demo dataset',
    })
  })

  it('says plainly that OpenAlex needs the server', async () => {
    const response = await demoFetch('/api/search?source=openalex&q=graph')
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ detail: LIVE_ONLY })
  })

  it('rejects filters outside the allowed range', async () => {
    expect((await demoFetch('/api/graphs/demo/D042?limit=0')).status).toBe(422)
    expect((await demoFetch('/api/graphs/demo/D042?from_year=99999')).status).toBe(422)
  })
})
