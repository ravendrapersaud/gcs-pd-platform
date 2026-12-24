import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerClient, type SupabaseClient } from '@supabase/supabase-js'
import Papa from 'papaparse'

interface CsvRow {
  email?: string
  first_name?: string
  last_name?: string
  title?: string
  division?: string
  department?: string
  additional_departments?: string
  employee_id?: string
  employee_type?: string
  role?: string
  primary_supervisor_email?: string
  secondary_supervisor_email?: string
  department_head_email?: string
  [key: string]: string | undefined
}

interface ImportError {
  row: number
  email: string
  error: string
}

const VALID_ROLES = ['staff', 'supervisor', 'admin']

// Supabase admin has no "get user by email", so page through the user list to
// find an existing auth login's id. Used to HEAL orphans: an auth user whose
// profile insert failed on a prior import. Schools are small, so this is one
// page in practice; the loop just guards against a larger directory.
async function findAuthUserId(
  admin: SupabaseClient,
  email: string
): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error || !data?.users?.length) break
    const hit = data.users.find((u) => (u.email ?? '').toLowerCase() === email)
    if (hit) return hit.id
    if (data.users.length < 1000) break
  }
  return null
}

export async function POST(request: NextRequest) {
  // Use service-role client to bypass RLS for user creation
  const supabaseAdmin = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  // Verify caller is supervisor or admin. This endpoint uses the
  // service-role key to create auth users + profiles, so it MUST reject
  // any request that isn't a proven supervisor/admin. No token = no entry.
  const authHeader = request.headers.get('authorization')
  const token = authHeader?.replace('Bearer ', '') ?? ''

  if (!token) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { data: { user: caller } } = await supabaseAdmin.auth.getUser(token)
  if (!caller) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { data: callerProfile } = await supabaseAdmin
    .from('profiles')
    .select('role')
    .eq('id', caller.id)
    .single()

  if (!callerProfile || !['supervisor', 'admin'].includes(callerProfile.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const formData = await request.formData()
  const file = formData.get('file')

  if (!file || !(file instanceof Blob)) {
    return NextResponse.json({ error: 'No file uploaded' }, { status: 400 })
  }

  const text = await file.text()

  let rows: CsvRow[] = []
  const parseResult = Papa.parse<CsvRow>(text, {
    header: true,
    skipEmptyLines: true,
  })

  if (parseResult.errors.length > 0) {
    return NextResponse.json(
      { error: `CSV parse error: ${parseResult.errors[0].message}` },
      { status: 400 }
    )
  }

  rows = parseResult.data

  const requiredFields = ['email', 'first_name', 'last_name']
  const missingFields = requiredFields.filter((f) => !parseResult.meta.fields?.includes(f))
  if (missingFields.length > 0) {
    return NextResponse.json(
      { error: `Missing required columns: ${missingFields.join(', ')}` },
      { status: 400 }
    )
  }

  let created = 0
  let skipped = 0
  let supervisorsLinked = 0
  const errors: ImportError[] = []

  // Map every known email → profile id, to resolve the supervisor-email columns.
  // Updated as rows are created/healed, so a supervisor added earlier in the
  // same file can still be referenced by a later row.
  const emailToId = new Map<string, string>()
  {
    const { data: existingProfiles } = await supabaseAdmin.from('profiles').select('id, email')
    for (const p of existingProfiles ?? []) {
      if (p.email) emailToId.set(p.email.toLowerCase(), p.id)
    }
  }

  // Link a person to their primary/secondary supervisor from the CSV columns.
  // Non-fatal: a missing supervisor or a failed link is reported, not aborting
  // the row. Applies to created, healed, and already-existing people, so a
  // re-import can bulk-assign supervisors across the roster.
  const linkSupervisors = async (staffId: string, r: CsvRow, rNum: number, rowEmail: string) => {
    const primEmail = r.primary_supervisor_email?.trim().toLowerCase() || ''
    const deptRaw = r.department_head_email?.trim().toLowerCase() || ''
    const secRaw = r.secondary_supervisor_email?.trim().toLowerCase() || ''
    // De-dupe by role priority: primary > department head > secondary. A single
    // person can only hold one designation, so drop lower-priority repeats.
    const deptEmail = deptRaw && deptRaw !== primEmail ? deptRaw : ''
    const secEmail = secRaw && secRaw !== primEmail && secRaw !== deptEmail ? secRaw : ''
    const link = async (
      supEmail: string,
      flags: { is_primary: boolean; is_department_head: boolean },
      label: string,
    ) => {
      if (!supEmail) return
      const supId = emailToId.get(supEmail)
      if (!supId) {
        errors.push({ row: rNum, email: rowEmail, error: `${label} supervisor not found: ${supEmail}` })
        return
      }
      if (supId === staffId) return
      const { error } = await supabaseAdmin
        .from('supervisor_assignments')
        .upsert(
          { staff_id: staffId, supervisor_id: supId, is_primary: flags.is_primary, is_department_head: flags.is_department_head },
          { onConflict: 'staff_id,supervisor_id' },
        )
      if (error) {
        errors.push({ row: rNum, email: rowEmail, error: `Supervisor link failed (${supEmail}): ${error.message}` })
      } else {
        supervisorsLinked++
      }
    }
    await link(primEmail, { is_primary: true, is_department_head: false }, 'Primary')
    await link(deptEmail, { is_primary: false, is_department_head: true }, 'Department-head')
    await link(secEmail, { is_primary: false, is_department_head: false }, 'Secondary')
    // Keep exactly one primary: demote any other primary once a new one is set.
    if (primEmail) {
      const primId = emailToId.get(primEmail)
      if (primId) {
        await supabaseAdmin
          .from('supervisor_assignments')
          .update({ is_primary: false })
          .eq('staff_id', staffId)
          .eq('is_primary', true)
          .neq('supervisor_id', primId)
      }
    }
    // Keep exactly one department head: demote any other once a new one is set.
    if (deptEmail) {
      const deptId = emailToId.get(deptEmail)
      if (deptId) {
        await supabaseAdmin
          .from('supervisor_assignments')
          .update({ is_department_head: false })
          .eq('staff_id', staffId)
          .eq('is_department_head', true)
          .neq('supervisor_id', deptId)
      }
    }
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const rowNum = i + 2 // 1-indexed + header row

    const email = row.email?.trim().toLowerCase()
    const firstName = row.first_name?.trim()
    const lastName = row.last_name?.trim()

    if (!email) {
      errors.push({ row: rowNum, email: '', error: 'Email is empty' })
      continue
    }
    if (!firstName || !lastName) {
      errors.push({ row: rowNum, email, error: 'first_name and last_name are required' })
      continue
    }

    const role = VALID_ROLES.includes(row.role?.toLowerCase() ?? '') ? row.role!.toLowerCase() : 'staff'

    // Only admins may create elevated accounts. Without this a supervisor
    // could upload a row with role=admin and mint full access (fund policy,
    // every profile, all allotments). Rejected per-row and reported rather
    // than silently downgraded, so the importer sees what was refused.
    if (role !== 'staff' && callerProfile.role !== 'admin') {
      errors.push({
        row: rowNum,
        email,
        error: `Only admins can import the "${role}" role — ask an admin to set it, or use "staff"`,
      })
      continue
    }
    const employeeType = ['faculty', 'staff', 'admin'].includes(row.employee_type?.trim().toLowerCase() ?? '')
      ? row.employee_type!.trim().toLowerCase()
      : null

    try {
      // Check if user already exists
      const { data: existingUser } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('email', email)
        .maybeSingle()

      if (existingUser) {
        await linkSupervisors(existingUser.id, row, rowNum, email)
        skipped++
        continue
      }

      const profilePayload = {
        email,
        first_name: firstName,
        last_name: lastName,
        role,
        title: row.title?.trim() || null,
        division: row.division?.trim() || null,
        department: row.department?.trim() || null,
        additional_departments: (row.additional_departments ?? '').split(/[;|]/).map((d) => d.trim()).filter(Boolean),
        employee_id: row.employee_id?.trim() || null,
        employee_type: employeeType,
      }

      // Create auth user with a random password (they will use Google SSO in practice)
      const tempPassword = `TempPW-${Math.random().toString(36).slice(2, 10)}!`
      const { data: newUser, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          full_name: `${firstName} ${lastName}`,
        },
      })

      if (createErr) {
        if (createErr.message.includes('already') || createErr.message.includes('exists')) {
          // The auth login already exists but (per the check above) has no
          // profile — an ORPHAN from an earlier import whose profile insert
          // failed. Heal it by creating the missing profile, instead of
          // skipping forever: the dup-check only sees `profiles`, so a plain
          // re-import could never fix an orphaned login (this is why
          // lperry@ never appeared in the roster).
          const existingId = await findAuthUserId(supabaseAdmin, email)
          if (existingId) {
            const { error: healErr } = await supabaseAdmin
              .from('profiles')
              .insert({ id: existingId, ...profilePayload })
            if (healErr) {
              errors.push({ row: rowNum, email, error: `Profile heal failed: ${healErr.message}` })
            } else {
              emailToId.set(email, existingId)
              created++
              await linkSupervisors(existingId, row, rowNum, email)
            }
            continue
          }
          skipped++
          continue
        }
        errors.push({ row: rowNum, email, error: createErr.message })
        continue
      }

      if (!newUser.user) {
        errors.push({ row: rowNum, email, error: 'User creation returned no user object' })
        continue
      }

      // Insert profile
      const { error: profileErr } = await supabaseAdmin.from('profiles').insert({
        id: newUser.user.id,
        ...profilePayload,
      })

      if (profileErr) {
        errors.push({ row: rowNum, email, error: `Profile insert failed: ${profileErr.message}` })
        // Try to clean up auth user
        await supabaseAdmin.auth.admin.deleteUser(newUser.user.id)
        continue
      }

      emailToId.set(email, newUser.user.id)
      created++
      await linkSupervisors(newUser.user.id, row, rowNum, email)
    } catch (err: unknown) {
      errors.push({
        row: rowNum,
        email,
        error: err instanceof Error ? err.message : 'Unexpected error',
      })
    }
  }

  return NextResponse.json({ created, skipped, supervisorsLinked, errors })
}
