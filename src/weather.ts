import { z } from 'zod'
import type { Lang } from './model'

const label = z.string().trim().min(1).max(160)
export const citySchema = z.object({
  name: label,
  region: z.string().max(330),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
})
export type City = z.infer<typeof citySchema>
export const forecastSchema = z.object({
  time: z.number(),
  temperature: z.number(),
  feels: z.number(),
  humidity: z.number(),
  code: z.number(),
  day: z.boolean(),
  high: z.number(),
  low: z.number(),
})
export type Forecast = z.infer<typeof forecastSchema>
export type WeatherState = {
  city?: City
  forecast?: Forecast
  recent: City[]
  results?: City[]
  error?: 'offline' | 'limit' | 'save'
}
export const weatherRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('search'), query: z.string().trim().min(2).max(100) }),
  z.object({ action: z.literal('select'), city: citySchema }),
  z.object({ action: z.enum(['read', 'refresh', 'cancel', 'clear', 'estimate', 'credit']) }),
])
export type WeatherRequest = z.infer<typeof weatherRequest>
export interface WeatherSource {
  search(query: string, lang: Lang, signal: AbortSignal): Promise<City[]>
  estimate(lang: Lang, signal: AbortSignal): Promise<City>
  forecast(city: City, signal: AbortSignal): Promise<Forecast>
}

export class RateLimit extends Error {}
const place = z.object({
  name: label,
  admin1: label.nullish(),
  country: label.nullish(),
  latitude: z.number(),
  longitude: z.number(),
})
function city(placeData: z.infer<typeof place>) {
  const { name, admin1, country, latitude, longitude } = placeData
  return citySchema.parse({
    name,
    region: [admin1, country].filter((p) => p && p !== name).join(' · '),
    latitude: Number(latitude.toFixed(2)),
    longitude: Number(longitude.toFixed(2)),
  })
}
const response = z.object({
  current: z.object({
    temperature_2m: z.number(),
    apparent_temperature: z.number(),
    weather_code: z.number(),
    relative_humidity_2m: z.number().min(0).max(100),
    is_day: z.union([z.literal(0), z.literal(1)]),
  }),
  daily: z.object({
    temperature_2m_max: z.array(z.number()).min(1),
    temperature_2m_min: z.array(z.number()).min(1),
  }),
})

export class WeatherApi implements WeatherSource {
  private blocked = new Map<string, number>()
  constructor(private readonly request: typeof fetch = fetch) {}

  private async get(endpoint: string, params: Record<string, string>, signal: AbortSignal) {
    const url = new URL(endpoint)
    if ((this.blocked.get(url.host) ?? 0) > Date.now()) throw new RateLimit()
    url.search = new URLSearchParams(params).toString()
    const res = await this.request(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
      redirect: 'error',
    })
    if (res.status === 429) {
      const delay = Number(res.headers.get('retry-after'))
      this.blocked.set(url.host, Date.now() + (Number.isFinite(delay) && delay > 0 ? delay : 300) * 1000)
      throw new RateLimit()
    }
    if (!res.ok) throw Error('Provider unavailable')
    return res.json()
  }
  async search(query: string, lang: Lang, signal: AbortSignal) {
    const data = await this.get(
      'https://geocoding-api.open-meteo.com/v1/search',
      {
        name: query,
        language: lang === 'zh-CN' ? 'zh' : 'en',
        count: '8',
      },
      signal,
    )
    return z
      .object({ results: z.array(place).default([]) })
      .parse(data)
      .results.map(city)
  }
  async estimate(lang: Lang, signal: AbortSignal) {
    const data = await this.get(
      'https://ipwho.is/',
      {
        fields: 'success,city,region,country,latitude,longitude',
        lang,
      },
      signal,
    )
    const item = z
      .object({
        success: z.literal(true),
        city: label,
        region: label.nullish(),
        country: label.nullish(),
        latitude: z.number(),
        longitude: z.number(),
      })
      .parse(data)
    return city({ ...item, name: item.city, admin1: item.region })
  }
  async forecast(location: City, signal: AbortSignal) {
    const data = await this.get(
      'https://api.open-meteo.com/v1/forecast',
      {
        latitude: String(location.latitude),
        longitude: String(location.longitude),
        timezone: 'auto',
        current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day',
        daily: 'temperature_2m_max,temperature_2m_min',
        forecast_days: '1',
      },
      signal,
    )
    const { current, daily } = response.parse(data)
    return {
      time: Date.now(),
      temperature: Math.round(current.temperature_2m),
      feels: Math.round(current.apparent_temperature),
      code: current.weather_code,
      humidity: current.relative_humidity_2m,
      day: !!current.is_day,
      high: Math.round(daily.temperature_2m_max[0]),
      low: Math.round(daily.temperature_2m_min[0]),
    }
  }
}
