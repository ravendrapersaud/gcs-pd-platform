// Years-of-service rosette for the Portfolio header: a scalloped medallion
// with two ribbon tails and the number of years in the center. Shown only
// past SERVICE_BADGE_MIN_YEARS (see lib/hireDate.ts).

const BURGUNDY = '#8B3139' // Grace burgundy (2026 web style guide)

// Scalloped edge: 32 points alternating between two radii around (50, 46).
const CX = 50
const CY = 46
const scallop = Array.from({ length: 32 }, (_, i) => {
  const a = (Math.PI * 2 * i) / 32 - Math.PI / 2
  const r = i % 2 === 0 ? 44 : 39
  return `${(CX + r * Math.cos(a)).toFixed(2)},${(CY + r * Math.sin(a)).toFixed(2)}`
}).join(' ')

export default function ServiceBadge({ years, size = 72 }: { years: number; size?: number }) {
  const label = `${years} years at Grace`
  return (
    <svg
      viewBox="0 0 100 132"
      width={size}
      height={(size * 132) / 100}
      role="img"
      aria-label={label}
      className="shrink-0 drop-shadow"
    >
      <title>{label}</title>
      {/* Ribbon tails, behind the medallion */}
      <polygon points="34,72 12,124 27,117 32,132 54,82" fill={BURGUNDY} />
      <polygon points="66,72 88,124 73,117 68,132 46,82" fill={BURGUNDY} />
      {/* Scalloped medallion with a white outline so it reads on the navy band */}
      <polygon points={scallop} fill={BURGUNDY} stroke="#fff" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={CX} cy={CY} r={31} fill="#fff" />
      <text
        x={CX} y={CY + 4} textAnchor="middle"
        fontSize={years >= 100 ? 22 : 30} fontWeight={800} fill={BURGUNDY}
        fontFamily="inherit"
      >
        {years}
      </text>
      <text x={CX} y={CY + 17} textAnchor="middle" fontSize={8.5} fontWeight={700} letterSpacing={1.2} fill={BURGUNDY} fontFamily="inherit">
        YEARS
      </text>
    </svg>
  )
}
