'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { Cohort, Profile, Workspace } from '@/lib/types'
import { categoryOf, type WorkspaceCategory } from '@/lib/workspaceCategories'
import { activeCohortsSorted, cohortShortName } from '@/lib/cohorts'
import { roleSelfLabel } from '@/lib/roles'
import clsx from 'clsx'

interface NavItem {
  href: string
  label: string
  icon: React.ReactNode
  minRole?: 'supervisor' | 'admin'
  // Departments (case-insensitive) that also get this item, regardless of role.
  extraDepartments?: string[]
  // Shown only to cohort members / cohort managers / fund managers, or to
  // members of at least one group in a category (so each person's sidebar
  // lists only the kinds of groups they're actually in).
  requires?: 'cohortMember' | 'cohortManager' | 'fundManager' | `group:${WorkspaceCategory}`
  // Other paths that also highlight this item.
  alsoActive?: string[]
}

interface NavSection {
  label: string
  items: NavItem[]
  minRole?: 'supervisor' | 'admin'
}

const IconDashboard = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </svg>
)

const IconLibrary = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
  </svg>
)

const IconGoals = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
)

const IconProjects = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h10.5" />
  </svg>
)

const IconPD = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
  </svg>
)

const IconCalendar = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5m-9-6h.008v.008H12v-.008zM12 15h.008v.008H12V15zm0 2.25h.008v.008H12v-.008zM9.75 15h.008v.008H9.75V15zm0 2.25h.008v.008H9.75v-.008zM7.5 15h.008v.008H7.5V15zm0 2.25h.008v.008H7.5v-.008zm6.75-4.5h.008v.008h-.008v-.008zm0 2.25h.008v.008h-.008V15zm0 2.25h.008v.008h-.008v-.008zm2.25-4.5h.008v.008H16.5v-.008zm0 2.25h.008v.008H16.5V15z" />
  </svg>
)

const IconWorkspaces = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
  </svg>
)

const IconShoutout = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 110-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.51l-.657.38c-.551.32-1.26.118-1.527-.46a20.845 20.845 0 01-1.44-4.282m3.102.069a18.03 18.03 0 01-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 018.835 2.535M10.34 6.66a23.847 23.847 0 008.835-2.535m0 0A23.74 23.74 0 0018.795 3m.38 1.125a23.91 23.91 0 011.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 001.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 010 3.46" />
  </svg>
)

const IconObservations = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
)

const IconFramework = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
  </svg>
)

const IconStaff = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
  </svg>
)

const IconImport = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
  </svg>
)

const IconReports = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
  </svg>
)

const IconSettings = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
)

const IconAudit = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M13 3v5h5" />
  </svg>
)

const IconApprovals = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
  </svg>
)


const IconId = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 9h3.75M15 12h3.75M15 15h3.75M4.5 19.5h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5zm6-10.125a1.875 1.875 0 11-3.75 0 1.875 1.875 0 013.75 0zm1.294 6.336a6.721 6.721 0 01-3.17.789 6.721 6.721 0 01-3.168-.789 3.376 3.376 0 016.338 0z" />
  </svg>
)

const IconCheckins = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.77 9.77 0 01-4-.84L3 20l1.09-3.27A7.94 7.94 0 013 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
  </svg>
)

const IconCohort = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422A12.083 12.083 0 0112 20.5a12.083 12.083 0 01-6.16-9.922L12 14z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M21 9v6" />
  </svg>
)

const IconFunding = () => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />
  </svg>
)

