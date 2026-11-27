// Partner employers: customers pick them at sign-up, and they take payments from pay (salary deduction).
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { money } from '../api.js';
import { Icon, Sheet, Skeleton, Toast } from '../ui.jsx';
import { adminApi } from './adminApi.js';
import { useLive } from '../live.js';
import { EmployerForm, PAY_CYCLES } from './PartnerForm.jsx';

export const cycleLabel = (c) => PAY_CYCLES.find(([k]) => k === c)?.[1] || c;

export default function Employers() {
  const [list, setList] = useState(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const location = useLocation();
  const [toast, setToast] = useState(location.state?.toast || '');
  const nav = useNavigate();
  const load = () => adminApi('/employers').then(setList).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  useLive(load);
  useEffect(() => {
    if (!toast) return undefined;
    window.history.replaceState({}, '');
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const add = async (f) => {
    setBusy(true);
    setError('');
    try {
      const e = await adminApi('/employers', { method: 'POST', body: f });
      nav(`/admin/employers/${e.id}`, { state: { toast: `${e.name} added. Customers can now choose it when they sign up.` } });
    } catch (err) { setError(err.message); }
    setBusy(false);
  };

  const due = (list || []).reduce((s, e) => s + e.due_cents, 0);

  return (
    <>
      <div className="admin-head">
        <div>
          <h1 className="admin-title">Employers</h1>
          <p className="muted admin-sub">
            {list === null ? 'Loading…' : list.length
              ? <>Customers choose these at sign-up. {due > 0 ? <><b>{money(due)}</b> due from salary deductions now.</> : 'Nothing due from salary deductions right now.'}</>
              : 'Add the employers who will take Tamarind payments from their staff’s pay.'}
          </p>
        </div>
        <button className="btn-pill head-btn" onClick={() => { setError(''); setAdding(true); }}><Icon name="plus" size={16} /> Add employer</button>
      </div>

      <div className="table" role="table">
        <div className="tr th cols-employers" role="row">
          <span>Employer</span><span>Customers</span><span>Salary deduction</span><span>Due now</span><span />
        </div>
        {list === null && <Skeleton h={160} />}
        {list?.length === 0 && (
          <div className="empty"><span className="row-icon"><Icon name="briefcase" /></span><span><b>No employers yet</b><br /><small className="muted">Without one, customers can only type where they work.</small></span></div>
        )}
        <div className="stagger">
          {list?.map((e) => (
            <Link key={e.id} to={`/admin/employers/${e.id}`} className={'tr cols-employers' + (e.active ? '' : ' dim')} role="row">
              <span className="td-main">
                <span className="row-icon"><Icon name="briefcase" size={20} /></span>
                <span><b>{e.name}</b><small>Paid {cycleLabel(e.pay_cycle).toLowerCase()}{e.active ? '' : ' · turned off'}</small>
                  {e.to_confirm > 0 && <span className="chip chip-violet chip-tight">Payment to check</span>}</span>
              </span>
              <span data-label="Customers">{e.customers || <span className="muted">—</span>}</span>
              <span data-label="Salary deduction">{e.deduction_customers || <span className="muted">—</span>}</span>
              <span data-label="Due now">{e.due_cents ? <b>{money(e.due_cents)}</b> : <span className="muted">—</span>}</span>
              <span className="td-go"><Icon name="chevron" size={18} /></span>
            </Link>
          ))}
        </div>
      </div>

      <Sheet open={adding} onClose={() => setAdding(false)} title="Add an employer">
        {adding && <EmployerForm onSave={add} busy={busy} error={error} />}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
