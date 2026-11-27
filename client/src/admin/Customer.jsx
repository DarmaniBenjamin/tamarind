import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { money, shortDate } from '../api.js';
import { Avatar, Icon, Sheet, Skeleton, Spinner, Toast } from '../ui.jsx';
import { adminApi, adminDownload, adminSession, dateTime, statusChip } from './adminApi.js';
import { useLive } from '../live.js';
import { SignedDocView, downloadPdf } from '../screens/SignDoc.jsx';
import { RefundForm } from './PartnerForm.jsx';

const ID_LABELS = { national_id: 'National ID', passport: 'Passport', drivers_licence: "Driver's licence" };

// Starting limit suggestion: 20% of monthly income, rounded to EC$50, between EC$200 and EC$1,500.
const suggestLimit = (incomeCents) => {
  if (!incomeCents) return 500;
  return Math.min(1500, Math.max(200, Math.round((incomeCents / 100) * 0.2 / 50) * 50));
};

const PHOTO_LABELS = { id_front: 'ID front', id_back: 'ID back', selfie: 'Selfie with ID' };

// Photos need the admin login, so they're fetched with the token and shown from memory.
function AuthImage({ docId, alt, className }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    let alive = true;
    fetch(`/api/admin/documents/${docId}`, { headers: { Authorization: `Bearer ${adminSession.token}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => { url = URL.createObjectURL(b); if (alive) setSrc(url); })
      .catch(() => {});
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [docId]);
  return src ? <img src={src} alt={alt} className={className} /> : <span className={className + ' img-loading'}><Spinner /></span>;
}

const METHODS = [['cash', 'Cash at the office'], ['salary_deduction', 'Salary deduction'], ['bank_transfer', 'Bank transfer']];

export default function Customer() {
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const [tempPasscode, setTempPasscode] = useState(''); // shown once after a passcode reset
  const [confirmReset, setConfirmReset] = useState(false);
  const [refunding, setRefunding] = useState(null); // plan being refunded (a return)
  const [refundError, setRefundError] = useState('');
  const [payBack, setPayBack] = useState(false);
  const [paying, setPaying] = useState(null); // installment being recorded
  const [viewing, setViewing] = useState(null); // ID photo open full size
  const [reason, setReason] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [confirmName, setConfirmName] = useState('');
  const [danger, setDanger] = useState(''); // '', 'block' or 'delete': which confirm form is open
  const nav = useNavigate();
  const [doc, setDoc] = useState(null); // signed agreement open in the viewer
  const [downloading, setDownloading] = useState(false);
  const [sdOff, setSdOff] = useState(false); // turning salary deduction off
  const [sdReason, setSdReason] = useState('');

  const load = () => adminApi(`/customers/${id}`).then((d) => {
    setC(d);
    setLimit(d.status === 'pending' ? String(suggestLimit(d.monthly_income_cents)) : String(d.credit_limit_cents / 100));
  }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useLive((e) => { if (!e.userId || e.userId === Number(id)) load(); }); // live updates for this customer

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 2500); };
  const viewDoc = async (docId) => { try { setDoc(await adminApi(`/agreements/${docId}`)); } catch (e) { flash(e.message); } };
  const downloadDoc = async (docId) => {
    setDownloading(docId);
    try { await downloadPdf(`/api/admin/agreements/${docId}/pdf`, adminSession.token); } catch (e) { flash(e.message); }
    setDownloading(false);
  };
  const download = async (key, path) => {
    setDownloading(key);
    try { await adminDownload(path); } catch (e) { flash(e.message); }
    setDownloading(false);
  };
  const run = async (key, fn, done) => {
    setBusy(key);
    try { await fn(); flash(done); await load(); } catch (e) { flash(e.message); }
    setBusy('');
  };

  if (error) return <p className="muted center pad">{error} · <Link className="link" to="/admin/customers">Back to customers</Link></p>;
  if (!c) return <Skeleton h={300} />;

  const pending = c.status === 'pending';
  const closed = c.status === 'closed';
  // Approved before ID checks existed: card and purchasing power stay locked until staff verify the ID.
  const blocked = c.status === 'blocked';
  const needsId = !pending && !closed && !blocked && !c.id_verified_at;
  const reviewing = pending || needsId;
  const latest = c.documents.filter((d) => d.latest);
  const olderCount = c.documents.length - latest.length;
  const hasId = latest.some((d) => d.kind === 'id_front') && latest.some((d) => d.kind === 'selfie');

  return (
    <>
      <Link to="/admin/customers" className="back-link"><Icon name="back" size={18} /> Customers</Link>

      <div className="admin-cols">
        <section>
          <div className="profile">
            <Avatar name={c.full_name} color="var(--violet)" size={64} />
            <div>
              <h2>{c.full_name}</h2>
              <p className="muted"><a href={`tel:+1${c.phone}`}>+1 {c.phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3')}</a>{c.email ? ` · ${c.email}` : ''}</p>
              <span className={'chip ' + statusChip(c.status)}>{closed ? 'declined' : c.status}</span>
              {needsId && <span className="chip chip-violet chip-gap">ID not verified</span>}
            </div>
          </div>

          {blocked && (
            <div className="alert"><Icon name="lock" size={18} /><span><b>Blocked {dateTime(c.blocked_at)}:</b> {c.blocked_reason}. They can't log in or use their card. Records are kept and payments can still be recorded.</span></div>
          )}

          <h2 className="h2 app-head">Proof of ID</h2>
          {latest.length ? (
            <div className="id-photos">
              {latest.map((d) => (
                <button key={d.id} className="id-photo" onClick={() => setViewing(d)}>
                  <AuthImage docId={d.id} alt={PHOTO_LABELS[d.kind]} className="id-photo-img" />
                  <span>{PHOTO_LABELS[d.kind]}<small>{dateTime(d.created_at)}</small></span>
                </button>
              ))}
            </div>
          ) : !reviewing ? (
            <p className="muted small">No ID photos on file.</p>
          ) : (
            <div className="alert"><Icon name="clock" size={18} /><span>{needsId
              ? 'No ID photos yet. This customer was approved before ID checks, so their card and purchasing power are locked until they upload their ID and you verify it.'
              : "No ID photos yet. You can't approve until the customer uploads their ID front and a selfie."}</span></div>
          )}
          {latest.length > 0 && !hasId && reviewing && (
            <p className="muted small">Still missing: {['id_front', 'selfie'].filter((k) => !latest.some((d) => d.kind === k)).map((k) => PHOTO_LABELS[k]).join(' and ')}.</p>
          )}
          {olderCount > 0 && <p className="muted small">{olderCount} older photo{olderCount === 1 ? '' : 's'} kept on file.</p>}
          {c.id_review_note && <div className="alert"><Icon name="clock" size={18} /><span><b>Waiting for new photos:</b> {c.id_review_note}</span></div>}
          {needsId && hasId && !c.id_review_note && (
            <div className="admin-actions verify-actions">
              <button className="btn-pill" disabled={busy === 'verify'}
                onClick={() => run('verify', () => adminApi(`/customers/${id}/approve`, { method: 'POST', body: {} }), 'ID verified. Their card is unlocked.')}>
                {busy === 'verify' ? <Spinner /> : 'Verify ID'}
              </button>
              <span className="muted small">Check the photos match the customer, then verify to unlock their card.</span>
            </div>
          )}
          {reviewing && latest.length > 0 && !c.id_review_note && (
            <form className="admin-form" onSubmit={(e) => {
              e.preventDefault();
              run('request', () => adminApi(`/customers/${id}/request-photos`, { method: 'POST', body: { reason } }).then(() => setReason('')), 'Customer asked for new photos');
            }}>
              <div className="phone-input"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Problem with the photos? e.g. ID is blurry" aria-label="Reason for new photos" /></div>
              <button className="btn-pill" disabled={busy === 'request' || !reason.trim()}>{busy === 'request' ? <Spinner /> : 'Request new'}</button>
            </form>
          )}

          {c.id_type && (
            <>
              <h2 className="h2">Application</h2>
              <div className="list-card app-details">
                <div className="row"><div className="row-main"><small>Age</small><b>{c.age} · born {shortDate(c.date_of_birth)}</b></div></div>
                <div className="row"><div className="row-main"><small>Parish</small><b>{c.parish}</b></div></div>
                <div className="row"><div className="row-main"><small>ID</small><b>{ID_LABELS[c.id_type] || c.id_type} {c.id_masked}</b></div></div>
                <div className="row"><div className="row-main"><small>Monthly income</small><b>{money(c.monthly_income_cents, { whole: true })}</b></div></div>
                <div className="row"><div className="row-main"><small>Agreed to terms</small><b>{c.agreed_terms_at ? dateTime(c.agreed_terms_at) : '—'}</b></div></div>
              </div>
              <h2 className="h2">Account</h2>
            </>
          )}
          <div className="list-card">
            <div className="row"><div className="row-main"><b>Employer</b><small>{c.employer || 'Not linked'}{c.employer && !c.partner_employer ? ' · not a partner' : ''}</small></div></div>
            <div className="row login-row"><div className="row-main"><b>Salary deduction</b>
              <small>{c.salary_deduction ? `Payments taken from pay on payday · agreed ${shortDate(c.salary_deduction_since)}` : c.partner_employer ? 'Off. The customer can turn it on in the app.' : 'Only with a partner employer'}</small></div>
              <span className={'chip ' + (c.salary_deduction ? 'chip-green' : 'chip-violet')}>{c.salary_deduction ? 'On' : 'Off'}</span>
              {c.salary_deduction && (
                <div className="agreement-actions">
                  <button className="btn-pill small ghost" disabled={downloading === 'sd'} onClick={() => download('sd', `/customers/${id}/salary-deduction.pdf`)}>
                    {downloading === 'sd' ? <Spinner /> : <><Icon name="download" size={15} /> Authority</>}</button>
                  <button className="btn-pill small ghost" onClick={() => { setSdReason(''); setSdOff(true); }}>Turn off</button>
                </div>
              )}</div>
            <div className="row"><div className="row-main"><b>Owes</b><small>All unpaid instalments</small></div><b>{money(c.owed)}</b></div>
            <div className="row"><div className="row-main"><b>Card</b><small>{c.card ? `•••• ${c.card.last4}` : c.status === 'approved' ? 'Issued when the customer signs the agreement' : 'Issued after approval and agreement'}</small></div>
              {c.card && <span className={'chip ' + (c.card.status === 'active' ? 'chip-green' : 'chip-red')}>{c.card.status}</span>}</div>
            <div className="row"><div className="row-main"><b>Joined</b><small>{shortDate(c.created_at)}</small></div></div>
          </div>

          <h2 className="h2">Agreements</h2>
          <div className="list-card">
            {[
              ['account', 'Account terms', 'Not signed: account made before sign-up terms. They will be asked to sign when they next open the app.'],
              ['card', 'Cardholder agreement', c.status === 'approved' ? 'Waiting for the customer to sign' : 'Signed after the ID is approved'],
            ].map(([kind, label, missing]) => {
              const signed = c.agreements.filter((a) => a.kind === kind);
              const a = signed[0];
              return (
                <div key={kind} className="row agreement-row">
                  <span className="row-icon"><Icon name="doc" /></span>
                  <div className="row-main"><b>{label}</b>
                    <small>{a
                      ? `Signed "${a.signature}" · ${dateTime(a.accepted_at)} · v${a.version}${a.ip && a.ip !== 'seed' ? ` · IP ${a.ip}` : ''}${signed.length > 1 ? ` · ${signed.length - 1} earlier signature${signed.length > 2 ? 's' : ''} kept` : ''}`
                      : missing}</small>
                  </div>
                  {a ? (
                    <div className="agreement-actions">
                      <button className="btn-pill small ghost" onClick={() => viewDoc(a.id)}>View</button>
                      <button className="btn-pill small" disabled={downloading === a.id} onClick={() => downloadDoc(a.id)}>
                        {downloading === a.id ? <Spinner /> : <><Icon name="download" size={15} /> PDF</>}
                      </button>
                    </div>
                  ) : <span className="chip chip-violet">Pending</span>}
                </div>
              );
            })}
            {c.plans.filter((p) => p.plan_agreement_id).map((p) => {
              const a = c.agreements.find((x) => x.id === p.plan_agreement_id);
              if (!a) return null;
              return (
                <div key={a.id} className="row agreement-row">
                  <span className="row-icon"><Icon name="doc" /></span>
                  <div className="row-main"><b>Monthly plan · {p.merchant}</b>
                    <small>{`${p.term_months} months · signed "${a.signature}" · ${dateTime(a.accepted_at)}${a.ip && a.ip !== 'seed' ? ` · IP ${a.ip}` : ''}`}</small>
                  </div>
                  <div className="agreement-actions">
                    <button className="btn-pill small ghost" onClick={() => viewDoc(a.id)}>View</button>
                    <button className="btn-pill small" disabled={downloading === a.id} onClick={() => downloadDoc(a.id)}>
                      {downloading === a.id ? <Spinner /> : <><Icon name="download" size={15} /> PDF</>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {!closed && !blocked && (
            <>
              <h2 className="h2">{pending ? 'Review application' : 'Spending limit'}</h2>
              <form className="admin-form" onSubmit={(e) => {
                e.preventDefault();
                run('limit', () => pending
                  ? adminApi(`/customers/${id}/approve`, { method: 'POST', body: { limit } })
                  : adminApi(`/customers/${id}`, { method: 'PATCH', body: { limit } }),
                pending ? 'Approved. The customer can now sign for their card.' : 'Limit updated');
              }}>
                <div className="phone-input">
                  <span>EC$</span>
                  <input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Limit in EC$" />
                </div>
                <button className="btn-pill" disabled={busy === 'limit' || !limit || (pending && (!hasId || !!c.id_review_note))}
                  title={pending && !hasId ? 'Waiting for ID photos' : undefined}>
                  {busy === 'limit' ? <Spinner /> : pending ? 'Approve' : 'Save limit'}
                </button>
              </form>
              {pending && c.monthly_income_cents && (
                <p className="muted small suggest">Suggested {money(suggestLimit(c.monthly_income_cents) * 100, { whole: true })}: 20% of monthly income, capped at EC$1,500 to start.</p>
              )}
              <div className="admin-actions">
                {pending && (
                  <button className="btn-ghost" disabled={busy === 'decline'}
                    onClick={() => run('decline', () => adminApi(`/customers/${id}/decline`, { method: 'POST' }), 'Application declined')}>
                    Decline application
                  </button>
                )}
                {!pending && (
                  <button className="btn-ghost" disabled={busy === 'freeze'}
                    onClick={() => run('freeze', () => adminApi(`/customers/${id}`, {
                      method: 'PATCH', body: { status: c.status === 'frozen' ? 'approved' : 'frozen' },
                    }), c.status === 'frozen' ? 'Account unfrozen' : 'Account frozen')}>
                    {c.status === 'frozen' ? 'Unfreeze account' : 'Freeze account'}
                  </button>
                )}
              </div>
            </>
          )}

          {!closed && !blocked && (
            <>
              <h2 className="h2">Login</h2>
              <div className="list-card">
                <button className="row" onClick={() => setConfirmReset(true)}>
                  <span className="row-icon"><Icon name="lock" /></span>
                  <div className="row-main"><b>Reset passcode</b><small>For a customer who forgot theirs. Check it's really them first</small></div>
                  <Icon name="chevron" size={18} />
                </button>
              </div>
            </>
          )}

          <h2 className="h2">Revoke access</h2>
          <div className="danger-zone">
            {blocked ? (
              <div className="danger-row">
                <div><b>Unblock account</b><small>Restores their login and status from before the block. The card comes back unless a payment is overdue.</small></div>
                <button className="btn-pill" disabled={busy === 'unblock'}
                  onClick={() => run('unblock', () => adminApi(`/customers/${id}/unblock`, { method: 'POST' }), 'Account unblocked')}>
                  {busy === 'unblock' ? <Spinner /> : 'Unblock'}
                </button>
              </div>
            ) : (
              <div className="danger-row">
                <div><b>Block account</b><small>They can't log in or use their card. What they owe, their ID and agreement stay on file.</small></div>
                {danger !== 'block' && <button className="btn-danger" onClick={() => setDanger('block')}>Block</button>}
              </div>
            )}
            {!blocked && danger === 'block' && (
              <form className="danger-form" onSubmit={(e) => {
                e.preventDefault();
                run('block', () => adminApi(`/customers/${id}/block`, { method: 'POST', body: { reason: blockReason } })
                  .then(() => { setBlockReason(''); setDanger(''); }), 'Account blocked');
              }}>
                <div className="phone-input"><input autoFocus value={blockReason} onChange={(e) => setBlockReason(e.target.value)}
                  placeholder="Reason, e.g. fake ID, fraud, refused to pay" aria-label="Reason for blocking" /></div>
                <div className="danger-buttons">
                  <button type="button" className="btn-pill ghost" onClick={() => setDanger('')}>Cancel</button>
                  <button className="btn-danger" disabled={busy === 'block' || !blockReason.trim()}>{busy === 'block' ? <Spinner /> : 'Block account'}</button>
                </div>
              </form>
            )}

            <div className="danger-row">
              <div><b>Delete customer</b><small>{c.canDelete
                ? 'Removes this customer and their ID photos from the database for good. This cannot be undone.'
                : 'Not available: they have purchases or a signed agreement, which must be kept as evidence. Block the account instead.'}</small></div>
              {c.canDelete && danger !== 'delete' && <button className="btn-danger" onClick={() => setDanger('delete')}>Delete</button>}
            </div>
            {c.canDelete && danger === 'delete' && (
              <form className="danger-form" onSubmit={async (e) => {
                e.preventDefault();
                setBusy('delete');
                try {
                  await adminApi(`/customers/${id}`, { method: 'DELETE', body: { confirm: confirmName } });
                  nav('/admin/customers', { replace: true, state: { toast: `${c.full_name} was deleted` } });
                } catch (err) { flash(err.message); setBusy(''); }
              }}>
                <label className="muted small" htmlFor="confirm-name">Type <b>{c.full_name}</b> to confirm</label>
                <div className="phone-input"><input id="confirm-name" autoFocus value={confirmName} onChange={(e) => setConfirmName(e.target.value)}
                  placeholder={c.full_name} autoComplete="off" /></div>
                <div className="danger-buttons">
                  <button type="button" className="btn-pill ghost" onClick={() => { setDanger(''); setConfirmName(''); }}>Cancel</button>
                  <button className="btn-danger" disabled={busy === 'delete' || confirmName.trim().toLowerCase() !== c.full_name.toLowerCase()}>
                    {busy === 'delete' ? <Spinner /> : 'Delete for good'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>

        <section>
          {c.owed_to_customer > 0 && (
            <div className="alert owe-alert"><Icon name="wallet" size={18} />
              <span><b>You owe {c.full_name.split(' ')[0]} {money(c.owed_to_customer)}</b> from a refund of payments they had already made.</span>
              <button className="btn-pill small" onClick={() => setPayBack(true)}>Paid back</button>
            </div>
          )}
          <h2 className="h2 first-desktop">Plans</h2>
          <div className="list-card">
            {!c.plans.length && <p className="muted center">No purchases yet.</p>}
            {c.plans.map((p) => (
              <div key={p.id} className="plan-block">
                <div className="row">
                  <Avatar name={p.merchant} color={p.color} />
                  <div className="row-main"><b>{p.merchant}</b><small>{shortDate(p.created_at)} · {money(p.amount_cents)}{p.term_months ? ` · ${p.term_months} months · ${money(p.interest_cents)} interest` : ' · Pay in 4'}{p.refunded_cents ? ` · ${money(p.refunded_cents)} refunded` : ''}</small></div>
                  <span className={'chip ' + (p.status === 'late' ? 'chip-red' : p.status === 'completed' ? 'chip-green' : 'chip-violet')}>{p.status}</span>
                  {p.refunded_cents < p.amount_cents && (
                    <button className="btn-pill small ghost" onClick={() => { setRefundError(''); setRefunding(p); }}>Refund</button>
                  )}
                </div>
                {p.installments.map((i) => (
                  <div key={i.id} className="inst-row">
                    <span>{p.term_months ? `Month ${i.seq} of ${p.term_months}` : `Payment ${i.seq + 1}`}</span>
                    <span className={i.status === 'late' ? 'red' : 'muted'}>
                      {i.status === 'paid' && i.amount_cents === 0 ? 'Cancelled by refund' : i.status === 'paid' ? `Paid ${shortDate(i.paid_at)}` : `${i.status === 'late' ? 'Overdue · ' : 'Due '}${shortDate(i.due_date)}`}
                    </span>
                    <b>{i.status === 'paid' && i.amount_cents === 0 ? 'Refunded' : money(i.amount_cents)}</b>
                    {i.status !== 'paid'
                      ? <button className="btn-pill small" onClick={() => setPaying({ ...i, merchant: p.merchant })}>Record</button>
                      : i.amount_cents > 0
                        ? <button className="inst-done inst-receipt" title="Download receipt" aria-label="Download receipt" disabled={downloading === `r${i.id}`}
                            onClick={() => download(`r${i.id}`, `/installments/${i.id}/receipt.pdf`)}>
                            {downloading === `r${i.id}` ? <Spinner /> : <Icon name="receipt" size={17} />}</button>
                        : <span className="inst-done"><Icon name="check" size={16} /></span>}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <h2 className="h2">Notes</h2>
          <form className="admin-form" onSubmit={(e) => {
            e.preventDefault();
            run('note', () => adminApi(`/customers/${id}/notes`, { method: 'POST', body: { body: note } }).then(() => setNote('')), 'Note saved');
          }}>
            <div className="phone-input grow">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Called, promised to pay Friday" aria-label="New note" />
            </div>
            <button className="btn-pill" disabled={busy === 'note' || !note.trim()}>{busy === 'note' ? <Spinner /> : 'Add'}</button>
          </form>
          <div className="list-card stagger">
            {!c.notes.length && <p className="muted center">No notes yet.</p>}
            {c.notes.map((n) => (
              <div key={n.id} className="row"><div className="row-main"><b className="note-body">{n.body}</b><small>{n.author || 'Staff'} · {dateTime(n.created_at)}</small></div></div>
            ))}
          </div>
        </section>
      </div>

      <Sheet open={!!doc} onClose={() => setDoc(null)} title={doc ? `${doc.doc?.title || 'Agreement'} · ${doc.customer.name}` : ''}>
        {doc && <SignedDocView data={doc} downloading={downloading === doc.id} onDownload={() => downloadDoc(doc.id)} />}
      </Sheet>
      <Sheet open={!!viewing} onClose={() => setViewing(null)} title={viewing ? PHOTO_LABELS[viewing.kind] : ''}>
        {viewing && (
          <div className="id-viewer">
            <AuthImage docId={viewing.id} alt={PHOTO_LABELS[viewing.kind]} className="id-viewer-img" />
            <p className="muted small">Uploaded {dateTime(viewing.created_at)} · views are logged</p>
          </div>
        )}
      </Sheet>

      <Sheet open={!!paying} onClose={() => setPaying(null)} title="Record a payment">
        {paying && (
          <div className="pay-sheet">
            <p className="muted">{paying.merchant} · Payment {paying.seq + 1}</p>
            <p className="pay-amount">{money(paying.amount_cents)}</p>
            <p className="muted small">How did the customer pay?</p>
            <div className="list-card">
              {METHODS.map(([m, label]) => (
                <button key={m} className="row" disabled={!!busy} onClick={() => run('pay', () =>
                  adminApi(`/installments/${paying.id}/record-payment`, { method: 'POST', body: { method: m } }).then(() => setPaying(null)),
                'Payment recorded')}>
                  <div className="row-main"><b>{label}</b></div>
                  {busy === 'pay' ? <Spinner /> : <Icon name="chevron" size={18} />}
                </button>
              ))}
            </div>
          </div>
        )}
      </Sheet>
      <Sheet open={!!refunding} onClose={() => setRefunding(null)} title="Refund a purchase">
        {refunding && <RefundForm sale={`${refunding.merchant}, ${money(refunding.amount_cents)} on ${shortDate(refunding.created_at)}`}
          maxCents={refunding.amount_cents - refunding.refunded_cents} busy={busy === 'refund'} error={refundError}
          note="The refund comes off the customer's unpaid payments, last ones first. If they've already paid more than is left, you'll owe them the difference. The store pays back the refund, minus the fee, from its next payout."
          onSubmit={async (f) => {
            setBusy('refund');
            setRefundError('');
            try {
              const r = await adminApi(`/plans/${refunding.id}/refund`, { method: 'POST', body: f });
              setRefunding(null);
              flash(r.owedToCustomerCents ? `Refunded. You now owe the customer ${money(r.owedToCustomerCents)}` : 'Refunded');
              await load();
            } catch (e) { setRefundError(e.message); }
            setBusy('');
          }} />}
      </Sheet>
      <Sheet open={payBack} onClose={() => setPayBack(false)} title="Paid the customer back">
        {payBack && (
          <div className="pay-sheet">
            <p className="pay-amount">{money(c.owed_to_customer)}</p>
            <p className="muted small">How did you give {c.full_name.split(' ')[0]} the money?</p>
            <div className="list-card">
              {[['cash', 'Cash'], ['bank_transfer', 'Bank transfer'], ['cheque', 'Cheque']].map(([m, label]) => (
                <button key={m} className="row" disabled={!!busy} onClick={() => run('payback', () =>
                  adminApi(`/customers/${id}/pay-back`, { method: 'POST', body: { method: m } }).then(() => setPayBack(false)), 'Recorded')}>
                  <div className="row-main"><b>{label}</b></div>
                  {busy === 'payback' ? <Spinner /> : <Icon name="chevron" size={18} />}
                </button>
              ))}
            </div>
          </div>
        )}
      </Sheet>
      <Sheet open={confirmReset} onClose={() => { setConfirmReset(false); setTempPasscode(''); }} title="Reset passcode">
        {confirmReset && (tempPasscode ? (
          <div className="partner-form">
            <p className="muted">Read this temporary passcode to {c.full_name.split(' ')[0]}. It works for 24 hours, and they'll be asked to choose a new one when they log in.</p>
            <p className="temp-passcode mono">{tempPasscode}</p>
            <button className="btn-primary" onClick={() => { setConfirmReset(false); setTempPasscode(''); }}>Done</button>
          </div>
        ) : (
          <div className="partner-form">
            <p className="muted">Only do this after checking you're speaking to {c.full_name} (for example, ask their date of birth and ID number). Their current passcode stops working straight away.</p>
            <button className="btn-primary" disabled={busy === 'reset'} onClick={async () => {
              setBusy('reset');
              try { const r = await adminApi(`/customers/${id}/reset-passcode`, { method: 'POST' }); setTempPasscode(r.passcode); } catch (e) { flash(e.message); }
              setBusy('');
            }}>{busy === 'reset' ? <Spinner /> : 'Reset passcode'}</button>
          </div>
        ))}
      </Sheet>
      <Sheet open={sdOff} onClose={() => setSdOff(false)} title="Turn off salary deduction?">
        {sdOff && (
          <form className="partner-form" onSubmit={(e) => {
            e.preventDefault();
            run('sdoff', () => adminApi(`/customers/${id}/salary-deduction/off`, { method: 'POST', body: { reason: sdReason } }), 'Salary deduction turned off')
              .then(() => setSdOff(false));
          }}>
            <p className="muted">Their payments come off the employer's deduction list. Collect them another way. Only the customer can turn it back on, in the app.</p>
            <label className="field"><span className="field-label">Why</span>
              <input className="input" autoFocus value={sdReason} maxLength={200} onChange={(e) => setSdReason(e.target.value)} placeholder="e.g. Left this job" /></label>
            <button className="btn-primary" disabled={busy === 'sdoff' || sdReason.trim().length < 3}>{busy === 'sdoff' ? <Spinner /> : 'Turn off'}</button>
          </form>
        )}
      </Sheet>
      <Toast msg={toast} />
    </>
  );
}
