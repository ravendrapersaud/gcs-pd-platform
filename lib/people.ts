// Shared ordering for people-pickers and people-lists across the app, so every
// dropdown/list of people reads the same way: alphabetical by the name as it is
// displayed ("First Last"), i.e. first name, then last name. Case-insensitive,
// nulls sort last-ish via empty string. Use as the comparator in `.sort()`.
export function byFirstName<
  T extends { first_name?: string | null; last_name?: string | null }
>(a: T, b: T): number {
  return (
    (a.first_name ?? '').localeCompare(b.first_name ?? '', undefined, { sensitivity: 'base' }) ||
    (a.last_name ?? '').localeCompare(b.last_name ?? '', undefined, { sensitivity: 'base' })
  )
}
