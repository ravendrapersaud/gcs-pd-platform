'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { PdEvent } from '@/lib/types'
import { EVENT_TYPES } from '@/lib/taxonomy'
import { termsFor, type TaxonomyTerm } from '@/lib/taxonomyDb'
import clsx from 'clsx'
import { REVIEW_LEAD_DAYS, inReviewWindow, reviewCutoffISO } from '@/lib/eventReview'

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Parse a 'YYYY-MM-DD' date string as a local date (no timezone shift).
function parseDate(d: string) {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day)
}

function fmtDateBlock(d: string) {
  const date = parseDate(d)
  return {
    month: MONTH_NAMES[date.getMonth()].slice(0, 3).toUpperCase(),
    day: date.getDate(),
  }
}

function fmtRange(start: string, end: string | null) {
  const s = parseDate(start)
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }
  if (!end || end === start) return s.toLocaleDateString('en-US', opts)
  const e = parseDate(end)
  return `${s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${e.toLocaleDateString('en-US', opts)}`
}

// One color per event type, used everywhere an event appears: the month-grid
// boxes (chip), the legend (swatch), and the type badges in the lists.
// Full class strings so Tailwind keeps them.
const TYPE_STYLE: Record<string, { chip: string; swatch: string; badge: string }> = {
  Conference: {
    chip: 'bg-navy-100 text-navy-900 border-navy-700 hover:bg-navy-200',
    swatch: 'bg-navy-700',
    badge: 'bg-navy-100 text-navy-900',
  },
  Workshop: {
    chip: 'bg-emerald-100 text-emerald-900 border-emerald-600 hover:bg-emerald-200',
    swatch: 'bg-emerald-600',
    badge: 'bg-emerald-100 text-emerald-900',
  },
  Webinar: {
    chip: 'bg-amber-100 text-amber-900 border-amber-500 hover:bg-amber-200',
    swatch: 'bg-amber-500',
    badge: 'bg-amber-100 text-amber-900',
  },
  'Local Event': {
    chip: 'bg-violet-100 text-violet-900 border-violet-600 hover:bg-violet-200',
    swatch: 'bg-violet-600',
    badge: 'bg-violet-100 text-violet-900',
  },
  'Certificate Program': {
    chip: 'bg-rose-100 text-rose-900 border-rose-600 hover:bg-rose-200',
    swatch: 'bg-rose-600',
    badge: 'bg-rose-100 text-rose-900',
  },
  // Categories that arrive from PD Guide imports
  'Course / Series': {
    chip: 'bg-sky-100 text-sky-900 border-sky-600 hover:bg-sky-200',
    swatch: 'bg-sky-600',
    badge: 'bg-sky-100 text-sky-900',
  },
  'Fellowship / Cohort': {
    chip: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-600 hover:bg-fuchsia-200',
    swatch: 'bg-fuchsia-600',
    badge: 'bg-fuchsia-100 text-fuchsia-900',
  },
  Roundtable: {
    chip: 'bg-orange-100 text-orange-900 border-orange-500 hover:bg-orange-200',
    swatch: 'bg-orange-500',
    badge: 'bg-orange-100 text-orange-900',
  },
  Institute: {
    chip: 'bg-teal-100 text-teal-900 border-teal-600 hover:bg-teal-200',
    swatch: 'bg-teal-600',
    badge: 'bg-teal-100 text-teal-900',
  },
  Retreat: {
    chip: 'bg-lime-100 text-lime-900 border-lime-600 hover:bg-lime-200',
    swatch: 'bg-lime-600',
    badge: 'bg-lime-100 text-lime-900',
  },
}
const OTHER_STYLE = {
  chip: 'bg-gray-100 text-gray-800 border-gray-400 hover:bg-gray-200',
  swatch: 'bg-gray-400',
  badge: 'bg-gray-100 text-gray-700',
}
const typeStyle = (t: string | null | undefined) => (t && TYPE_STYLE[t]) || OTHER_STYLE
const eventTypeColor: Record<string, string> = Object.fromEntries(
  Object.entries(TYPE_STYLE).map(([k, v]) => [k, v.badge])
)

