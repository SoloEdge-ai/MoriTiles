import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WeatherService } from '../src/weather-service'
import { WeatherApi, RateLimit, type WeatherSource, type City } from '../src/weather'

const a = { name: 'North Bay', region: 'Region', latitude: 30, longitude: 111 }
const b = { ...a, name: 'South Bay', latitude: 29 }
const forecast = { time: 10, temperature: 23, feels: 24, humidity: 55, code: 1, day: true, high: 24, low: 17 }
const source: WeatherSource = {
  search: async () => [a, b],
  estimate: async () => a,
  forecast: async () => forecast,
}
const yes = async () => true
function fixture(t: TestContext, api: WeatherSource = source) {
  const dir = mkdtempSync(join(tmpdir(), 'MoriTiles-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, service: new WeatherService(dir, api) }
}
test('closing the desktop cancels weather requests across all windows', async (t) => {
  const signals: AbortSignal[] = []
  const { service } = fixture(t, {
    ...source,
    search: (_query, _language, signal) =>
      new Promise((resolve) => {
        signals.push(signal)
        signal.addEventListener('abort', () => resolve([a]), { once: true })
      }),
  })
  const results = ['one', 'two'].map((id) => service.run(id, { action: 'search', query: 'test' }, 'en', yes))
  service.close()
  assert.equal(signals.length, 2)
  assert.ok(signals.every((s) => s.aborted))
  for (const result of await Promise.all(results)) assert.equal(result.results, undefined)
})
test('weather is opt-in, isolated per card and still readable after an offline restart', async (t) => {
  let calls = 0
  const { service, dir } = fixture(t, {
    ...source,
    forecast: async () => {
      calls++
      return forecast
    },
  })
  await service.run('blank', { action: 'refresh' }, 'en', yes)
  assert.equal(calls, 0)
  for (const [id, city] of [
    ['one', a],
    ['two', b],
  ] as const)
    await service.run(id, { action: 'select', city }, 'en', yes)
  assert.equal(calls, 2)
  const restart = new WeatherService(dir, {
    ...source,
    forecast: async () => {
      throw Error('offline')
    },
  })
  const result = await restart.run('one', { action: 'refresh' }, 'en', yes)
  assert.equal(result.error, 'offline')
  assert.deepEqual(result.city, a)
  assert.deepEqual(result.forecast, forecast)
  assert.deepEqual(result.recent, [b, a])
  assert.deepEqual((await restart.run('two', { action: 'read' }, 'en', yes)).city, b)
  restart.retain(new Set(['one']))
  assert.equal((await restart.run('two', { action: 'read' }, 'en', yes)).city, undefined)
})

test('denial, cancellation and manual selection supersede one-shot IP estimates', async (t) => {
  let lookups = 0
  const requests: AbortSignal[] = []
  const resolve: Array<(value: City) => void> = []
  const { service } = fixture(t, {
    ...source,
    estimate: (_lang, signal) => {
      lookups++
      requests.push(signal)
      return new Promise((done) => resolve.push(done))
    },
  })
  await service.run('a', { action: 'estimate' }, 'en', async () => false)
  assert.equal(lookups, 0)
  for (const action of ['cancel', 'select'] as const) {
    const pending = service.run('a', { action: 'estimate' }, 'en', yes)
    await Promise.resolve()
    await service.run('a', { action, city: b }, 'en', yes)
    assert.ok(requests.at(-1)?.aborted)
    resolve.at(-1)!(a)
    assert.equal((await pending).results, undefined)
  }
  assert.equal(lookups, 2)
  assert.deepEqual((await service.run('a', { action: 'read' }, 'en', yes)).city, b)
})

test('only rounded city data reaches the cache and forecast provider', async (t) => {
  const api = new WeatherApi(async (url) => {
    const parsed = new URL(String(url))
    if (parsed.hostname === 'ipwho.is') {
      assert.ok(!parsed.searchParams.get('fields')!.split(',').includes('ip'))
      return Response.json({
        success: true,
        ip: '192.0.2.1',
        city: 'North Bay',
        region: 'Region',
        latitude: 30.123456,
        longitude: 111.987654,
      })
    }
    assert.equal(parsed.hostname, 'api.open-meteo.com')
    assert.equal(parsed.searchParams.get('latitude'), '30.12')
    assert.equal(parsed.searchParams.get('longitude'), '111.99')
    return Response.json({
      current: {
        temperature_2m: 21.6,
        apparent_temperature: 20.5,
        relative_humidity_2m: 60,
        weather_code: 2,
        is_day: 1,
      },
      daily: { temperature_2m_max: [24], temperature_2m_min: [17] },
    })
  })
  const { service, dir } = fixture(t, api)
  const found = await service.run('a', { action: 'estimate' }, 'zh-CN', yes)
  assert.equal(found.city, undefined)
  const selected = await service.run('a', { action: 'select', city: found.results![0] }, 'zh-CN', yes)
  assert.equal(selected.forecast?.temperature, 22)
  assert.doesNotMatch(readFileSync(join(dir, 'weather.json'), 'utf8'), /192\.0\.2\.1|30\.123456|111\.987654/)
})

test('weather handles throttling, invalid data and empty searches', async () => {
  let calls = 0
  const api = new WeatherApi(async () => {
    calls++
    return new Response(null, { status: 429, headers: { 'Retry-After': '60' } })
  })
  const signal = new AbortController().signal
  for (let i = 0; i < 2; i++) await assert.rejects(api.forecast(a, signal), RateLimit)
  assert.equal(calls, 1)
  const empty = new WeatherApi(async () => Response.json({}))
  await assert.rejects(empty.forecast(a, signal))
  assert.deepEqual(await empty.search('No match', 'en', signal), [])
})
