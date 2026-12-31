import { CloseButton, translator } from './ui/primitives'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSun,
  Droplets,
  LocateFixed,
  MapPin,
  Moon,
  RefreshCw,
  Search,
  Snowflake,
  Sun,
} from 'lucide-react'
import type { City, WeatherRequest, WeatherState } from './weather'
import type { Lang } from './model'

function condition(code: number, day: boolean) {
  if (code === 0) return [day ? Sun : Moon, 'Clear', day ? '晴' : '晴夜'] as const
  if (code === 1 || code === 2) return [day ? CloudSun : CloudMoon, 'Partly cloudy', '多云'] as const
  if (code === 3) return [Cloud, 'Overcast', '阴'] as const
  if ([45, 48].includes(code)) return [CloudFog, 'Fog', '雾'] as const
  if (code >= 51 && code <= 57) return [CloudDrizzle, 'Drizzle', '毛毛雨'] as const
  if ([71, 73, 75, 77, 85, 86].includes(code)) return [Snowflake, 'Snow', '雪'] as const
  if (code >= 95) return [CloudLightning, 'Thunderstorms', '雷雨'] as const
  if (code >= 61 && code <= 82) return [CloudRain, 'Rain', '雨'] as const
  return [Cloud, 'Weather', '天气'] as const
}

const interval = 20 * 60 * 1000
export function WeatherCard({ lang, cardId }: { lang: Lang; cardId: string }) {
  const [state, set] = useState<WeatherState>({ recent: [] })
  const [picker, show] = useState(false)
  const [busy, wait] = useState(false)
  const [query, type] = useState('')
  const serial = useRef(0)
  const pickerPanel = useRef<HTMLDivElement>(null)
  const t = translator(lang)
  const { city, forecast: f, error, results, recent } = state
  const [Icon, en, cn] = condition(f?.code ?? 2, f?.day ?? true)
  const run = async (request: WeatherRequest) => {
    const token = ++serial.current
    wait(true)
    try {
      const result = await window.mori.weather(cardId, request)
      if (token === serial.current) set(result)
      return result
    } catch {
      if (token === serial.current) set((prev) => ({ ...prev, error: 'offline' }))
    } finally {
      if (token === serial.current) wait(false)
    }
  }
  const close = () => {
    show(false)
    type('')
    void run({ action: 'cancel' })
  }
  useEffect(() => {
    const first = ++serial.current
    void window.mori
      .weather(cardId, { action: 'read' })
      .then((data) => {
        if (first !== serial.current) return
        set(data)
        if (data.city && (!data.forecast || Date.now() - data.forecast.time >= interval))
          void run({ action: 'refresh' })
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (picker) {
      const escape = (e: KeyboardEvent) => {
        if (e.key === 'Escape') close()
      }
      const page = pickerPanel.current?.ownerDocument.defaultView
      page?.addEventListener('keydown', escape)
      return () => page?.removeEventListener('keydown', escape)
    }
    if (!city) return
    const timer = setInterval(() => void run({ action: 'refresh' }), interval)
    return () => clearInterval(timer)
  }, [picker, city?.name])
  const choose = (place: City) => {
    type('')
    show(false)
    set((prev) => ({ city: place, recent: prev.recent }))
    void run({ action: 'select', city: place })
  }
  const message =
    error === 'limit'
      ? t('Rate limited. Try later.', '请求过多，请稍后重试。')
      : error === 'save'
        ? t('Could not save city.', '城市保存失败。')
        : t('Unable to update', '暂时无法更新')
  if (picker)
    return (
      <div ref={pickerPanel} className="city-picker">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (query.trim().length >= 2) void run({ action: 'search', query: query.trim() })
          }}
        >
          <input
            aria-label={t('City', '城市')}
            autoFocus
            maxLength={100}
            placeholder={t('Search cities', '搜索城市')}
            value={query}
            onChange={(e) => {
              type(e.target.value)
              if (busy || results) void run({ action: 'cancel' })
            }}
          />
          <button type="submit" aria-label={t('Search', '搜索')} disabled={query.trim().length < 2}>
            <Search />
          </button>
          <CloseButton t={t} onClose={close} />
        </form>
        <div className="places">
          <button className="locate" onClick={() => void run({ action: 'estimate' })}>
            <LocateFixed />
            {t('Locate once by IP', 'IP 自动定位')}
          </button>
          {busy && <small role="status">{t('Looking up city…', '正在查询城市…')}</small>}
          {!busy && error && <small role="alert">{message}</small>}
          {results?.length === 0 && (
            <small>{t('No match. Try another spelling.', '没有匹配的城市，试试其他名称。')}</small>
          )}
          {(results ?? recent).length > 0 && (
            <small>{results ? t('Select a city', '选择城市') : t('Recent cities', '最近使用')}</small>
          )}
          {(results ?? recent).map((p, i) => (
            <button className="place" key={i} onClick={() => choose(p)}>
              <b>{p.name}</b>
              <small>{p.region}</small>
            </button>
          ))}
          {city && (
            <button
              className="reset-city"
              onClick={() => {
                show(false)
                type('')
                void run({ action: 'clear' })
              }}
            >
              {t('Clear city', '清除城市')}
            </button>
          )}
          <p>Open-Meteo · GeoNames</p>
        </div>
      </div>
    )
  return (
    <div className={'weather-face drag' + (f && !f.day ? ' night' : '')}>
      <div className="weather-top">
        {city ? (
          <button
            className="location"
            onClick={() => {
              show(true)
              void run({ action: 'cancel' })
            }}
          >
            <MapPin />
            <b>{city.name}</b>
            <ChevronDown />
          </button>
        ) : (
          <b>{t('Weather', '天气')}</b>
        )}
        {city && (
          <button
            disabled={busy}
            aria-label={t('Refresh weather', '刷新天气')}
            onClick={() => void run({ action: 'refresh' })}
          >
            <RefreshCw />
          </button>
        )}
      </div>
      {!city ? (
        <div className="weather-empty">
          <CloudSun size={48} />
          <button
            className="primary"
            onClick={() => {
              show(true)
              void run({ action: 'read' })
            }}
          >
            <MapPin />
            {t('Choose city', '选择城市')}
          </button>
        </div>
      ) : f ? (
        <div className="conditions">
          <div className="reading">
            <Icon size={46} />
            <strong>{f.temperature}°</strong>
            <div>
              <b>{t(en, cn)}</b>
              <small>
                ↑ {f.high}°　↓ {f.low}°
              </small>
            </div>
          </div>
          <div className="details">
            <span>
              {t('Feels like ', '体感 ')}
              {f.feels}°C
            </span>
            <Droplets size={14} />
            {f.humidity}%
          </div>
        </div>
      ) : (
        <div className="weather-empty">
          <Cloud size={40} />
          <b>{busy ? t('Updating…', '正在更新…') : message}</b>
          {!busy && <button onClick={() => void run({ action: 'refresh' })}>{t('Retry', '重试')}</button>}
        </div>
      )}
      {city && (
        <div className="weather-footer">
          <small>
            {f &&
              (busy
                ? t('Updating…', '正在更新…')
                : (error ? t('Cached · ', '缓存 · ') : t('Updated ', '更新于 ')) +
                  new Date(f.time).toLocaleString(lang, {
                    ...(error ? { month: 'numeric', day: 'numeric' } : {}),
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }))}
          </small>
          <button onClick={() => void window.mori.weather(cardId, { action: 'credit' })}>Open-Meteo ↗</button>
        </div>
      )}
    </div>
  )
}