export default function CalendarPage() {
  const supabase = createClient()
  const [events, setEvents] = useState<PdEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [canApprove, setCanApprove] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [taxTerms, setTaxTerms] = useState<TaxonomyTerm[]>([])

  const today = new Date()
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())

  // Search & filters
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<string>('')
  const [audienceFilter, setAudienceFilter] = useState<string>('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [expandedDay, setExpandedDay] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)

  // Add-event form
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [submitNotice, setSubmitNotice] = useState<string | null>(null)
  const [form, setForm] = useState({
    title: '',
    event_type: 'Conference',
    location: '',
    is_virtual: false,
    start_date: today.toISOString().split('T')[0],
    end_date: '',
    url: '',
    cost: '',
  })
  const [formAudience, setFormAudience] = useState<string[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setUserId(user.id)

    const [{ data: evs }, { data: prof }, { data: tax }] = await Promise.all([
      supabase.from('pd_events').select('*').order('start_date', { ascending: true }),
      supabase.from('profiles').select('role, can_approve_events').eq('id', user.id).single(),
      supabase.from('taxonomy_terms').select('*').order('sort_order', { ascending: true }),
    ])

    setEvents((evs ?? []) as PdEvent[])
    setCanApprove(prof?.role === 'admin' || prof?.can_approve_events === true)
    setTaxTerms((tax ?? []) as TaxonomyTerm[])
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Anyone may submit an event (it enters the review queue as 'pending'); approvers
  // publish directly and can review/dismiss the queue.
  const audienceOptions = termsFor(taxTerms, 'audience')

  // Scraped events arrive as 'pending' and only show on the public calendar once
  // an admin approves them. Everyone sees published; admins also get the queue.
  const publishedEvents = events.filter((e) => (e.status ?? 'published') === 'published')
  // Imported events starting in fewer than REVIEW_LEAD_DAYS days are left out
  // of the queue (too soon to register); hand-submitted ones always show.
  const reviewCutoff = reviewCutoffISO()
  const allPending = events.filter((e) => e.status === 'pending')
  const pendingEvents = allPending.filter((e) => inReviewWindow(e, reviewCutoff))
  const tooSoonCount = allPending.length - pendingEvents.length

  const reviewEvent = async (id: string, status: 'published' | 'rejected') => {
    const { error } = await supabase.from('pd_events').update({ status }).eq('id', id).select('id')
    if (error) { setFormError(error.message); return }
    setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, status } : e)))
  }

  // ── Search & filter (applies to grid AND upcoming list) ─────
  const filteredEvents = publishedEvents.filter((e) => {
    const q = search.trim().toLowerCase()
    const haystack = [
      e.title, e.description, e.location, e.event_type,
      ...(e.audience ?? []),
    ].filter(Boolean).join(' ').toLowerCase()
    const matchSearch = !q || haystack.includes(q)
    const matchType = !typeFilter || e.event_type === typeFilter
    // An event with no audience tags isn't audience-specific, so it shows for any
    // audience filter (imported events arrive untagged — they're for everyone
    // until someone narrows them). Only tagged events are actually filtered out.
    const aud = e.audience ?? []
    const matchAudience = !audienceFilter || aud.length === 0 || aud.includes(audienceFilter)
    // Date range: event overlaps [dateFrom, dateTo] (either bound optional).
    const end = e.end_date ?? e.start_date
    const matchRange = (!dateFrom || end >= dateFrom) && (!dateTo || e.start_date <= dateTo)
    return matchSearch && matchType && matchAudience && matchRange
  })

  const filtersActive = Boolean(search.trim() || typeFilter || audienceFilter || dateFrom || dateTo)

  // Legend: event types on the calendar, most common first; types without
  // their own color and untyped events share the gray "Other / no type".
  const typeCounts = new Map<string, number>()
  for (const e of publishedEvents) {
    if (e.event_type && TYPE_STYLE[e.event_type]) typeCounts.set(e.event_type, (typeCounts.get(e.event_type) ?? 0) + 1)
  }
  const legendTypes = Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1]).map(([t]) => t)
  const hasUntyped = publishedEvents.some((e) => !e.event_type || !TYPE_STYLE[e.event_type])

  // ── Month grid math ────────────────────────────────────────
  const firstDay = new Date(viewYear, viewMonth, 1).getDay()
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const eventsOnDay = (day: number) => {
    const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    return filteredEvents.filter((e) => {
      const start = e.start_date
      // Hide anything already started — like the list, the grid only surfaces PD
      // you can still sign up for (unless "Show past" is on).
      if (!showPast && start < todayIso) return false
      if (iso === start) return true
      // Short multi-day events (≤7 days, e.g. a conference) still span their days;
      // long programs (a months-long series) show only on their start day so they
      // don't blanket every cell.
      const end = e.end_date ?? e.start_date
      if (iso > start && iso <= end) {
        const spanDays = (parseDate(end).getTime() - parseDate(start).getTime()) / 86_400_000
        return spanDays <= 7
      }
      return false
    })
  }

  const goToToday = () => {
    setViewYear(today.getFullYear())
    setViewMonth(today.getMonth())
  }

  // Jump straight to the month of the next matching event.
  const goToNextEvent = () => {
    const todayIso2 = today.toISOString().split('T')[0]
    const next = filteredEvents
      .filter((e) => (e.end_date ?? e.start_date) >= todayIso2)
      .sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
    if (next) {
      const d = parseDate(next.start_date)
      setViewYear(d.getFullYear())
      setViewMonth(d.getMonth())
    }
  }

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11)
      setViewYear((y) => y - 1)
    } else setViewMonth((m) => m - 1)
  }
  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0)
      setViewYear((y) => y + 1)
    } else setViewMonth((m) => m + 1)
  }

  const isToday = (day: number) =>
    day === today.getDate() && viewMonth === today.getMonth() && viewYear === today.getFullYear()

  const todayIso = today.toISOString().split('T')[0]
  // "Upcoming" = hasn't started yet. Multi-month programs that began earlier
  // (e.g. a Sept–May cohort) are still visible on the month grid, but they don't
  // belong in a list titled Upcoming — otherwise a Sept-1 start pins to the top.
  const upcoming = filteredEvents
    .filter((e) => showPast || e.start_date >= todayIso)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))

  const toggleAudience = (value: string) =>
    setFormAudience((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setFormError(null)
    try {
      if (!userId) throw new Error('Not authenticated')
      const { error: insertErr } = await supabase.from('pd_events').insert({
        title: form.title,
        event_type: form.event_type,
        location: form.is_virtual ? null : form.location || null,
        is_virtual: form.is_virtual,
        start_date: form.start_date,
        end_date: form.end_date || null,
        url: form.url || null,
        cost: form.cost === '' ? null : Number(form.cost),
        audience: formAudience,
        created_by: userId,
        // Approvers publish straight away; everyone else submits to the queue.
        status: canApprove ? 'published' : 'pending',
      })
      if (insertErr) throw insertErr
      setSubmitNotice(
        canApprove
          ? 'Event added to the calendar.'
          : 'Thanks — your event was submitted for review. An approver will publish it to the calendar.'
      )
      setShowForm(false)
      setForm({
        title: '',
        event_type: 'Conference',
        location: '',
        is_virtual: false,
        start_date: today.toISOString().split('T')[0],
        end_date: '',
        url: '',
        cost: '',
      })
      setFormAudience([])
      await load()
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to add event')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + add button */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Professional Development Calendar</h2>
          <p className="text-sm text-gray-500">Upcoming conferences, workshops, and learning opportunities.</p>
          <p className="text-xs text-gray-400 mt-1">
            Events found via <a href="https://pdguide.org" target="_blank" rel="noopener noreferrer" className="text-navy-700 hover:underline">PD Guide</a> (pdguide.org) — explore it to find professional development for your own growth.
          </p>
        </div>
        <button onClick={() => { setShowForm((s) => !s); setSubmitNotice(null) }} className="btn-primary shrink-0">
          {showForm ? 'Close' : canApprove ? '+ Add Event' : '+ Submit Event'}
        </button>
      </div>

      {/* Confirmation after a submit/add */}
      {submitNotice && !showForm && (
        <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">{submitNotice}</div>
      )}

      {/* Add / submit event form */}
      {showForm && (
        <div className="card p-6">
          {formError && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
              {formError}
            </div>
          )}
          {!canApprove && (
            <div className="mb-4 p-3 bg-navy-50 border border-navy-100 rounded-lg text-navy-800 text-sm">
              Your event will be sent to the PD team for review before it appears on the calendar.
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="label" htmlFor="ev-title">Title <span className="text-red-500">*</span></label>
              <input
                id="ev-title"
                required
                className="input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. NYSAIS Emerging Leaders Workshop"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label" htmlFor="ev-type">Type</label>
                <select
                  id="ev-type"
                  className="input"
                  value={form.event_type}
                  onChange={(e) => setForm({ ...form, event_type: e.target.value })}
                >
                  {EVENT_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="ev-cost">Cost (USD)</label>
                <input
                  id="ev-cost"
                  type="number"
                  min="0"
                  step="0.01"
                  className="input"
                  value={form.cost}
                  onChange={(e) => setForm({ ...form, cost: e.target.value })}
                  placeholder="0 = Free"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label" htmlFor="ev-start">Start date <span className="text-red-500">*</span></label>
                <input
                  id="ev-start"
                  type="date"
                  required
                  className="input"
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                />
              </div>
              <div>
                <label className="label" htmlFor="ev-end">End date</label>
                <input
                  id="ev-end"
                  type="date"
                  className="input"
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="ev-virtual"
                type="checkbox"
                checked={form.is_virtual}
                onChange={(e) => setForm({ ...form, is_virtual: e.target.checked })}
                className="w-4 h-4 rounded border-gray-300 text-navy-900 focus:ring-navy-500"
              />
              <label htmlFor="ev-virtual" className="text-sm text-gray-700">Virtual event</label>
            </div>

            {!form.is_virtual && (
              <div>
                <label className="label" htmlFor="ev-location">Location</label>
                <input
                  id="ev-location"
                  className="input"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="City, State"
                />
              </div>
            )}

            <div>
              <label className="label" htmlFor="ev-url">URL</label>
              <input
                id="ev-url"
                type="url"
                className="input"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
                placeholder="https://example.com"
              />
            </div>

            <div>
              <label className="label">Audience</label>
              <div className="flex flex-wrap gap-1.5">
                {audienceOptions.map((a) => {
                  const active = formAudience.includes(a)
                  return (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleAudience(a)}
                      className={clsx(
                        'px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                        active
                          ? 'bg-navy-900 text-white border-navy-900'
                          : 'border-gray-300 text-gray-600 hover:border-navy-400'
                      )}
                    >
                      {a}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => setShowForm(false)} className="btn-secondary flex-1">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary flex-1">
                {saving ? 'Saving…' : canApprove ? 'Add Event' : 'Submit for Review'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Review queue (approvers) — submitted & imported events awaiting approval */}
      {canApprove && pendingEvents.length > 0 && (
        <div className="card p-5 border-yellow-200 bg-yellow-50/40">
          <div className="mb-3">
            <h3 className="font-semibold text-gray-900">
              Imported events to review <span className="badge badge-yellow ml-1">{pendingEvents.length}</span>
            </h3>
            <p className="text-sm text-gray-500">Pulled from your sources. Approve to publish to the calendar, or dismiss.</p>
            {tooSoonCount > 0 && (
              <p className="text-xs text-gray-400 mt-1">
                {tooSoonCount} imported event{tooSoonCount === 1 ? '' : 's'} starting in fewer than {REVIEW_LEAD_DAYS} days {tooSoonCount === 1 ? 'is' : 'are'} not shown.
              </p>
            )}
          </div>
          <div className="space-y-2">
            {pendingEvents.map((e) => (
              <div key={e.id} className="flex items-start gap-3 bg-white rounded-lg border border-gray-100 p-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="font-medium text-sm text-gray-900 truncate">{e.title}</h4>
                    {e.event_type && (
                      <span className={clsx('badge shrink-0', eventTypeColor[e.event_type] ?? OTHER_STYLE.badge)}>{e.event_type}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-gray-500">
                    <span>{fmtRange(e.start_date, e.end_date)}</span>
                    <span>·</span>
                    <span>{e.is_virtual ? 'Virtual' : (e.location ?? '—')}</span>
                    {e.url && (<><span>·</span><a href={e.url} target="_blank" rel="noopener noreferrer" className="text-navy-700 hover:underline">link</a></>)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => reviewEvent(e.id, 'published')} className="btn-primary text-xs py-1.5 px-3">Approve</button>
                  <button onClick={() => reviewEvent(e.id, 'rejected')} className="btn-ghost text-xs py-1.5 px-3">Dismiss</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & filters */}
      <div className="card p-4 space-y-3">
        <input
          type="text"
          className="input"
          placeholder="Search PD by topic or keyword — e.g. AI, literacy, leadership, Boston…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          {/* Calendar / list view toggle — shares every filter below */}
          <div className="flex rounded-lg border border-gray-200 overflow-hidden shrink-0">
            {(['calendar', 'list'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={clsx('px-3 py-1.5 text-sm capitalize transition-colors', view === v ? 'bg-navy-900 text-white' : 'text-gray-600 hover:bg-gray-50')}
              >
                {v}
              </button>
            ))}
          </div>
          <select
            className="input w-auto text-sm py-1.5"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by event type"
          >
            <option value="">All types</option>
            {EVENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select
            className="input w-auto text-sm py-1.5"
            value={audienceFilter}
            onChange={(e) => setAudienceFilter(e.target.value)}
            aria-label="Filter by audience"
          >
            <option value="">All audiences</option>
            {audienceOptions.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <div className="flex items-center gap-1 text-sm text-gray-500">
            <input type="date" className="input w-auto text-sm py-1.5" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" />
            <span>→</span>
            <input type="date" className="input w-auto text-sm py-1.5" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" />
          </div>
          <label className="flex items-center gap-1.5 text-sm text-gray-600 shrink-0">
            <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} /> Show past
          </label>
          {filtersActive && (
            <>
              <span className="text-xs text-gray-500">
                {upcoming.length} upcoming event{upcoming.length === 1 ? '' : 's'} match
                {filteredEvents.length > upcoming.length &&
                  ` (${filteredEvents.length - upcoming.length} past)`}
              </span>
              <button
                type="button"
                onClick={() => { setSearch(''); setTypeFilter(''); setAudienceFilter(''); setDateFrom(''); setDateTo('') }}
                className="text-xs text-navy-800 font-medium hover:underline"
              >
                Clear filters
              </button>
              {view === 'calendar' && (
                <button
                  type="button"
                  onClick={goToNextEvent}
                  className="text-xs text-navy-800 font-medium hover:underline"
                >
                  Jump to next match →
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Month grid */}
      {view === 'calendar' && (
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4 gap-2">
          <button type="button" onClick={prevMonth} className="btn-secondary text-sm px-3 py-1.5" aria-label="Previous month">
            ← Prev
          </button>
          <div className="flex items-center gap-3">
            <h3 className="font-display text-lg text-navy-900">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </h3>
            {(viewMonth !== today.getMonth() || viewYear !== today.getFullYear()) && (
              <button
                type="button"
                onClick={goToToday}
                className="text-xs text-navy-800 font-medium hover:underline"
              >
                Today
              </button>
            )}
          </div>
          <button type="button" onClick={nextMonth} className="btn-secondary text-sm px-3 py-1.5" aria-label="Next month">
            Next →
          </button>
        </div>

        {/* Legend — the types on the calendar, most common first. Click one to
            show only that type (click again to clear). */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-3 text-xs" aria-label="Event types">
          {legendTypes.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(typeFilter === t ? '' : t)}
              aria-pressed={typeFilter === t}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 transition-colors',
                typeFilter === t ? 'bg-gray-100 ring-1 ring-gray-300 text-gray-900 font-semibold' : 'text-gray-600 hover:bg-gray-50',
                typeFilter && typeFilter !== t && 'opacity-50'
              )}
            >
              <span className={clsx('w-3 h-3 rounded-sm', typeStyle(t).swatch)} />
              {t}
            </button>
          ))}
          {hasUntyped && (
            <span className="inline-flex items-center gap-1.5 text-gray-500 px-2">
              <span className={clsx('w-3 h-3 rounded-sm', OTHER_STYLE.swatch)} />
              Other / no type
            </span>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((wd) => (
            <div key={wd} className="text-center text-[10px] font-semibold uppercase tracking-wide text-gray-400 py-1">
              {wd}
            </div>
          ))}
          {cells.map((day, i) => {
            const dayEvents = day ? eventsOnDay(day) : []
            return (
              <div
                key={i}
                className={clsx(
                  'min-h-[76px] rounded-lg border p-1.5 text-left align-top',
                  day ? 'border-gray-100 bg-white' : 'border-transparent bg-transparent'
                )}
              >
                {day && (
                  <>
                    <div
                      className={clsx(
                        'text-xs font-medium mb-1 w-6 h-6 flex items-center justify-center rounded-full',
                        isToday(day) ? 'bg-navy-900 text-white' : 'text-gray-600'
                      )}
                    >
                      {day}
                    </div>
                    <div className="space-y-0.5">
                      {dayEvents.slice(0, 2).map((e) => (
                        <a
                          key={e.id}
                          href={e.url ?? undefined}
                          target={e.url ? '_blank' : undefined}
                          rel="noopener noreferrer"
                          title={e.event_type ? `${e.title} — ${e.event_type}` : e.title}
                          className={clsx(
                            'block truncate text-[10px] leading-tight pl-1 pr-1 py-0.5 rounded-sm border-l-[3px] font-medium',
                            typeStyle(e.event_type).chip
                          )}
                        >
                          {e.title}
                        </a>
                      ))}
                      {dayEvents.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setExpandedDay(`${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`)}
                          className="text-[10px] text-navy-700 px-1 hover:underline"
                        >
                          +{dayEvents.length - 2} more
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
      )}

      {/* Upcoming events list */}
      {view === 'list' && (
      <div>
        <h3 className="font-semibold text-gray-900 mb-3">{showPast ? 'All events' : 'Upcoming events'}</h3>
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="card h-24 animate-pulse bg-gray-100" />
            ))}
          </div>
        ) : upcoming.length === 0 ? (
          <div className="text-center py-12 text-gray-400">
            <p>{filtersActive ? 'No upcoming events match your search.' : 'No upcoming events.'}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {upcoming.map((e) => {
              const block = fmtDateBlock(e.start_date)
              return (
                <div key={e.id} className="card p-4 flex gap-4 items-start hover:shadow-md transition-shadow">
                  {/* Date block */}
                  <div className="shrink-0 w-14 text-center rounded-lg bg-navy-900 text-white py-2">
                    <p className="text-[10px] font-semibold tracking-wide">{block.month}</p>
                    <p className="text-xl font-bold leading-none">{block.day}</p>
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-semibold text-gray-900 text-sm leading-snug">{e.title}</h4>
                      {e.event_type && (
                        <span className={clsx('badge shrink-0', eventTypeColor[e.event_type] ?? OTHER_STYLE.badge)}>
                          {e.event_type}
                        </span>
                      )}
                    </div>
                    {e.description && (
                      <p className="text-gray-500 text-xs mt-1 line-clamp-2">{e.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs text-gray-500">
                      <span>{fmtRange(e.start_date, e.end_date)}</span>
                      <span>·</span>
                      <span>{e.is_virtual ? 'Virtual' : (e.location ?? '—')}</span>
                      <span>·</span>
                      <span className="font-medium text-gray-700">
                        {e.cost === null || e.cost === 0 ? 'Free' : `$${Number(e.cost).toLocaleString()}`}
                      </span>
                    </div>
                    {e.audience.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {e.audience.map((a) => (
                          <span key={a} className="badge badge-gray text-[10px]">{a}</span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-4 mt-2">
                      {e.url && (
                        <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-navy-800 text-xs font-semibold hover:text-navy-900">
                          Details →
                        </a>
                      )}
                      <Link
                        href={`/dashboard/pd-log?new=1&title=${encodeURIComponent(e.title)}&date=${encodeURIComponent(e.start_date)}&etype=${encodeURIComponent(e.event_type ?? '')}`}
                        className="text-navy-800 text-xs font-semibold hover:text-navy-900"
                      >
                        + Log as PD
                      </Link>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      )}

      {/* Day detail — the "+N more" expander on a calendar cell */}
      {expandedDay && (() => {
        const d = parseDate(expandedDay)
        const dayEvents = filteredEvents.filter((e) => expandedDay >= e.start_date && expandedDay <= (e.end_date ?? e.start_date))
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setExpandedDay(null)}>
            <div className="card p-5 max-w-md w-full max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-gray-900">{d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
                <button type="button" onClick={() => setExpandedDay(null)} className="text-sm text-gray-400 hover:text-gray-700">Close</button>
              </div>
              {dayEvents.length === 0 ? (
                <p className="text-sm text-gray-400">No events.</p>
              ) : (
                <ul className="space-y-2">
                  {dayEvents.map((e) => (
                    <li key={e.id} className="rounded-lg border border-gray-100 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium text-gray-900">{e.title}</p>
                        {e.event_type && <span className={clsx('badge shrink-0', eventTypeColor[e.event_type] ?? OTHER_STYLE.badge)}>{e.event_type}</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-gray-500">
                        <span>{fmtRange(e.start_date, e.end_date)}</span>
                        <span>·</span>
                        <span>{e.is_virtual ? 'Virtual' : (e.location ?? '—')}</span>
                      </div>
                      {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-navy-800 text-xs font-semibold hover:text-navy-900 mt-1 inline-block">Details →</a>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )
      })()}
    </div>
  )
}