const navSections: NavSection[] = [
  {
    label: 'Your Dashboard',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: <IconDashboard /> },
      { href: '/dashboard/portfolio/me', label: 'Profile', icon: <IconId /> },
      { href: '/dashboard/goals', label: 'Goals', icon: <IconGoals /> },
      { href: '/dashboard/pd-log', label: 'PD Log & Funding', icon: <IconPD /> },
      { href: '/dashboard/calendar', label: 'PD Calendar', icon: <IconCalendar /> },
      { href: '/dashboard/resources', label: 'Resource Library', icon: <IconLibrary /> },
      { href: '/dashboard/admin/settings', label: 'Settings', icon: <IconSettings />, minRole: 'admin' },
    ],
  },
  {
    label: 'Your Groups and Connections',
    items: [
      { href: '/dashboard/shout-outs', label: 'Shout-outs', icon: <IconShoutout /> },
      { href: '/dashboard/cohort', label: 'Cohorts', icon: <IconCohort />, requires: 'cohortMember' },
      { href: '/dashboard/projects', label: 'Project Teams', icon: <IconProjects /> },
      { href: '/dashboard/departments', label: 'Departments', icon: <IconWorkspaces /> , requires: 'group:department' },
      { href: '/dashboard/support-groups', label: 'Instructional & Support', icon: <IconWorkspaces /> , requires: 'group:support_group' },
      { href: '/dashboard/admin-teams', label: 'Administrative Teams', icon: <IconWorkspaces /> , requires: 'group:admin_team' },
      { href: '/dashboard/divisions', label: 'Division Faculty', icon: <IconWorkspaces /> , requires: 'group:division' },
      { href: '/dashboard/workspaces', label: 'Browse all groups', icon: <IconWorkspaces /> },
      { href: '/dashboard/observations', label: 'Observations & Frameworks', icon: <IconObservations />, alsoActive: ['/dashboard/frameworks'] },
    ],
  },
  {
    label: 'Admin Dashboard',
    minRole: 'supervisor',
    items: [
      { href: '/dashboard/admin/reports', label: 'Reports', icon: <IconReports /> },
      { href: '/dashboard/cohorts', label: 'Cohorts', icon: <IconCohort />, requires: 'cohortManager' },
      { href: '/dashboard/checkins', label: 'Team Check-Ins', icon: <IconCheckins />, minRole: 'supervisor' },
      { href: '/dashboard/admin/staff', label: 'Roster', icon: <IconStaff /> },
      { href: '/dashboard/admin/import', label: 'Import', icon: <IconImport /> },
      { href: '/dashboard/admin/funding', label: 'PD Funding', icon: <IconFunding />, requires: 'fundManager' },
      { href: '/dashboard/approvals', label: 'Approvals', icon: <IconApprovals />, minRole: 'supervisor' },
      { href: '/dashboard/admin/audit', label: 'Audit Log', icon: <IconAudit />, minRole: 'admin' },
    ],
  },
]

function roleLevel(role: string) {
  if (role === 'admin') return 3
  if (role === 'supervisor') return 2
  return 1
}

interface SidebarProps {
  profile: Profile
}

