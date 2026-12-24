'use client'

import { useEffect, useState, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  FALLBACK_FUND_CONFIG,
  parseFundSettings,
  fundYearRange,
  formatUSD,
  costCategoryOptions,
  DEFAULT_OFF_ALLOTMENT_SOURCES,
  DEFAULT_PERSONAL_SOURCE_LABEL,
  type FundConfig,
} from '@/lib/funds'
import {
  DEFAULT_PD_HOURS_TARGET,
  settingsMap,
} from '@/lib/appSettings'
import { DEFAULT_ACADEMIC_DEPARTMENTS, DEFAULT_OPERATIONAL_DEPARTMENTS } from '@/lib/taxonomy'
import { studentSupportDepartments } from '@/lib/tracks'
import type { TaxonomyTerm, TaxonomyCategory } from '@/lib/taxonomyDb'
import type { EventSource } from '@/lib/types'
import { useTabParam } from '@/lib/useTabParam'
import FormsSection from '@/components/FormsSettings'
import clsx from 'clsx'

const SETTINGS_TABS = ['funding', 'library', 'taxonomy', 'calendar', 'forms'] as const
type SettingsTab = (typeof SETTINGS_TABS)[number]

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const fmtDate = (d: Date) =>
  d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

// One trimmed, non-empty entry per line.
const normalizeList = (v: string) => v.split('\n').map((s) => s.trim()).filter(Boolean).join('\n')

// End of a [start, end) range, shown inclusively (day before next start).
const inclusiveEnd = (end: Date) => new Date(end.getTime() - 24 * 60 * 60 * 1000)

interface DateFieldProps {
  label: string
  month: number // 0-indexed
  day: number
  onChange: (month: number, day: number) => void
  preview: string
}

function DateField({ label, month, day, onChange, preview }: DateFieldProps) {
  return (
    <div>
      <label className="label">{label}</label>
      <div className="flex gap-3">
        <select
          className="input flex-1"
          value={month}
          onChange={(e) => onChange(Number(e.target.value), day)}
        >
          {MONTHS.map((m, i) => (
            <option key={m} value={i}>{m}</option>
          ))}
        </select>
        <select
          className="input w-24"
          value={day}
          onChange={(e) => onChange(month, Number(e.target.value))}
        >
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-gray-400 mt-1">{preview}</p>
    </div>
  )
}

// ── Tags & taxonomy management ─────────────────────────────────────
const TAXONOMY_TABS: { key: TaxonomyCategory; label: string }[] = [
  { key: 'audience', label: 'Audiences' },
  { key: 'subject', label: 'Subjects' },
  { key: 'theme', label: 'Themes' },
  { key: 'service_type', label: 'Service types' },
]

