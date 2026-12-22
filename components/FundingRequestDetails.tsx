import type { FundingRequest } from '@/lib/types'
import { formatUSD } from '@/lib/funds'

// The application answers on a funding request (see
// supabase/migration_funding_request_details.sql), for approvers and the
// requester. Renders nothing for older requests made before the questions.
export default function FundingRequestDetails({ r }: { r: FundingRequest }) {
  const rows: [string, React.ReactNode][] = []
  if (r.pd_type) rows.push(['Type of PD', r.pd_type])
  if (r.provider) rows.push(['Provider / Organization', r.provider])
  if (r.link_url) {
    const href = /^https?:\/\//i.test(r.link_url) ? r.link_url : `https://${r.link_url}`
    rows.push(['Link', <a key="l" href={href} target="_blank" rel="noopener noreferrer" className="text-navy-700 hover:underline break-all">{r.link_url}</a>])
  }
  if (r.event_dates) rows.push(['Dates', r.event_dates])
  if (r.cost_registration != null) rows.push(['Registration (est.)', formatUSD(Number(r.cost_registration))])
  if (r.cost_travel != null) rows.push(['Travel & accommodations (est.)', formatUSD(Number(r.cost_travel))])
  if (r.goal_connection) rows.push(['Connection to goals', <span key="g" className="whitespace-pre-wrap">{r.goal_connection}</span>])
  if (r.role_impact) rows.push(['How it improves their role at Grace', <span key="ri" className="whitespace-pre-wrap">{r.role_impact}</span>])
  if (r.self_study_notes) rows.push(['Self-guided / independent study', <span key="ss" className="whitespace-pre-wrap">{r.self_study_notes}</span>])
  if (r.international_answers) rows.push(['International PD answers', <span key="ia" className="whitespace-pre-wrap">{r.international_answers}</span>])
  if (r.additional_notes) rows.push(['Additional notes', <span key="an" className="whitespace-pre-wrap">{r.additional_notes}</span>])
  if (r.conflict_cleared != null) {
    rows.push([
      'Conflicts cleared with director/supervisor',
      r.conflict_cleared
        ? 'Yes'
        : <span key="c" className="text-amber-700 font-medium">No</span>,
    ])
  }
  if (rows.length === 0) return null
  return (
    <dl className="mt-2 grid sm:grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-gray-500">{k}</dt>
          <dd className="text-gray-800 min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
