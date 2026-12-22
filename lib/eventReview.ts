// Review-queue lead time for imported PD events. An imported event that
// starts in fewer than REVIEW_LEAD_DAYS days is too soon for faculty to
// register and arrange coverage, so it's left out of the review queue and
// the approvers' digest email. Events someone submitted by hand are always
// shown. Pure module.

export const REVIEW_LEAD_DAYS = 5

/** Today's date in New York, as YYYY-MM-DD. */
export function todayNY(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
}

/** The earliest start date an imported event may have to appear for review (today + 5 days, New York time). */
export function reviewCutoffISO(now: Date = new Date()): string {
  const [y, m, d] = todayNY(now).split('-').map(Number)
  const cutoff = new Date(Date.UTC(y, m - 1, d + REVIEW_LEAD_DAYS))
  return cutoff.toISOString().slice(0, 10)
}

/** True when an event belongs in the review queue: hand-submitted, or imported and starting at least 5 days out. */
export function inReviewWindow(
  ev: { start_date: string; is_auto?: boolean | null },
  cutoff: string = reviewCutoffISO()
): boolean {
  return !ev.is_auto || ev.start_date >= cutoff
}
