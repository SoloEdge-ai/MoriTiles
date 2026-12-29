import { useEffect, useState } from 'react'
import type { Lang } from './model'

export function ClockCard({ lang }: { lang: Lang }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  const minute = now.getMinutes()
  const hour = (now.getHours() % 12) + minute / 60
  return (
    <div className="clockface drag">
      <svg className="dial" viewBox="0 0 88 88" aria-hidden="true">
        <circle cx="44" cy="44" r="42" fill="#eff2e4" stroke="#b9c8ad" strokeWidth="1" />
        <circle cx="44" cy="44" r="38" fill="#fffdf4" />
        {Array.from({ length: 12 }, (_, i) => (
          <path
            key={i}
            d={i % 3 === 0 ? 'M44 9v6' : 'M44 9v3'}
            stroke={i % 3 === 0 ? '#45634d' : '#aaba98'}
            strokeLinecap="round"
            transform={'rotate(' + i * 30 + ' 44 44)'}
          />
        ))}
        <g stroke="currentColor" strokeLinecap="round">
          <path d="M44 46V24" strokeWidth="4" transform={'rotate(' + hour * 30 + ' 44 44)'} />
          <path d="M44 46V17" strokeWidth="2.5" transform={'rotate(' + minute * 6 + ' 44 44)'} />
          <path
            d="M44 50V14"
            stroke="#bb713d"
            strokeWidth="1.3"
            transform={'rotate(' + now.getSeconds() * 6 + ' 44 44)'}
          />
        </g>
        <circle cx="44" cy="44" r="3" fill="#bb713d" />
      </svg>
      <div>
        <strong>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</strong>
        <span>{now.toLocaleDateString(lang, { month: 'short', day: 'numeric', weekday: 'short' })}</span>
      </div>
    </div>
  )
}