function TaxonomySection() {
  const supabase = createClient()
  const [terms, setTerms] = useState<TaxonomyTerm[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [category, setCategory] = useState<TaxonomyCategory>('audience')
  const [newLabel, setNewLabel] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('taxonomy_terms')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('label', { ascending: true })
    if (err) {
      setError(`Could not load taxonomy terms: ${err.message}. Make sure migration_taxonomy.sql has been applied.`)
    } else {
      setTerms((data ?? []) as TaxonomyTerm[])
    }
    setLoaded(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { load() }, [load])

  const catTerms = terms
    .filter((t) => t.category === category)
    .sort((a, b) => a.sort_order - b.sort_order || a.label.localeCompare(b.label))

  // Runs a mutation, surfaces errors as a red banner, refetches after.
  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true)
    setError(null)
    const { error: err } = await fn()
    if (err) setError(err.message)
    await load()
    setBusy(false)
  }

  const addTerm = async () => {
    const label = newLabel.trim()
    if (!label) return
    const nextOrder = catTerms.length > 0 ? Math.max(...catTerms.map((t) => t.sort_order)) + 1 : 0
    await run(() =>
      supabase.from('taxonomy_terms').insert({ category, label, sort_order: nextOrder })
    )
    setNewLabel('')
  }

  const saveRename = async (term: TaxonomyTerm) => {
    const label = editLabel.trim()
    setEditingId(null)
    if (!label || label === term.label) return
    await run(() => supabase.from('taxonomy_terms').update({ label }).eq('id', term.id))
  }

  const toggleActive = (term: TaxonomyTerm) =>
    run(() =>
      supabase.from('taxonomy_terms').update({ is_active: !term.is_active }).eq('id', term.id)
    )

  // Swaps sort_order with the neighbor above/below in the current list.
  const move = async (index: number, dir: -1 | 1) => {
    const a = catTerms[index]
    const b = catTerms[index + dir]
    if (!a || !b) return
    // If sort orders collide (legacy data), fall back to index positions.
    const aOrder = a.sort_order === b.sort_order ? index + dir : b.sort_order
    const bOrder = a.sort_order === b.sort_order ? index : a.sort_order
    setBusy(true)
    setError(null)
    const [{ error: e1 }, { error: e2 }] = await Promise.all([
      supabase.from('taxonomy_terms').update({ sort_order: aOrder }).eq('id', a.id),
      supabase.from('taxonomy_terms').update({ sort_order: bOrder }).eq('id', b.id),
    ])
    const err = e1 ?? e2
    if (err) setError(err.message)
    await load()
    setBusy(false)
  }

  return (
    <div className="card p-6 space-y-5">
      <div>
        <h2 className="font-semibold text-gray-900 text-lg">Tags &amp; taxonomy</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          The audience, subject, and theme tags used across the resource library and PD calendar.
        </p>
      </div>

      <div className="p-3 bg-navy-50 border border-navy-200 rounded-lg text-navy-900 text-xs">
        Renaming or retiring a term affects new tagging only; existing items keep their current tags.
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="flex gap-2">
        {TAXONOMY_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => { setCategory(t.key); setEditingId(null); setNewLabel('') }}
            className={clsx('tab', category === t.key ? 'tab-active' : 'tab-inactive')}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!loaded ? (
        <div className="h-32 animate-pulse bg-gray-100 rounded-lg" />
      ) : catTerms.length === 0 ? (
        <p className="text-sm text-gray-400 py-4">
          No terms yet in this category — add one below. (Until terms exist here, pages fall back
          to the built-in defaults.)
        </p>
      ) : (
        <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden">
          {catTerms.map((term, i) => (
            <li
              key={term.id}
              className={clsx(
                'flex items-center gap-2 px-3 py-2',
                !term.is_active && 'opacity-50 bg-gray-50'
              )}
            >
              <div className="flex flex-col shrink-0">
                <button
                  onClick={() => move(i, -1)}
                  disabled={busy || i === 0}
                  aria-label={`Move ${term.label} up`}
                  className="text-gray-400 hover:text-navy-800 disabled:opacity-30 text-xs leading-none px-1"
                >
                  ▲
                </button>
                <button
                  onClick={() => move(i, 1)}
                  disabled={busy || i === catTerms.length - 1}
                  aria-label={`Move ${term.label} down`}
                  className="text-gray-400 hover:text-navy-800 disabled:opacity-30 text-xs leading-none px-1"
                >
                  ▼
                </button>
              </div>

              {editingId === term.id ? (
                <input
                  className="input flex-1 py-1 text-sm"
                  value={editLabel}
                  autoFocus
                  onChange={(e) => setEditLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveRename(term)
                    if (e.key === 'Escape') setEditingId(null)
                  }}
                />
              ) : (
                <span className="flex-1 text-sm text-gray-800 min-w-0 truncate">{term.label}</span>
              )}

              {!term.is_active && <span className="badge badge-gray text-[10px] shrink-0">retired</span>}

              {editingId === term.id ? (
                <>
                  <button
                    onClick={() => saveRename(term)}
                    disabled={busy}
                    className="text-xs font-medium text-navy-800 hover:underline shrink-0"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => setEditingId(null)}
                    className="text-xs font-medium text-gray-500 hover:underline shrink-0"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => { setEditingId(term.id); setEditLabel(term.label) }}
                    disabled={busy}
                    className="text-xs font-medium text-navy-800 hover:underline shrink-0"
                  >
                    Rename
                  </button>
                  <button
                    onClick={() => toggleActive(term)}
                    disabled={busy}
                    className={clsx(
                      'text-xs font-medium hover:underline shrink-0',
                      term.is_active ? 'text-red-600' : 'text-green-700'
                    )}
                  >
                    {term.is_active ? 'Retire' : 'Restore'}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <input
          className="input flex-1"
          placeholder={`New ${category} term…`}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') addTerm() }}
        />
        <button onClick={addTerm} disabled={busy || !newLabel.trim()} className="btn-secondary shrink-0">
          + Add term
        </button>
      </div>
    </div>
  )
}

// Editor for which departments count as student-facing *support* (counselors,
// nurses, learning specialists). Members of these departments derive the
// Student Support track — projects confidential by default, clinical/student
// note guidance. Saves immediately. One department name per line; blank
// restores the built-in defaults (lib/tracks.ts).
function StudentSupportSection() {
  const supabase = createClient()
  const [userId, setUserId] = useState<string | null>(null)
  const [academic, setAcademic] = useState<string[]>([])
  const [operational, setOperational] = useState<string[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    const { data: settings } = await supabase.from('app_settings').select('key, value')
    const map = settingsMap(settings)
    const parse = (v: string | undefined, defaults: readonly string[]) =>
      (v ?? '').trim() ? v!.split('\n').map((s) => s.trim()).filter(Boolean) : [...defaults]
    setAcademic(parse(map['academic_departments'], DEFAULT_ACADEMIC_DEPARTMENTS))
    setOperational(parse(map['operational_departments'], DEFAULT_OPERATIONAL_DEPARTMENTS))
    setSelected(studentSupportDepartments(map))
    setLoaded(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const saveSelected = async (next: string[]) => {
    setBusy(true); setError(null)
    setSelected(next) // optimistic — toggles feel instant
    const { error: err } = await supabase.from('app_settings').upsert(
      { key: 'student_support_departments', value: normalizeList(next.join('\n')), updated_by: userId, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    )
    setBusy(false)
    if (err) { setError(err.message); load() }
  }
  const toggle = (dept: string) => {
    saveSelected(selected.includes(dept) ? selected.filter((d) => d !== dept) : [...selected, dept])
  }

  const roster = [...academic, ...operational]
  const custom = selected.filter((d) => !roster.includes(d))

  const Row = ({ dept }: { dept: string }) => (
    <label className="flex items-center gap-2.5 px-3 py-2 hover:bg-gray-50 cursor-pointer">
      <input type="checkbox" checked={selected.includes(dept)} onChange={() => toggle(dept)} disabled={busy}
        className="w-4 h-4 rounded border-gray-300 text-navy-800 focus:ring-navy-500" />
      <span className="text-sm text-gray-800">{dept}</span>
    </label>
  )
  const Group = ({ label, depts }: { label: string; depts: string[] }) => (
    depts.length === 0 ? null : (
      <div>
        <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">{label}</p>
        <div className="rounded-lg border border-gray-100 divide-y divide-gray-50">
          {depts.map((d) => <Row key={d} dept={d} />)}
        </div>
      </div>
    )
  )

  return (
    <div className="card p-6 space-y-4">
      <div>
        <h2 className="font-semibold text-gray-900 text-lg">Student Support departments</h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Check the departments whose people are student-facing support (counseling, health,
          learning support). They derive the <span className="font-medium text-gray-700">Student Support</span> track —
          projects are private by default and check-ins carry confidentiality guidance. Everyone
          non-teaching outside this list is <span className="font-medium text-gray-700">Institutional</span>.
          A single person can be overridden on their Roster card.
        </p>
      </div>

      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}

      {!loaded ? (
        <div className="h-28 animate-pulse bg-gray-100 rounded-lg" />
      ) : (
        <div className="space-y-4">
          <Group label="Academic" depts={academic} />
          <Group label="Administrative & operations" depts={operational} />
          {custom.length > 0 && (
            <div>
              <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Not a current department</p>
              <p className="text-[11px] text-gray-400 mb-1">
                Marked Student Support but not in the department list above — add it under Departments so people can be
                assigned to it, or uncheck to drop.
              </p>
              <div className="rounded-lg border border-yellow-100 bg-yellow-50/40 divide-y divide-gray-50">
                {custom.map((d) => <Row key={d} dept={d} />)}
              </div>
            </div>
          )}
          <p className="text-xs text-gray-400">{busy ? 'Saving…' : 'Changes save automatically.'}</p>
        </div>
      )}
    </div>
  )
}

const DEPT_GROUPS: { key: 'academic' | 'operational'; settingKey: string; label: string; defaults: readonly string[] }[] = [
  { key: 'academic', settingKey: 'academic_departments', label: 'Academic', defaults: DEFAULT_ACADEMIC_DEPARTMENTS },
  { key: 'operational', settingKey: 'operational_departments', label: 'Administrative & operations', defaults: DEFAULT_OPERATIONAL_DEPARTMENTS },
]

// Row-based editor for the Roster's department choices. Mutations save
// immediately (like the taxonomy editor). Renaming a department also reassigns
// every profile currently in it, so a rename actually MOVES people rather than
// just changing the list of choices.
function DepartmentsSection() {
  const supabase = createClient()
  const [userId, setUserId] = useState<string | null>(null)
  const [lists, setLists] = useState<Record<'academic' | 'operational', string[]>>({ academic: [], operational: [] })
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [group, setGroup] = useState<'academic' | 'operational'>('academic')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingIdx, setEditingIdx] = useState<number | null>(null)
  const [editValue, setEditValue] = useState('')
  const [newName, setNewName] = useState('')
  const [provBusy, setProvBusy] = useState(false)
  const [provResult, setProvResult] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    const [{ data: settings }, { data: profs }] = await Promise.all([
      supabase.from('app_settings').select('key, value'),
      supabase.from('profiles').select('department'),
    ])
    const map = settingsMap(settings)
    const parse = (v: string | undefined, defaults: readonly string[]) =>
      (v ?? '').trim() ? v!.split('\n').map((s) => s.trim()).filter(Boolean) : [...defaults]
    setLists({
      academic: parse(map['academic_departments'], DEFAULT_ACADEMIC_DEPARTMENTS),
      operational: parse(map['operational_departments'], DEFAULT_OPERATIONAL_DEPARTMENTS),
    })
    const tally: Record<string, number> = {}
    for (const p of profs ?? []) {
      const d = (p as { department: string | null }).department?.trim()
      if (d) tally[d] = (tally[d] ?? 0) + 1
    }
    setCounts(tally)
    setLoaded(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const current = DEPT_GROUPS.find((g) => g.key === group)!
  const items = lists[group]

  // Write the group's list back to app_settings. `extra` runs first (e.g. the
  // profile reassign on rename) and aborts the whole op on failure.
  const run = async (next: string[], extra?: () => Promise<string | null>) => {
    setBusy(true); setError(null)
    if (extra) {
      const pre = await extra()
      if (pre) { setError(pre); setBusy(false); return }
    }
    const { error: err } = await supabase.from('app_settings').upsert(
      { key: current.settingKey, value: normalizeList(next.join('\n')), updated_by: userId, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    )
    if (err) setError(err.message)
    await load()
    setBusy(false)
  }

  const addDept = async () => {
    const name = newName.trim()
    if (!name) return
    if (items.some((d) => d.toLowerCase() === name.toLowerCase())) { setError('That department is already in the list.'); return }
    setNewName('')
    await run([...items, name])
  }

  const removeDept = async (i: number) => {
    const name = items[i]
    const n = counts[name] ?? 0
    const msg = n > 0
      ? `${n} ${n === 1 ? 'person is' : 'people are'} assigned to “${name}”. Removing it from the list won’t change their department — it will still show in the Roster under “Other (in use)”. Remove from the choices anyway?`
      : `Remove “${name}” from the department choices?`
    if (!window.confirm(msg)) return
    await run(items.filter((_, idx) => idx !== i))
  }

  const move = async (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= items.length) return
    const next = [...items]
    ;[next[i], next[j]] = [next[j], next[i]]
    await run(next)
  }

  const saveRename = async (i: number) => {
    const old = items[i]
    const name = editValue.trim()
    setEditingIdx(null)
    if (!name || name === old) return
    if (items.some((d, idx) => idx !== i && d.toLowerCase() === name.toLowerCase())) { setError('Another department already has that name.'); return }
    const n = counts[old] ?? 0
    if (n > 0 && !window.confirm(`Rename “${old}” to “${name}” and move ${n} ${n === 1 ? 'person' : 'people'} to it?`)) return
    const next = items.map((d, idx) => (idx === i ? name : d))
    await run(next, async () => {
      // Reassign everyone in the old department before updating the choice list.
      const { error: e } = await supabase.from('profiles').update({ department: name }).eq('department', old).select('id')
      if (e) return `Reassigning people failed: ${e.message}`
      // Also rename it in anyone's additional departments.
      const { data: extra, error: e2 } = await supabase.from('profiles').select('id, additional_departments').contains('additional_departments', [old])
      if (e2) return `Reassigning additional departments failed: ${e2.message}`
      for (const p of (extra ?? []) as { id: string; additional_departments: string[] }[]) {
        const next = p.additional_departments.map((d) => (d === old ? name : d))
        const { error: e3 } = await supabase.from('profiles').update({ additional_departments: next }).eq('id', p.id)
        if (e3) return `Reassigning additional departments failed: ${e3.message}`
      }
      return null
    })
  }

  // Bulk-create a shared workspace for every department with 2+ people (summer
  // setup). The SECURITY DEFINER RPC dedupes and enforces admin itself.
  const provisionWorkspaces = async () => {
    if (!window.confirm('Create a shared workspace for every department with 2 or more people? Departments that already have one are left as-is, and one-person departments are skipped.')) return
    setProvBusy(true); setProvResult(null); setError(null)
    const { data, error: err } = await supabase.rpc('provision_department_workspaces', { min_members: 2 })
    if (err) { setError(err.message); setProvBusy(false); return }
    const r = (data ?? {}) as { created?: number; existed?: number; skipped_singletons?: number; created_names?: string[] }
    const parts = [
      `${r.created ?? 0} created`,
      (r.existed ?? 0) > 0 ? `${r.existed} already existed` : null,
      (r.skipped_singletons ?? 0) > 0 ? `${r.skipped_singletons} one-person ${r.skipped_singletons === 1 ? 'department' : 'departments'} skipped` : null,
    ].filter(Boolean)
    const names = r.created_names ?? []
    setProvResult(parts.join(' · ') + (names.length ? ` — ${names.join(', ')}` : ''))
    setProvBusy(false)
  }

  return (
    <div className="card p-6 space-y-5">
      <div>
        <h2 className="font-semibold text-gray-900 text-lg">Departments</h2>
        <p className="text-sm text-gray-500 mt-0.5">Department choices for the Roster. Renaming one moves everyone assigned to it.</p>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>
      )}

      <div className="flex gap-2">
        {DEPT_GROUPS.map((g) => (
          <button
            key={g.key}
            onClick={() => { setGroup(g.key); setEditingIdx(null); setNewName('') }}
            className={clsx('tab', group === g.key ? 'tab-active' : 'tab-inactive')}
          >
            {g.label}
          </button>
        ))}
      </div>

      {!loaded ? (
        <div className="h-32 animate-pulse bg-gray-100 rounded-lg" />
      ) : items.length === 0 ? (
        <p className="text-sm text-gray-400 py-4">No departments in this group yet — add one below.</p>
      ) : (
        <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden">
          {items.map((name, i) => {
            const n = counts[name] ?? 0
            return (
              <li key={`${name}-${i}`} className="flex items-center gap-2 px-3 py-2">
                <div className="flex flex-col shrink-0">
                  <button onClick={() => move(i, -1)} disabled={busy || i === 0} aria-label={`Move ${name} up`} className="text-gray-400 hover:text-navy-800 disabled:opacity-30 text-xs leading-none px-1">▲</button>
                  <button onClick={() => move(i, 1)} disabled={busy || i === items.length - 1} aria-label={`Move ${name} down`} className="text-gray-400 hover:text-navy-800 disabled:opacity-30 text-xs leading-none px-1">▼</button>
                </div>

                {editingIdx === i ? (
                  <input
                    className="input flex-1 py-1 text-sm"
                    value={editValue}
                    autoFocus
                    onChange={(e) => setEditValue(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveRename(i); if (e.key === 'Escape') setEditingIdx(null) }}
                  />
                ) : (
                  <span className="flex-1 text-sm text-gray-800 min-w-0 truncate">{name}</span>
                )}

                {n > 0 && editingIdx !== i && <span className="badge badge-gray text-[10px] shrink-0">{n} in use</span>}

                {editingIdx === i ? (
                  <>
                    <button onClick={() => saveRename(i)} disabled={busy} className="text-xs font-medium text-navy-800 hover:underline shrink-0">Save</button>
                    <button onClick={() => setEditingIdx(null)} className="text-xs font-medium text-gray-500 hover:underline shrink-0">Cancel</button>
                  </>
                ) : (
                  <>
                    <button onClick={() => { setEditingIdx(i); setEditValue(name) }} disabled={busy} className="text-xs font-medium text-navy-800 hover:underline shrink-0">Rename</button>
                    <button onClick={() => removeDept(i)} disabled={busy} className="text-xs font-medium text-red-600 hover:underline shrink-0">Remove</button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex gap-2">
        <input
          className="input flex-1"
          placeholder={`New ${current.label.toLowerCase()} department…`}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') addDept() }}
        />
        <button onClick={addDept} disabled={busy || !newName.trim()} className="btn-secondary shrink-0">+ Add department</button>
      </div>

      <div className="border-t border-gray-100 pt-4 space-y-2">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Department workspaces</h3>
          <p className="text-sm text-gray-500 mt-0.5">
            Create a shared collaborative space for each department with 2 or more people — membership stays in sync automatically. Everyone also gets a one-click &ldquo;Your department&rdquo; space from their dashboard, so this is mainly a one-shot after the summer roster import.
          </p>
        </div>
        {provResult && (
          <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-800 text-sm">{provResult}</div>
        )}
        <button onClick={provisionWorkspaces} disabled={provBusy} className="btn-secondary">
          {provBusy ? 'Provisioning…' : 'Provision department workspaces'}
        </button>
      </div>
    </div>
  )
}

// Manages the list of sites the weekly scraper pulls PD events from, and lets
// an admin run the import on demand. Mutations save immediately.
function EventSourcesSection() {
  const supabase = createClient()
  const [sources, setSources] = useState<EventSource[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [kind, setKind] = useState<'auto' | 'ics' | 'html' | 'pdguide'>('auto')

  const [running, setRunning] = useState(false)
  const [runSummary, setRunSummary] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    setUserId(user?.id ?? null)
    const { data, error: err } = await supabase.from('event_sources').select('*').order('created_at', { ascending: true })
    if (err) setError(err.message)
    else setSources((data ?? []) as EventSource[])
    setLoaded(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true); setError(null)
    const { error: err } = await fn()
    if (err) setError(err.message)
    await load()
    setBusy(false)
  }

  const addSource = async () => {
    const n = name.trim(); const u = url.trim()
    if (!n || !u) return
    if (!/^https?:\/\//i.test(u)) { setError('Enter a full URL starting with http:// or https://'); return }
    await run(() => supabase.from('event_sources').insert({ name: n, url: u, kind, added_by: userId }).select('id').single())
    setName(''); setUrl(''); setKind('auto')
  }

  const toggleActive = (s: EventSource) =>
    run(() => supabase.from('event_sources').update({ is_active: !s.is_active }).eq('id', s.id).select('id').single())

  const removeSource = async (s: EventSource) => {
    if (!window.confirm(`Remove “${s.name}” from the scrape list? Events it already imported stay on the calendar.`)) return
    await run(() => supabase.from('event_sources').delete().eq('id', s.id).select('id'))
  }

  const runNow = async () => {
    setRunning(true); setRunSummary(null); setError(null)
    try {
      const res = await fetch('/api/cron/scrape-events', { method: 'POST' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) { setError(body.error || 'Import failed.'); return }
      const added = (body.sources ?? []).reduce((n: number, s: { added: number }) => n + (s.added || 0), 0)
      const updated = (body.sources ?? []).reduce((n: number, s: { updated: number }) => n + (s.updated || 0), 0)
      setRunSummary(`Done — ${added} new event${added === 1 ? '' : 's'} added to the review queue, ${updated} updated.`)
      await load()
    } catch {
      setError('Import request failed.')
    } finally {
      setRunning(false)
    }
  }

  const statusColor: Record<string, string> = { ok: 'badge-green', error: 'badge-red', skipped: 'badge-yellow' }

  return (
    <div className="card p-6 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-gray-900 text-lg">Calendar event sources</h2>
          <p className="text-sm text-gray-500 mt-0.5 max-w-prose">
            Sites the calendar imports PD events from. The importer runs automatically every Monday at 2 AM; new events land in the review queue on the Calendar page for an admin to approve.
          </p>
        </div>
        <button onClick={runNow} disabled={running || busy} className="btn-secondary text-sm shrink-0">
          {running ? 'Importing…' : 'Run import now'}
        </button>
      </div>

      {runSummary && <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">{runSummary}</div>}
      {error && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}

      {!loaded ? (
        <div className="h-24 animate-pulse bg-gray-100 rounded-lg" />
      ) : sources.length === 0 ? (
        <p className="text-sm text-gray-400 py-2">No sources yet — add one below.</p>
      ) : (
        <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden">
          {sources.map((s) => (
            <li key={s.id} className={clsx('px-3 py-2.5', !s.is_active && 'opacity-50 bg-gray-50')}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm text-gray-900 truncate">{s.name}</span>
                    <span className="badge badge-gray text-[10px] shrink-0 uppercase">{s.kind}</span>
                    {s.last_status && <span className={clsx('badge text-[10px] shrink-0', statusColor[s.last_status] ?? 'badge-gray')}>{s.last_status}</span>}
                  </div>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-xs text-navy-700 hover:underline truncate block">{s.url}</a>
                  {(s.last_run_at || s.last_error) && (
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      {s.last_run_at ? `Last run ${new Date(s.last_run_at).toLocaleString()} · ${s.last_count ?? 0} found` : ''}
                      {s.last_error ? ` · ${s.last_error}` : ''}
                    </p>
                  )}
                </div>
                <button onClick={() => toggleActive(s)} disabled={busy} className="text-xs font-medium text-navy-800 hover:underline shrink-0">
                  {s.is_active ? 'Pause' : 'Resume'}
                </button>
                <button onClick={() => removeSource(s)} disabled={busy} className="text-xs font-medium text-red-600 hover:underline shrink-0">Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Add source */}
      <div className="border-t border-gray-100 pt-4 space-y-3">
        <p className="text-sm font-medium text-gray-800">Add a source</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="label">Name</label>
            <input className="input" placeholder="e.g. NYSAIS events" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Type</label>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as 'auto' | 'ics' | 'html' | 'pdguide')}>
              <option value="auto">Auto-detect</option>
              <option value="ics">Calendar feed (.ics)</option>
              <option value="html">Web page (AI extraction)</option>
              <option value="pdguide">PD Guide directory (links to host sites)</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label">URL</label>
          <input className="input" placeholder="https://… (an .ics feed is most reliable)" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addSource() }} />
        </div>
        <button onClick={addSource} disabled={busy || !name.trim() || !url.trim()} className="btn-secondary">+ Add source</button>
      </div>
    </div>
  )
}

export default function AdminSettingsPage() {
  const supabase = createClient()
  const [loading, setLoading] = useState(true)
  const [role, setRole] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [tab, setTab] = useTabParam(SETTINGS_TABS, 'funding')

  // Form state — fund policy
  const [allotment, setAllotment] = useState(String(FALLBACK_FUND_CONFIG.defaultAllotment))
  const [staffStart, setStaffStart] = useState(FALLBACK_FUND_CONFIG.staffYearStart)
  const [facultyStart, setFacultyStart] = useState(FALLBACK_FUND_CONFIG.facultyYearStart)

  // Form state — configurable fund sources & cost categories
  const [personalLabel, setPersonalLabel] = useState(DEFAULT_PERSONAL_SOURCE_LABEL)
  const [offSources, setOffSources] = useState(DEFAULT_OFF_ALLOTMENT_SOURCES.join('\n'))
  const [costCategories, setCostCategories] = useState(costCategoryOptions([]).map((o) => o.label).join('\n'))

  // Form state — other platform settings
  const [hoursTarget, setHoursTarget] = useState(String(DEFAULT_PD_HOURS_TARGET))
  const [threshold, setThreshold] = useState('')
  const [allowOverBalance, setAllowOverBalance] = useState(true)
  const [moderation, setModeration] = useState(false)
  const [wsPolicy, setWsPolicy] = useState<'supervisors' | 'everyone'>('supervisors')

  const load = useCallback(async () => {
    setLoading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      return
    }
    setUserId(user.id)

    const [{ data: profile }, { data: settings }] = await Promise.all([
      supabase.from('profiles').select('role').eq('id', user.id).single(),
      supabase.from('app_settings').select('key, value'),
    ])
    setRole(profile?.role ?? 'staff')

    const cfg = parseFundSettings(settings)
    setAllotment(String(cfg.defaultAllotment))
    setStaffStart(cfg.staffYearStart)
    setFacultyStart(cfg.facultyYearStart)

    const map = settingsMap(settings)
    const target = Number(map['pd_hours_target'])
    setHoursTarget(String(Number.isFinite(target) && target > 0 ? target : DEFAULT_PD_HOURS_TARGET))
    setThreshold((map['funding_admin_threshold'] ?? '').trim())
    setPersonalLabel((map['pd_personal_source_label'] ?? '').trim() || DEFAULT_PERSONAL_SOURCE_LABEL)
    setOffSources((map['pd_fund_sources'] ?? '').trim() || DEFAULT_OFF_ALLOTMENT_SOURCES.join('\n'))
    setCostCategories((map['pd_cost_categories'] ?? '').trim() || costCategoryOptions([]).map((o) => o.label).join('\n'))
    setAllowOverBalance((map['allow_over_balance_requests'] ?? 'true') !== 'false')
    setModeration((map['resource_moderation'] ?? 'off') === 'on')
    setWsPolicy(map['workspace_creation_policy'] === 'everyone' ? 'everyone' : 'supervisors')

    setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { load() }, [load])

  // Live preview config built from the current form values.
  const previewCfg: FundConfig = {
    defaultAllotment: Number(allotment) || FALLBACK_FUND_CONFIG.defaultAllotment,
    staffYearStart: staffStart,
    facultyYearStart: facultyStart,
  }
  const staffRange = fundYearRange('staff', previewCfg)
  const facultyRange = fundYearRange('faculty', previewCfg)

  const mmdd = (v: { month: number; day: number }) =>
    `${String(v.month + 1).padStart(2, '0')}-${String(v.day).padStart(2, '0')}`

  const touch = () => { setSaved(false); setDirty(true) }

  const discard = () => { setSaved(false); setSaveError(null); setDirty(false); load() }

  const handleSave = async () => {
    setSaving(true)
    setSaveError(null)
    setSaved(false)

    const amount = Number(allotment)
    if (!Number.isFinite(amount) || amount <= 0) {
      setSaveError('Default annual allotment must be a positive number.')
      setSaving(false)
      return
    }

    const target = Number(hoursTarget)
    if (!Number.isFinite(target) || target <= 0) {
      setSaveError('Annual PD hours target must be a positive number.')
      setSaving(false)
      return
    }

    const thresholdRaw = threshold.trim()
    if (thresholdRaw !== '') {
      const t = Number(thresholdRaw)
      if (!Number.isFinite(t) || t <= 0) {
        setSaveError('Admin approval threshold must be a positive number, or blank to disable.')
        setSaving(false)
        return
      }
    }

    const now = new Date().toISOString()
    const rows = [
      { key: 'default_pd_allotment', value: String(amount), updated_by: userId, updated_at: now },
      { key: 'staff_fund_year_start', value: mmdd(staffStart), updated_by: userId, updated_at: now },
      { key: 'faculty_fund_year_start', value: mmdd(facultyStart), updated_by: userId, updated_at: now },
      { key: 'pd_hours_target', value: String(target), updated_by: userId, updated_at: now },
      { key: 'funding_admin_threshold', value: thresholdRaw === '' ? '' : String(Number(thresholdRaw)), updated_by: userId, updated_at: now },
      { key: 'pd_personal_source_label', value: personalLabel.trim() || DEFAULT_PERSONAL_SOURCE_LABEL, updated_by: userId, updated_at: now },
      { key: 'pd_fund_sources', value: offSources.split('\n').map((s) => s.trim()).filter(Boolean).join('\n'), updated_by: userId, updated_at: now },
      { key: 'pd_cost_categories', value: costCategories.split('\n').map((s) => s.trim()).filter(Boolean).join('\n'), updated_by: userId, updated_at: now },
      { key: 'allow_over_balance_requests', value: allowOverBalance ? 'true' : 'false', updated_by: userId, updated_at: now },
      { key: 'resource_moderation', value: moderation ? 'on' : 'off', updated_by: userId, updated_at: now },
      { key: 'workspace_creation_policy', value: wsPolicy, updated_by: userId, updated_at: now },
    ]

    const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' })
    if (error) {
      setSaveError(`Save failed: ${error.message}`)
    } else {
      setSaved(true)
      setDirty(false)
    }
    setSaving(false)
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="card h-64 animate-pulse bg-gray-100" />
      </div>
    )
  }

  if (role !== 'admin') {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="card p-10 text-center">
          <p className="text-gray-600 font-medium">Admins only</p>
          <p className="text-sm text-gray-400 mt-1">
            School-wide settings can only be changed by administrators.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-24">
      {saveError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {saveError}
        </div>
      )}
      {saved && (
        <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
          Saved — these values now apply across the platform.
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-200">
        {([['funding', 'PD & Funding'], ['library', 'Library & Workspaces'], ['taxonomy', 'Departments & Tags'], ['calendar', 'Calendar'], ['forms', 'Forms']] as [SettingsTab, string][]).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={clsx('tab', tab === k ? 'tab-active' : 'tab-inactive')}>{label}</button>
        ))}
      </div>

      {/* ══ PD & Funding ═══════════════════════════════════════ */}
      {tab === 'funding' && (
      <div className="space-y-6">
      {/* ── PD fund policy ─────────────────────────────────────── */}
      <div className="card p-6 space-y-5">
        <div>
          <h2 className="font-semibold text-gray-900 text-lg">PD fund policy</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Controls the annual PD fund amount and when each group&apos;s fund year resets.
          </p>
        </div>

        <div>
          <label className="label">Default annual allotment ($)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            className="input"
            value={allotment}
            onChange={(e) => { setAllotment(e.target.value); touch() }}
          />
          <p className="text-xs text-gray-400 mt-1">
            Individuals can be given a different amount from their profile in the Roster.
          </p>
        </div>

        <DateField
          label="Staff fund year starts"
          month={staffStart.month}
          day={staffStart.day}
          onChange={(month, day) => { setStaffStart({ month, day }); touch() }}
          preview={`Current staff fund year: ${fmtDate(staffRange.start)} – ${fmtDate(inclusiveEnd(staffRange.end))}`}
        />

        <DateField
          label="Faculty fund year starts"
          month={facultyStart.month}
          day={facultyStart.day}
          onChange={(month, day) => { setFacultyStart({ month, day }); touch() }}
          preview={`Current faculty fund year: ${fmtDate(facultyRange.start)} – ${fmtDate(inclusiveEnd(facultyRange.end))}`}
        />

        <div className="pt-1">
          <p className="text-sm text-gray-600">
            Effective allotment preview: {formatUSD(previewCfg.defaultAllotment)} per person per fund year.
          </p>
        </div>
      </div>

      {/* ── PD hours ───────────────────────────────────────────── */}
      <div className="card p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900 text-lg">PD hours</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            The annual professional development hours goal for faculty and staff.
          </p>
        </div>
        <div>
          <label className="label">Annual PD hours target</label>
          <input
            type="number"
            step="1"
            min="1"
            className="input"
            value={hoursTarget}
            onChange={(e) => { setHoursTarget(e.target.value); touch() }}
          />
          <p className="text-xs text-gray-400 mt-1">Shown as the goal on dashboards and reports.</p>
        </div>
      </div>

      {/* ── Funding rules ──────────────────────────────────────── */}
      <div className="card p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900 text-lg">Funding rules</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Guardrails for PD funding requests and approvals.
          </p>
        </div>
        <div>
          <label className="label">Requests above this amount require admin approval ($)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            className="input"
            placeholder="Leave blank to disable"
            value={threshold}
            onChange={(e) => { setThreshold(e.target.value); touch() }}
          />
          <p className="text-xs text-gray-400 mt-1">
            Above this, only admins can approve. Blank = no threshold.
          </p>
        </div>
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={allowOverBalance}
            onChange={(e) => { setAllowOverBalance(e.target.checked); touch() }}
            className="w-4 h-4 mt-0.5 rounded border-gray-300 text-navy-900 focus:ring-navy-500"
          />
          <span>
            <span className="text-sm font-medium text-gray-700 block">
              Allow requests that exceed a person&apos;s remaining balance
            </span>
            <span className="text-xs text-gray-400">
              When off, the request form blocks amounts above the requester&apos;s remaining funds.
            </span>
          </span>
        </label>
      </div>

      {/* ── Fund sources & cost categories ─────────────────────── */}
      <div className="card p-6 space-y-5">
        <div>
          <h2 className="font-semibold text-gray-900 text-lg">Fund sources &amp; cost categories</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            The dropdowns used when recording a PD cost. Only the personal allotment draws from a person&apos;s fund; every other source is recorded but off-allotment.
          </p>
        </div>
        <div>
          <label className="label">Personal allotment — label</label>
          <input
            className="input"
            value={personalLabel}
            onChange={(e) => { setPersonalLabel(e.target.value); touch() }}
          />
          <p className="text-xs text-gray-400 mt-1">The one source that draws from the allotment. You can rename it, but it&apos;s always present.</p>
        </div>
        <div>
          <label className="label">Other fund sources (paid elsewhere)</label>
          <textarea
            className="input"
            rows={5}
            value={offSources}
            onChange={(e) => { setOffSources(e.target.value); touch() }}
          />
          <p className="text-xs text-gray-400 mt-1">One per line. These count as PD but never reduce the allotment.</p>
        </div>
        <div>
          <label className="label">Cost categories</label>
          <textarea
            className="input"
            rows={6}
            value={costCategories}
            onChange={(e) => { setCostCategories(e.target.value); touch() }}
          />
          <p className="text-xs text-gray-400 mt-1">One per line (e.g. Per-diem, Registration, Lodging).</p>
        </div>
      </div>
      </div>
      )}

      {/* ══ Library & Workspaces ═══════════════════════════════ */}
      {tab === 'library' && (
      <div className="space-y-6">
      {/* ── Resource library ───────────────────────────────────── */}
      <div className="card p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900 text-lg">Resource library</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Moderation for community-submitted resources.
          </p>
        </div>
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={moderation}
            onChange={(e) => { setModeration(e.target.checked); touch() }}
            className="w-4 h-4 mt-0.5 rounded border-gray-300 text-navy-900 focus:ring-navy-500"
          />
          <span>
            <span className="text-sm font-medium text-gray-700 block">
              New resource submissions require admin approval
            </span>
            <span className="text-xs text-gray-400">
              Pending submissions appear under Funding Approvals → Resources (admins).
            </span>
          </span>
        </label>
      </div>

      {/* ── Workspaces ─────────────────────────────────────────── */}
      <div className="card p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-gray-900 text-lg">Workspaces</h2>
          <p className="text-sm text-gray-500 mt-0.5">Who can create workspaces?</p>
        </div>
        <div className="space-y-2">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="radio"
              name="ws-policy"
              checked={wsPolicy === 'supervisors'}
              onChange={() => { setWsPolicy('supervisors'); touch() }}
              className="w-4 h-4 mt-0.5 border-gray-300 text-navy-900 focus:ring-navy-500"
            />
            <span className="text-sm text-gray-700">
              Supervisors and admins (plus individuals granted permission)
            </span>
          </label>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="radio"
              name="ws-policy"
              checked={wsPolicy === 'everyone'}
              onChange={() => { setWsPolicy('everyone'); touch() }}
              className="w-4 h-4 mt-0.5 border-gray-300 text-navy-900 focus:ring-navy-500"
            />
            <span className="text-sm text-gray-700">All faculty and staff</span>
          </label>
        </div>
      </div>
      </div>
      )}

      {/* ══ Departments & Tags ═════════════════════════════════ */}
      {tab === 'taxonomy' && (
      <div className="space-y-6">
      <p className="text-xs text-gray-400">Changes on this tab save automatically as you make them.</p>
      {/* ── Departments (row editor, rename-with-reassign) ─────── */}
      <DepartmentsSection />
      {/* ── Student Support track mapping (saves immediately) ──── */}
      <StudentSupportSection />
      {/* ── Tags & taxonomy (mutations apply immediately) ─────── */}
      <TaxonomySection />
      </div>
      )}

      {/* ══ Calendar ═══════════════════════════════════════════ */}
      {tab === 'calendar' && (
        <div className="space-y-6">
          <EventSourcesSection />
        </div>
      )}

      {/* ══ Forms ══════════════════════════════════════════════ */}
      {tab === 'forms' && (
        <div className="space-y-6">
          <FormsSection />
        </div>
      )}

      {/* Sticky unsaved-changes bar — governs the form settings above
          (taxonomy tags save on their own). */}
      {dirty && (
        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-gray-200 bg-white/95 backdrop-blur px-4 py-3 shadow-[0_-2px_8px_rgba(0,0,0,0.06)]">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <p className="text-sm text-gray-600">You have unsaved changes.</p>
            <div className="flex items-center gap-2">
              <button onClick={discard} disabled={saving} className="btn-ghost text-sm">Discard</button>
              <button onClick={handleSave} disabled={saving} className="btn-primary text-sm">{saving ? 'Saving…' : 'Save changes'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
