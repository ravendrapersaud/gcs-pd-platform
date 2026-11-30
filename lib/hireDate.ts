// Month-and-year hire dates. Stored in profiles.hire_date as the first of
// the month ('2019-08-01'); shown as "August 2019"; edited with
// <input type="month"> ('2019-08'); carried in the roster CSV as hire_month.
// Pure module.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/** '2019-08-01' → '2019-08' (for <input type="month"> and the CSV). */
export function toHireMonth(date: string | null | undefined): string {
  return date ? date.slice(0, 7) : ''
}

/**
 * Parse a hire month typed or imported in any common form — '2019-08',
 * '2019-08-15', '8/2019', '08/2019', 'August 2019', 'Aug 2019' — into the
 * stored '2019-08-01'. Returns null for blank input and 'invalid' when it
 * can't be read.
 */
export function parseHireMonth(raw: string | null | undefined): string | null | 'invalid' {
  const s = (raw ?? '').trim()
  if (!s) return null
  let y: number | undefined
  let m: number | undefined
  let match = s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/)
  if (match) { y = +match[1]; m = +match[2] }
  if (!match && (match = s.match(/^(\d{1,2})\/(\d{4})$/))) { m = +match[1]; y = +match[2] }
  if (!match && (match = s.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})$/))) { m = +match[1]; y = +match[2] }
  if (!match && (match = s.match(/^([a-z]+)\.?\s+(\d{4})$/i))) {
    const word = match[1].toLowerCase()
    const idx = MONTHS.findIndex((name) => name === word || (word.length >= 3 && name.startsWith(word)))
    if (idx >= 0) { m = idx + 1; y = +match[2] }
  }
  if (!y || !m || m < 1 || m > 12 || y < 1900 || y > 2100) return 'invalid'
  return `${y}-${String(m).padStart(2, '0')}-01`
}

/** '2019-08-01' → 'August 2019'. */
export function formatHireMonth(date: string | null | undefined): string {
  if (!date) return ''
  const [y, m] = date.split('-').map(Number)
  if (!y || !m) return ''
  return `${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`
}

/** Whole years since the hire month, e.g. 6 for August 2019 in November 2025. */
export function yearsOfService(date: string | null | undefined, today: Date = new Date()): number | null {
  if (!date) return null
  const [y, m] = date.split('-').map(Number)
  if (!y || !m) return null
  const months = (today.getFullYear() - y) * 12 + (today.getMonth() + 1 - m)
  return months < 0 ? 0 : Math.floor(months / 12)
}

/** "August 2019 · 6 years" (or "August 2019 · less than a year"). */
export function hireSummary(date: string | null | undefined, today: Date = new Date()): string {
  const label = formatHireMonth(date)
  if (!label) return ''
  const yrs = yearsOfService(date, today)
  return `${label} · ${yrs === 0 ? 'less than a year' : `${yrs} year${yrs === 1 ? '' : 's'}`}`
}
