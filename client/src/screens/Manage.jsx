import { useEffect, useMemo, useState } from 'react';
import { useLive } from '../live.js';
import { api, money, session, shortDate } from '../api.js';
import { downloadPdf } from './SignDoc.jsx';
import { Avatar, Icon, Sheet, Skeleton, Spinner, Toast } from '../ui.jsx';
import { LockedScreen, VerifyBanner, isVerified, useMe } from './Locked.jsx';
import ExtendPlan from './ExtendPlan.jsx';
import PaySheet from './PaySheet.jsx';

const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const monthKey = (offset) => { const d = new Date(); d.setMonth(d.getMonth() + offset, 1); return d.toISOString().slice(0, 7); };

const RANGES = {
  week: { label: 'This week', test: (i) => i.status === 'late' || i.dueDate <= addDays(7) },
  month: { label: 'This month', test: (i) => i.status === 'late' || i.dueDate.slice(0, 7) === monthKey(0) },
  next: { label: 'Next month', test: (i) => i.dueDate.slice(0, 7) === monthKey(1) },
};

export default function Manage() {
  const me = useMe();
  const [plans, setPlans] = useState(null);
  const [tab, setTab] = useState('active');
  const [range, setRange] = useState('month');
  const [open, setOpen] = useState(null);
  const [toast, setToast] = useState('');
  const [extending, setExtending] = useState(false); // switching the open plan to monthly payments
  const [paying, setPaying] = useState(null); // the payment being paid (opens the pay sheet)
  const [receipting, setReceipting] = useState(null); // receipt being downloaded
  const receipt = async (id) => {
    setReceipting(id);
    try { await downloadPdf(`/api/installments/${id}/receipt.pdf`, session.token); } catch (e) { setToast(e.message); setTimeout(() => setToast(''), 2500); }
    setReceipting(null);
  };

  const load = () => api('/plans').then((list) => { setPlans(list); return list; }).catch(() => setPlans([]));

  // On first load, open the first period that actually has payments in it.
  useEffect(() => {
    load().then((list) => {
      const open = (list || []).flatMap((p) => p.installments.filter((i) => i.status !== 'paid'));
      const first = Object.keys(RANGES).find((k) => open.some(RANGES[k].test));
      if (first) setRange(first);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const upcoming = useMemo(() => (plans || [])
    .flatMap((p) => p.installments.filter((i) => i.status !== 'paid').map((i) => ({ ...i, plan: p })))
    .filter(RANGES[range].test)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [plans, range]);

  const total = upcoming.reduce((s, i) => s + i.amount, 0);
  const list = (plans || []).filter((p) => (tab === 'active' ? p.status !== 'completed' : p.status === 'completed'));

  const pay = (inst) => { setOpen(null); setExtending(false); setPaying(inst); };
  const paid = async (msg) => {
    setPaying(null);
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
    await load();
  };
  const payLabel = (i) => (i.report?.status === 'pending' ? 'Checking' : `Pay ${money(i.amount)}`);

  useLive(() => { load(); }); // live updates

  if (me && (me.status === 'pending' || me.status === 'closed')) {
    return (<><h1 className="page-title only-desktop">Manage</h1><div className="locked-top" /><LockedScreen me={me} what="payments" /></>);
  }

  return (
    <>
      <h1 className="page-title only-desktop">Manage</h1>
      <div className="tabs-head">
        {['active', 'completed'].map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'active' ? 'Active' : 'Completed'}
          </button>
        ))}
      </div>
      {me && !isVerified(me) && <div className="manage-verify"><VerifyBanner me={me} /></div>}

      <div className={'pad' + (tab === 'active' ? ' split' : '')}>
        {tab === 'active' && (
          <section>
            <h2 className="h2">Upcoming payments</h2>
            <div className="pill-row">
              {Object.entries(RANGES).map(([k, r]) => (
                <button key={k} className={'pill' + (range === k ? ' on' : '')} onClick={() => setRange(k)}>{r.label}</button>
              ))}
            </div>
            <p className="total">Total: <b>{money(total)}</b></p>
            <div className="list-card stagger" key={range}>
              {plans === null && <Skeleton h={70} />}
              {plans && !upcoming.length && <p className="muted center pad">Nothing due in this period.</p>}
              {upcoming.map((i) => (
                <div key={i.id} className="row">
                  <Avatar name={i.plan.merchant} color={i.plan.color} />
                  <div className="row-main">
                    <b>{i.plan.merchant}</b>
                    <small className={i.status === 'late' ? 'red' : ''}>
                      {i.status === 'late' ? `Overdue since ${shortDate(i.dueDate)}` : `Due ${shortDate(i.dueDate)}`}
                      {i.report?.status === 'rejected' ? ' · payment not found' : ''}
                    </small>
                  </div>
                  <button className={'btn-pill' + (i.report?.status === 'pending' ? ' ghost' : '')} onClick={() => pay(i)}>{payLabel(i)}</button>
                </div>
              ))}
            </div>
          </section>
        )}

        <section>
        <h2 className="h2">{tab === 'active' ? 'Current plans' : 'Paid off'}</h2>
        <div className="list-card stagger" key={tab}>
          {plans && !list.length && <p className="muted center pad">{tab === 'active' ? 'No active plans.' : 'No completed plans yet.'}</p>}
          {list.map((p) => (
            <button key={p.id} className="row plan-row" onClick={() => setOpen(p)}>
              <Avatar name={p.merchant} color={p.color} />
              <div className="row-main">
                <b>{p.merchant}</b>
                <small className={p.status === 'late' ? 'red' : ''}>
                  {p.paidPayments} of {p.totalPayments} paid{p.termMonths ? ' · Monthly' : ''}{p.status === 'late' ? ' · Overdue' : ''}
                </small>
              </div>
              <div className="row-end">
                <b>{money(p.status === 'completed' ? p.amount : p.remaining)}</b>
                <small>{p.status === 'completed' ? 'total' : 'remaining'}</small>
              </div>
              <Icon name="chevron" size={18} />
              <div className="progress"><span style={{ width: `${(p.paidPayments / p.totalPayments) * 100}%` }} /></div>
            </button>
          ))}
        </div>
        </section>
      </div>

      <Sheet open={!!open} onClose={() => { setOpen(null); setExtending(false); }} title={extending ? 'Pay over more months' : open?.merchant}>
        {open && extending && (
          <ExtendPlan plan={open} name={me?.name} onCancel={() => setExtending(false)}
            onDone={async (msg) => {
              setExtending(false); setOpen(null); setToast(msg); setTimeout(() => setToast(''), 3000); await load();
            }} />
        )}
        {open && !extending && (
          <div className="plan-sheet">
            <div className="plan-sum">
              <div><small>Purchase</small><b>{money(open.amount)}</b></div>
              <div><small>Remaining</small><b>{money(open.remaining)}</b></div>
              <div><small>{open.termMonths ? 'Interest' : 'Started'}</small><b>{open.termMonths ? money(open.interest) : shortDate(open.createdAt)}</b></div>
            </div>
            {open.termMonths && <p className="plan-kind"><Icon name="clock" size={16} /> {open.termMonths} monthly payments · started {shortDate(open.createdAt)}</p>}
            {open.refunded > 0 && <p className="plan-kind"><Icon name="check" size={16} /> {money(open.refunded)} refunded by {open.merchant}. Your payments were lowered.</p>}
            {open.canExtend && (
              <button className="extend-offer" onClick={() => setExtending(true)}>
                <span className="status-icon"><Icon name="clock" size={20} /></span>
                <span><b>Need more time?</b><small>Switch to monthly payments over up to 24 months</small></span>
                <Icon name="chevron" size={18} />
              </button>
            )}
            <ul className="timeline">
              <li className="done"><span /><div><b>Down payment</b><small>Paid at checkout</small></div><em>{money(open.downPayment)}</em></li>
              {open.installments.map((i) => (
                <li key={i.id} className={i.status === 'paid' ? 'done' : i.status === 'late' ? 'late' : ''}>
                  <span />
                  <div>
                    <b>{open.termMonths ? `Payment ${i.seq} of ${open.termMonths}` : `Payment ${i.seq + 1}`}</b>
                    <small>{i.status === 'paid' && i.amount === 0 ? 'Cancelled by a refund' : i.status === 'paid' ? `Paid ${shortDate(i.paidAt)}` : i.status === 'late' ? `Overdue · was due ${shortDate(i.dueDate)}` : `Due ${shortDate(i.dueDate)}`}</small>
                  </div>
                  {i.status === 'paid'
                    ? i.amount === 0 ? <em>—</em> : (
                      <button className="receipt-btn" aria-label={`Receipt for ${money(i.amount)}`} onClick={() => receipt(i.id)}>
                        <em>{money(i.amount)}</em>{receipting === i.id ? <Spinner /> : <Icon name="receipt" size={16} />}
                      </button>)
                    : <button className={'btn-pill small' + (i.report?.status === 'pending' ? ' ghost' : '')} onClick={() => pay({ ...i, plan: open })}>{payLabel(i)}</button>}
                </li>
              ))}
            </ul>
            <p className="muted small">Pay before each due date, or early anytime. If you chose salary deduction, payments come out of your pay. Tap a paid amount for its receipt.</p>
          </div>
        )}
      </Sheet>
      <Sheet open={!!paying} onClose={() => setPaying(null)} title="Pay">
        {paying && <PaySheet inst={paying} onDone={paid} />}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
