// pages/Customers.jsx — the customer list (spec 2.1, screen 3) with the cans each one holds and what they owe.
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../app/auth'
import { BannerButton, Card, Check, DataTable, ErrorNote, PageHead, Pager, SearchInput, useDebounced, useLoad } from '../app/ui'
import { get, qs } from '../lib/api'
import { num, rupees } from '../lib/format'

export default function Customers() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(params.get('search') || '')
  const [showOff, setShowOff] = useState(false)
  const page = Number(params.get('page') || 1)
  const q = useDebounced(search.trim(), 300)
  const { data, error, loading, reload } = useLoad(
    () => get(`/customers/${qs({ search: q, active: showOff ? '' : 1, page })}`), [q, showOff, page])

  return (
    <div>
      <PageHead title="Customers" count={data?.count} sub="Registered once, picked on every order — with their cans and dues"
        actions={can('masters.add_customer') && <BannerButton icon="plus" onClick={() => navigate('/customers/new')}>Add customer</BannerButton>} />
      <Card pad={false}>
        <div className="card-bar">
          <div style={{ flex: '1 1 260px' }}>
            <SearchInput value={search} placeholder="Name, mobile number or code" aria-label="Search customers"
              onChange={(v) => { setSearch(v); if (page !== 1) setParams({}, { replace: true }) }} />
          </div>
          <Check checked={showOff} onChange={setShowOff}>Show switched-off customers</Check>
        </div>
        {error && <div style={{ padding: 16 }}><ErrorNote error={error} onRetry={reload} /></div>}
        <DataTable loading={loading} rows={data?.results} onRow={(c) => navigate(`/customers/${c.id}`)}
          rowClass={(c) => (c.is_active ? '' : 'is-off')}
          empty={q ? `No customer matches “${q}”.` : 'No customers yet. Add the first one.'}
          columns={[
            { key: 'code', label: 'Code', render: (c) => <span className="code">{c.code}</span> },
            { key: 'name', label: 'Customer / shop', render: (c) => <><span className="strong">{c.name}</span>{c.contact_person && <span className="sub">{c.contact_person}</span>}</> },
            { key: 'mobile', label: 'Mobile', render: (c) => <span className="mono">{c.mobile}</span> },
            { key: 'area', label: 'Area', className: 'hide-md', render: (c) => c.area || '—' },
            { key: 'cans', label: 'Cans with them', num: true, render: (c) => (c.cans ? <b>{c.cans}</b> : '—') },
            { key: 'due', label: 'Due', num: true, render: (c) => (num(c.due) > 0 ? <span style={{ color: '#c2410c', fontWeight: 600 }}>{rupees(c.due)}</span> : '—') },
            { key: 'is_active', label: 'Status', className: 'hide-md', render: (c) => <span className={`badge s-${c.is_active ? 'on' : 'off'}`}>{c.is_active ? 'Active' : 'Off'}</span> },
          ]}
          card={(c) => ({ title: c.name, right: <span className="code">{c.code}</span>, lines: [c.mobile, c.cans ? `${c.cans} cans` : '', num(c.due) > 0 ? `due ${rupees(c.due)}` : '', !c.is_active && 'Switched off'] })} />
        <Pager page={page} count={data?.count} onPage={(p) => setParams({ page: String(p) }, { replace: true })} />
      </Card>
    </div>
  )
}
