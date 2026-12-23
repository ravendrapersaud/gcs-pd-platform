'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { Cohort, CohortSession, CohortTask } from '@/lib/types'
import {
  activeCohortsSorted, checklistProgress, cohortShortName, nextSession, formatSessionDate,
} from '@/lib/cohorts'

// Compact cohort tiles on the dashboard home — one square per active cohort the
// viewer belongs to (e.g. NEC26 and Associate Teachers), side by side, each with
// the next session and checklist progress, linking to that cohort's home.
// Renders nothing for people in no cohort, so the normal dashboard is unchanged.
export default function CohortHero() {
  const supabase = createClient()
  const [cohorts, setCohorts] = useState<Cohort[]>([])
  const [tasks, setTasks] = useState<CohortTask[]>([])
  const [doneIds, setDoneIds] = useState<string[]>([])
  const [sessions, setSessions] = useState<CohortSession[]>([])
  const [ready, setReady] = useState(false)

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setReady(true); return }

    const { data: mine } = await supabase
      .from('cohort_members')
      .select('cohort:cohorts(*)')
      .eq('user_id', user.id)
    const active = activeCohortsSorted((mine ?? []).map((r) => (r as unknown as { cohort: Cohort }).cohort))
    if (active.length === 0) { setReady(true); return }
    setCohorts(active)

    const ids = active.map((c) => c.id)
    const [{ data: tsk }, { data: comp }, { data: sess }] = await Promise.all([
      supabase.from('cohort_tasks').select('id, cohort_id').in('cohort_id', ids),
      supabase.from('cohort_task_completions').select('task_id').eq('user_id', user.id),
      supabase.from('cohort_sessions').select('*').in('cohort_id', ids),
    ])
    setTasks((tsk ?? []) as CohortTask[])
    setDoneIds(((comp ?? []) as { task_id: string }[]).map((c) => c.task_id))
    setSessions((sess ?? []) as CohortSession[])
    setReady(true)
  }, [])
  useEffect(() => { load() }, [load])

  if (!ready || cohorts.length === 0) return null

  return (
    <div className="flex flex-wrap gap-3" aria-label="Your cohorts">
      {cohorts.map((cohort) => {
        const prog = checklistProgress(tasks.filter((t) => t.cohort_id === cohort.id), doneIds)
        const next = nextSession(sessions.filter((s) => s.cohort_id === cohort.id))
        return (
          <Link
            key={cohort.id}
            href={`/dashboard/cohort?id=${cohort.id}`}
            title={cohort.name}
            className="w-44 h-44 rounded-xl bg-gradient-to-br from-navy-900 to-navy-800 p-3.5 flex flex-col text-white shadow-sm hover:shadow-md hover:-translate-y-0.5 transition"
          >
            <p className="text-navy-200 text-[10px] font-semibold uppercase tracking-widest truncate">{cohortShortName(cohort)}</p>
            <p className="font-display font-bold text-[15px] leading-snug mt-0.5 line-clamp-2">{cohort.name}</p>
            <p className="text-navy-200 text-xs mt-1.5 leading-snug line-clamp-2">
              {next
                ? <>Next: <span className="text-white">{next.title}</span> · {formatSessionDate(next.session_date)}</>
                : 'Your cohort home'}
            </p>
            <div className="mt-auto">
              <div className="flex items-center justify-between text-[11px] text-navy-100 mb-1">
                <span>{prog.done}/{prog.total} checklist</span>
                <span className="font-semibold text-white">{prog.pct}%</span>
              </div>
              <div className="w-full bg-white/15 rounded-full h-1.5">
                <div className="h-1.5 rounded-full bg-grace-green" style={{ width: `${prog.pct}%` }} />
              </div>
            </div>
          </Link>
        )
      })}
    </div>
  )
}
