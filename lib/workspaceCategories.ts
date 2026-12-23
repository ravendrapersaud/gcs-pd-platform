// How groups (workspaces) are grouped for people: a display category, kept
// separate from workspaces.kind so the automatic department spaces
// (ensure_department_workspace / provision_department_workspaces, which key
// on kind = 'department') keep working unchanged. See
// supabase/migration_workspace_categories.sql. Pure module.

import type { Workspace } from './types'

export type WorkspaceCategory = 'department' | 'support_group' | 'admin_team' | 'division'

export const WORKSPACE_CATEGORIES: {
  key: WorkspaceCategory
  label: string // one group
  plural: string // page title / nav label
  href: string
  blurb: string
}[] = [
  { key: 'department', label: 'Department', plural: 'Departments', href: '/dashboard/departments',
    blurb: 'Academic departments — share curriculum resources and post meeting notes.' },
  { key: 'support_group', label: 'Instructional & Support Group', plural: 'Instructional & Support Groups', href: '/dashboard/support-groups',
    blurb: 'Student support, counseling, and library teams.' },
  { key: 'admin_team', label: 'Administrative Team', plural: 'Administrative Teams', href: '/dashboard/admin-teams',
    blurb: 'Administrative offices and leadership teams.' },
  { key: 'division', label: 'Division Faculty', plural: 'Division Faculty', href: '/dashboard/divisions',
    blurb: 'All faculty in a division — Early Childhood, Lower, Middle, and High School.' },
]

export const CATEGORY_MAP = Object.fromEntries(WORKSPACE_CATEGORIES.map((c) => [c.key, c])) as Record<
  WorkspaceCategory,
  (typeof WORKSPACE_CATEGORIES)[number]
>

/**
 * A group's category: its own, else an automatic department space counts as a
 * Department. Cohort spaces and uncategorized teams/committees have none.
 */
export function categoryOf(ws: Pick<Workspace, 'kind' | 'category'>): WorkspaceCategory | null {
  if (ws.category) return ws.category
  return ws.kind === 'department' ? 'department' : null
}
