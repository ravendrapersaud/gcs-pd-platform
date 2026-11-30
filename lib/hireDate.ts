// Year and month hired (profiles.hire_year, profiles.hire_month — the month
// is optional). Labels and years of service. Pure module.

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** Years offered in the "Year hired" picker: this year back to 1960. */
export function hireYearOptions(today: Date = new Date()): number[] {
  const out: number[] = []
  for (let y = today.getFullYear(); y >= 1960; y--) out.push(y)
  return out
}

/** "August 2019", or "2019" when the month isn't known. */
export function formatHire(year: number | null | undefined, month: number | null | undefined): string {
  if (!year) return ''
  return month && month >= 1 && month <= 12 ? `${MONTH_NAMES[month - 1]} ${year}` : String(year)
}

/** Whole years of service; counts from January when the month isn't known. */
export function yearsOfService(
  year: number | null | undefined,
  month: number | null | undefined,
  today: Date = new Date()
): number | null {
  if (!year) return null
  const months = (today.getFullYear() - year) * 12 + (today.getMonth() + 1 - (month || 1))
  return months < 0 ? 0 : Math.floor(months / 12)
}

/** "August 2019 · 7 years" (or "· less than a year"). Empty when no year. */
export function hireSummary(
  year: number | null | undefined,
  month: number | null | undefined,
  today: Date = new Date()
): string {
  const label = formatHire(year, month)
  if (!label) return ''
  const yrs = yearsOfService(year, month, today)
  return `${label} · ${yrs === 0 ? 'less than a year' : `${yrs} year${yrs === 1 ? '' : 's'}`}`
}

/** The years-of-service badge shows once someone has worked here more than this many years. */
export const SERVICE_BADGE_MIN_YEARS = 10