export default function Sidebar({ profile }: SidebarProps) {
  const pathname = usePathname()
  const supabase = createClient()

  // Pending-review count for the PD Calendar badge. Only approvers can read
  // pending rows (RLS), so the count is naturally 0 for everyone else — but we
  // also skip the query unless the viewer is an approver. Refreshes on navigation
  // so the badge clears after the queue is worked.
  const canApprove = profile.role === 'admin' || profile.can_approve_events === true
  const [pendingReview, setPendingReview] = useState(0)
  useEffect(() => {
    if (!canApprove) return
    let active = true
    supabase
      .from('pd_events')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .then(({ count }) => { if (active) setPendingReview(count ?? 0) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canApprove, pathname])

  // The viewer's active cohort(s) drive the Cohorts item ("My Cohorts" for
  // more than one) — never the cohort's year-specific short name like "NEC26".
  const canManageCohorts = profile.role === 'admin' || profile.can_manage_cohorts === true
  const canManageFunds = profile.role === 'admin' || profile.can_manage_funds === true
  const [cohortNames, setCohortNames] = useState<string[]>([])
  const inCohort = cohortNames.length > 0
  useEffect(() => {
    let active = true
    supabase
      .from('cohort_members')
      .select('cohort:cohorts(*)')
      .eq('user_id', profile.id)
      .then(({ data }) => {
        if (!active) return
        const rows = (data ?? []) as unknown as { cohort: Cohort | null }[]
        setCohortNames(activeCohortsSorted(rows.map((r) => r.cohort)).map(cohortShortName))
      })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, pathname])

  // Group categories the viewer belongs to (drives the per-category links).
  const [myCategories, setMyCategories] = useState<Set<WorkspaceCategory>>(new Set())
  useEffect(() => {
    let active = true
    supabase
      .from('workspace_members')
      .select('workspace:workspaces(kind, category)')
      .eq('user_id', profile.id)
      .then(({ data }) => {
        if (!active) return
        const cats = new Set<WorkspaceCategory>()
        for (const r of (data ?? []) as unknown as { workspace: Pick<Workspace, 'kind' | 'category'> | null }[]) {
          const c = r.workspace ? categoryOf(r.workspace) : null
          if (c) cats.add(c)
        }
        setMyCategories(cats)
      })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, pathname])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  const initials =
    `${profile.first_name?.[0] ?? ''}${profile.last_name?.[0] ?? ''}`.toUpperCase()

  const userRoleLevel = roleLevel(profile.role)

  // Items that depend on cohort membership or management flags.
  const meets = (req?: NavItem['requires']) =>
    !req ||
    (req === 'cohortMember' && inCohort) ||
    (req === 'cohortManager' && canManageCohorts) ||
    (req === 'fundManager' && canManageFunds) ||
    (req?.startsWith('group:') === true && myCategories.has(req.slice(6) as WorkspaceCategory))
  const displaySections: NavSection[] = navSections.map((section) => ({
    ...section,
    items: section.items
      .filter((item) => meets(item.requires))
      .map((item) =>
        // Members of several cohorts see "My Cohorts".
        item.href === '/dashboard/cohort' && cohortNames.length > 1 ? { ...item, label: 'My Cohorts' } : item
      ),
  }))

  const isActive = (href: string, also: string[] = []) => {
    if (href === '/dashboard') return pathname === '/dashboard'
    // '/dashboard/cohort' must not light up for '/dashboard/cohorts' (and vice versa).
    const under = (h: string) => pathname === h || pathname.startsWith(h + '/')
    return under(href) || also.some(under)
  }

  return (
    <aside className="w-64 bg-navy-900 flex flex-col h-screen shrink-0 overflow-hidden">
      {/* Logo */}
      <div className="flex items-center gap-3 px-5 py-5 border-b border-navy-800">
        <div className="w-9 h-9 bg-white rounded-lg flex items-center justify-center shrink-0">
          <span className="text-sm font-black text-navy-900">GCS</span>
        </div>
        <div>
          <p className="text-white text-sm font-bold leading-tight">Grace Church School</p>
          <p className="text-navy-300 text-xs">PD Platform</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {displaySections.map((section) => {
          const minLevel = section.minRole ? roleLevel(section.minRole) : 1
          if (userRoleLevel < minLevel) return null

          const dept = (profile.department ?? '').toLowerCase()
          const visibleItems = section.items.filter((item) => {
            if (userRoleLevel >= (item.minRole ? roleLevel(item.minRole) : 1)) return true
            return Boolean(item.extraDepartments?.some((d) => d.toLowerCase() === dept))
          })
          if (visibleItems.length === 0) return null

          return (
            <div key={section.label}>
              <p className="text-navy-400 text-[10px] font-semibold uppercase tracking-widest px-3 mb-2">
                {section.label}
              </p>
              <ul className="space-y-0.5">
                {visibleItems.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={clsx(
                        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                        isActive(item.href, item.alsoActive)
                          ? 'bg-white/15 text-white'
                          : 'text-navy-200 hover:bg-white/10 hover:text-white'
                      )}
                    >
                      <span className={clsx(isActive(item.href, item.alsoActive) ? 'text-white' : 'text-navy-300')}>
                        {item.icon}
                      </span>
                      {item.label}
                      {item.href === '/dashboard/calendar' && pendingReview > 0 && (
                        <span
                          title={`${pendingReview} event${pendingReview === 1 ? '' : 's'} awaiting review`}
                          className="ml-auto inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-yellow-400 text-navy-900 text-[11px] font-bold leading-none"
                        >
                          {pendingReview > 99 ? '99+' : pendingReview}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>

      {/* User footer */}
      <div className="border-t border-navy-800 p-4">
        <div className="flex items-center gap-3 mb-3">
          {profile.avatar_url ? (
            <img
              src={profile.avatar_url}
              alt={`${profile.first_name} ${profile.last_name}`}
              className="w-9 h-9 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-navy-600 flex items-center justify-center shrink-0">
              <span className="text-white text-sm font-semibold">{initials}</span>
            </div>
          )}
          <div className="min-w-0">
            <p className="text-white text-sm font-medium truncate">
              {profile.first_name} {profile.last_name}
            </p>
            <p className="text-navy-400 text-xs">{roleSelfLabel(profile.role)}</p>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          className="w-full flex items-center gap-2 px-3 py-2 text-navy-300 hover:text-white hover:bg-white/10 rounded-lg text-sm transition-colors"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
          </svg>
          Sign out
        </button>
      </div>
    </aside>
  )
}
