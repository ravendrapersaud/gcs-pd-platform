'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { Cohort, CohortSession, CohortTask } from '@/lib/types'
import {
  activeCohortsSorted, checklistProgress, cohortShortName, nextSession, formatSessionDate, formatTimeRange,
} from '@/lib/cohorts'

// Prominent cohort banners on the dashboard home — one per active cohort the
// viewer belongs to (e.g. NEC26 and Associate Teachers), each with checklist
// progress + next session, linking to that cohort's home. Renders nothing for
// people in no cohort, so the normal dashboard is unchanged.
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
    <div className="space-y-4">
      {cohorts.map((cohort) => {
        const prog = checklistProgress(tasks.filter((t) => t.cohort_id === cohort.id), doneIds)
        const next = nextSession(sessions.filter((s) => s.cohort_id === cohort.id))
        return (
          <Link
            key={cohort.id}
            href={`/dashboard/cohort?id=${cohort.id}`}
            className="block card p-0 overflow-hidden hover:shadow-md transition-shadow"
          >
            <div className="bg-gradient-to-r from-navy-900 to-navy-800 px-5 py-4 sm:flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-navy-200 text-[11px] font-semibold uppercase tracking-widest">{cohortShortName(cohort)}</p>
                <h2 className="font-display font-bold text-white text-lg truncate">{cohort.name}</h2>
                <p className="text-navy-200 text-sm mt-0.5">
                  {next
                    ? <>Next: <span className="text-white">{next.title}</span> · {formatSessionDate(next.session_date)}{formatTimeRange(next.start_time, next.end_time) && ` · ${formatTimeRange(next.start_time, next.end_time)}`}</>
                    : 'Your cohort home'}
                </p>
              </div>
              <div className="mt-3 sm:mt-0 shrink-0 sm:text-right">
                <div className="flex items-center gap-2 sm:justify-end">
                  <div className="w-28 bg-white/15 rounded-full h-2">
                    <div className="h-2 rounded-full bg-grace-green" style={{ width: `${prog.pct}%` }} />
                  </div>
                  <span className="text-white text-sm font-medium">{prog.pct}%</span>
                </div>
                <span className="text-navy-100 text-xs">{prog.done}/{prog.total} checklist · Open →</span>
              </div>
            </div>
          </Link>
        )
      })}
    </div>
  )
}
