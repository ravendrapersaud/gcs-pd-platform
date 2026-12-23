'use client'

import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { Profile, Workspace } from '@/lib/types'
import { DIVISIONS, EMPLOYEE_TYPES } from '@/lib/taxonomy'
import { workspaceCreationPolicy } from '@/lib/appSettings'
import { CATEGORY_MAP, WORKSPACE_CATEGORIES, categoryOf, type WorkspaceCategory } from '@/lib/workspaceCategories'

function RuleBadges({ ws }: { ws: Workspace }) {
  const hasRules = ws.rule_division || ws.rule_department || ws.rule_employee_type
  if (!hasRules) return <span className="badge badge-gray">Manual membership</span>
  return (
    <>
      {ws.rule_division && <span className="badge badge-navy">{ws.rule_division}</span>}
      {ws.rule_department && <span className="badge badge-gray">{ws.rule_department}</span>}
      {ws.rule_employee_type && (
        <span className="badge badge-gray capitalize">{ws.rule_employee_type}</span>
      )}
    </>
  )
}

// The group list behind /dashboard/workspaces (all groups) and the per-category
// pages (/dashboard/departments, /support-groups, /admin-teams, /divisions).
export default function WorkspacesBrowser({ category }: { category?: WorkspaceCategory }) {
  const cat = category ? CATEGORY_MAP[category] : null
  const supabase = createClient()
  const router = useRouter()

  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [myIds, setMyIds] = useState<Set<string>>(new Set())
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [joiningId, setJoiningId] = useState<string | null>(null)
  const [creationPolicy, setCreationPolicy] = useState<'supervisors' | 'everyone'>('supervisors')

  // Create form
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    name: '',
    description: '',
    is_committee: false,
    category: (category ?? '') as WorkspaceCategory | '',
    rule_division: '',
    rule_department: '',
    rule_employee_type: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const [{ data: prof, error: profErr }, { data: wss, error: wsErr }, { data: members, error: memErr }, { data: settings }] =
      await Promise.all([
        supabase.from('profiles').select('*').eq('id', user.id).single(),
        supabase.from('workspaces').select('*').order('name'),
        supabase.from('workspace_members').select('workspace_id, user_id'),
        supabase.from('app_settings').select('key, value'),
      ])

    setCreationPolicy(workspaceCreationPolicy(settings))

    const firstErr = profErr ?? wsErr ?? memErr
    if (firstErr) setError(`Failed to load workspaces: ${firstErr.message}`)

    const counts: Record<string, number> = {}
    const mine = new Set<string>()
    for (const m of members ?? []) {
      counts[m.workspace_id] = (counts[m.workspace_id] ?? 0) + 1
      if (m.user_id === user.id) mine.add(m.workspace_id)
    }

    setProfile((prof ?? null) as Profile | null)
    setWorkspaces(
      ((wss ?? []) as Workspace[]).map((w) => ({ ...w, member_count: counts[w.id] ?? 0 }))
    )
    setMyIds(mine)
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const canCreate =
    creationPolicy === 'everyone' ||
    profile?.role === 'supervisor' || profile?.role === 'admin' || profile?.can_create_workspaces

  const handleCreate = async () => {
    if (!profile) return
    if (!form.name.trim()) {
      setError('A name is required.')
      return
    }
    setSaving(true)
    setError(null)
    setNotice(null)

    const { data: ws, error: insErr } = await supabase
      .from('workspaces')
      .insert({
        name: form.name.trim(),
        description: form.description.trim() || null,
        kind: form.is_committee ? 'committee' : 'team',
        category: form.category || null,
        rule_division: form.rule_division || null,
        rule_department: form.rule_department.trim() || null,
        rule_employee_type: form.rule_employee_type || null,
        created_by: profile.id,
      })
      .select()
      .single()

    if (insErr || !ws) {
      setError(`Could not create workspace: ${insErr?.message ?? 'no row returned'}`)
      setSaving(false)
      return
    }

    // Add the creator as a manager member.
    const { error: memErr } = await supabase.from('workspace_members').insert({
      workspace_id: ws.id,
      user_id: profile.id,
      is_manager: true,
      added_via: 'manual',
    })
    if (memErr) {
      setError(`Workspace created, but adding you as manager failed: ${memErr.message}`)
    }

    // Auto-populate rule-based members.
    const { data: added, error: syncErr } = await supabase.rpc('sync_workspace_members', {
      ws_id: ws.id,
    })
    if (syncErr) {
      setError(`Workspace created, but member sync failed: ${syncErr.message}`)
    } else {
      setNotice(
        `"${ws.name}" created — ${added ?? 0} member${added === 1 ? '' : 's'} auto-added by rules.`
      )
    }

    setForm({ name: '', description: '', is_committee: false, category: category ?? '', rule_division: '', rule_department: '', rule_employee_type: '' })
    setShowForm(false)
    setSaving(false)
    load()
  }

  const handleJoin = async (wsId: string) => {
    if (!profile) return
    setJoiningId(wsId)
    setError(null)
    const { error: joinErr } = await supabase.from('workspace_members').insert({
      workspace_id: wsId,
      user_id: profile.id,
      is_manager: false,
      added_via: 'manual',
    })
    if (joinErr) {
      setError(`Could not join workspace: ${joinErr.message}`)
      setJoiningId(null)
      return
    }
    setJoiningId(null)
    load()
  }

  // On a category page, only that category; on the all-groups page, everything.
  const shown = category ? workspaces.filter((w) => categoryOf(w) === category) : workspaces
  const myWorkspaces = shown.filter((w) => myIds.has(w.id))
  const otherWorkspaces = shown.filter((w) => !myIds.has(w.id))
  const noun = cat ? cat.plural : 'groups'

  const WorkspaceCard = ({ ws, joined }: { ws: Workspace; joined: boolean }) => (
    <div
      className="card p-5 hover:shadow-md transition-shadow cursor-pointer flex flex-col gap-3"
      onClick={() => router.push(`/dashboard/workspaces/${ws.id}`)}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-display font-bold text-navy-900">{ws.name}</h3>
          {ws.kind === 'committee' && <span className="badge badge-navy text-[10px] mt-1 inline-block">Committee</span>}
          {!category && categoryOf(ws) && (
            <span className="badge badge-gray text-[10px] mt-1 inline-block">{CATEGORY_MAP[categoryOf(ws)!].label}</span>
          )}
        </div>
        <span className="text-xs text-gray-400 whitespace-nowrap shrink-0">
          {ws.member_count} member{ws.member_count === 1 ? '' : 's'}
        </span>
      </div>
      {ws.description && (
        <p className="text-sm text-gray-600 line-clamp-2">{ws.description}</p>
      )}
      <div className="flex flex-wrap gap-1.5 mt-auto">
        <RuleBadges ws={ws} />
      </div>
      {!joined && (
        <button
          onClick={(e) => {
            e.stopPropagation()
            handleJoin(ws.id)
          }}
          disabled={joiningId === ws.id}
          className="btn-secondary text-sm self-start"
        >
          {joiningId === ws.id ? 'Joining…' : 'Join'}
        </button>
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">
          {notice}
        </div>
      )}

      {/* Private check-in callback — a POINTER, not a group workspace. The running check-in
          (check-in notes, follow-ups, linked docs) lives on the portfolio, scoped
          to the person + their supervisor(s) + admins; its content is never copied
          into a browsable workspace row. */}
      <Link
        href="/dashboard/portfolio/me#one-on-one"
        className="block card p-5 border-l-4 border-navy-700 hover:shadow-md transition-shadow"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display font-bold text-navy-900">Your check-ins</h3>
              <span className="badge badge-gray text-[10px]">Private</span>
            </div>
            <p className="text-sm text-gray-600 mt-1">
              Your running check-in notes, follow-ups, and linked docs with your supervisor — private to you,
              your supervisor(s), and admins. It lives on your portfolio, not in a shared workspace.
            </p>
          </div>
          <span className="text-navy-700 text-sm font-medium shrink-0 mt-1">Open →</span>
        </div>
      </Link>

      {/* Header actions */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">
          {cat ? cat.blurb : 'Group spaces for departments and teams — share resources and post meeting notes.'}
        </p>
        {canCreate && (
          <button onClick={() => setShowForm(!showForm)} className="btn-primary text-sm">
            {showForm ? 'Cancel' : `+ New ${cat ? cat.label : 'Group'}`}
          </button>
        )}
      </div>

      {/* Inline create form */}
      {showForm && canCreate && (
        <div className="card p-5 space-y-4">
          <h2 className="font-bold text-gray-900">New {cat ? cat.label : 'Group'}</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="label">Name</label>
              <input
                className="input"
                placeholder="e.g. MS Math"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Description</label>
              <textarea
                className="input"
                rows={2}
                placeholder="What is this space for?"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Category</label>
              <select
                className="input"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as WorkspaceCategory | '' })}
              >
                <option value="">None (project team or other group)</option>
                {WORKSPACE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={form.is_committee} onChange={(e) => setForm({ ...form, is_committee: e.target.checked })} />
                This is a <span className="font-medium">committee</span>
              </label>
              <p className="text-xs text-gray-400 mt-1">Committee members see it on their portfolio under Service &amp; Community. The manager is the chair.</p>
            </div>
            <div>
              <label className="label">Auto-add by Division</label>
              <select
                className="input"
                value={form.rule_division}
                onChange={(e) => setForm({ ...form, rule_division: e.target.value })}
              >
                <option value="">No rule</option>
                {DIVISIONS.map((d) => (
                  <option key={d.code} value={d.name}>{d.name}</option>
                ))}
                <option value="All School">All School</option>
              </select>
            </div>
            <div>
              <label className="label">Auto-add by Department</label>
              <input
                className="input"
                placeholder="e.g. Mathematics"
                value={form.rule_department}
                onChange={(e) => setForm({ ...form, rule_department: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Auto-add by Employee Type</label>
              <select
                className="input"
                value={form.rule_employee_type}
                onChange={(e) => setForm({ ...form, rule_employee_type: e.target.value })}
              >
                <option value="">No rule</option>
                {EMPLOYEE_TYPES.map((t) => (
                  <option key={t} value={t} className="capitalize">{t}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs text-gray-400">
            Members matching all of the rules you set are added automatically. Leave all rules
            blank for a manual-membership space. You can always add or remove people later.
          </p>
          <div className="flex justify-end gap-3">
            <button onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
            <button onClick={handleCreate} disabled={saving} className="btn-primary">
              {saving ? 'Creating…' : `Create ${cat ? cat.label : 'Group'}`}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="card h-40 animate-pulse bg-gray-100" />
          ))}
        </div>
      ) : (
        <>
          {/* My workspaces */}
          <section className="space-y-3">
            <h2 className="font-display font-bold text-navy-900 text-lg">My {noun}</h2>
            {myWorkspaces.length === 0 ? (
              <p className="text-sm text-gray-400">
                You&apos;re not in any {noun.toLowerCase()} yet — browse below and join one.
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {myWorkspaces.map((ws) => (
                  <WorkspaceCard key={ws.id} ws={ws} joined />
                ))}
              </div>
            )}
          </section>

          {/* All workspaces */}
          <section className="space-y-3">
            <h2 className="font-display font-bold text-navy-900 text-lg">{cat ? `All ${noun}` : 'All groups'}</h2>
            {otherWorkspaces.length === 0 ? (
              <p className="text-sm text-gray-400">No other {noun.toLowerCase()} to browse.</p>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {otherWorkspaces.map((ws) => (
                  <WorkspaceCard key={ws.id} ws={ws} joined={false} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
