import { useEffect, useState } from 'react';
import { useLive } from '../live.js';
import { api, money, shortDate } from '../api.js';
import { Avatar, Icon, Skeleton, Toast, TopBar, Wordmark } from '../ui.jsx';
import { ActivateCard, LockedScreen, isVerified, useMe } from './Locked.jsx';

const group = (n) => (n || '').replace(/(\d{4})(?=\d)/g, '$1 ');

export default function Card() {
  const me = useMe();
  const [card, setCard] = useState(null);
  const [reveal, setReveal] = useState(false);
  const [txns, setTxns] = useState(null);
  const [toast, setToast] = useState('');

  // card === false means no card yet (application still being reviewed).
  const load = (show = reveal) => api(`/card${show ? '?reveal=1' : ''}`).then(setCard).catch(() => setCard(false));
  useEffect(() => { load(); api('/transactions').then(setTxns).catch(() => setTxns([])); }, []); // eslint-disable-line

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 2500); };

  const toggleShow = () => { const v = !reveal; setReveal(v); load(v); };

  const toggleFreeze = async () => {
    try {
      await api('/card/freeze', { method: 'POST', body: { frozen: card.status === 'active' } });
      flash(card.status === 'active' ? 'Card frozen' : 'Card unlocked');
      load();
    } catch (e) { flash(e.message); }
  };

  const frozen = card?.status === 'frozen';

  useLive(() => { load(); api('/transactions').then(setTxns).catch(() => {}); }); // live updates

  // Not verified yet: no card, just the way to verify.
  if (me && !isVerified(me)) {
    return (<><div className="hero-bg" /><TopBar title="Card" /><LockedScreen me={me} what="your card" /></>);
  }

  return (
    <>
      <div className="hero-bg" />
      <TopBar title="Card" />

      <div className="split">
      {card === false ? (
        <div className="pad"><ActivateCard /></div>
      ) : !card ? <div className="pad"><Skeleton h={200} /></div> : (
        <div className="pad">
          <div className={'tcard' + (frozen ? ' frozen' : '')}>
            <div className="tcard-top">
              <Wordmark size={22} />
              {frozen && <span className="chip chip-red"><Icon name="lock" size={13} /> Frozen</span>}
            </div>
            <div className="tcard-chip" />
            <div className="tcard-number reveal" key={'n' + (reveal && !!card.number)}>
              {reveal && card.number ? group(card.number) : `•••• •••• •••• ${card.last4}`}
            </div>
            <div className="tcard-bottom reveal" key={'b' + (reveal && !!card.number)}>
              <div><small>Expires</small><b>{reveal ? card.expiry : '••/••'}</b></div>
              <div><small>CVV</small><b>{reveal ? card.cvv : '•••'}</b></div>
              <span className="tcard-net">DEMO</span>
            </div>
            <div className="tcard-frost" aria-hidden="true"><Icon name="lock" size={30} stroke={2} /></div>
          </div>

          {card.frozenReason === 'late_payment' && (
            <div className="alert">
              <Icon name="lock" size={18} />
              <span>Your card is paused because a payment is overdue. Pay it in <b>Manage</b> and it unlocks right away.</span>
            </div>
          )}

          <div className="action-row">
            <button className="action" onClick={toggleShow}>
              <span><Icon name="eye" /></span>{reveal ? 'Hide card' : 'Show card'}
            </button>
            <button className="action" onClick={toggleFreeze}>
              <span><Icon name="lock" /></span>{frozen ? 'Unfreeze' : 'Freeze'}
            </button>
            <a className="action" href="/terminal" target="_blank" rel="noreferrer">
              <span><Icon name="store" /></span>Test swipe
            </a>
          </div>
        </div>
      )}

      <section className="panel">
        <div className="section-head"><h3>Recent transactions</h3></div>
        <div className="list-card stagger">
          {txns === null && <Skeleton h={160} />}
          {txns?.length === 0 && <p className="muted center pad">No purchases yet.</p>}
          {txns?.map((t) => (
            <div key={t.id} className="row">
              <Avatar name={t.merchant || '?'} color={t.color} />
              <div className="row-main">
                <b>{t.merchant}</b>
                <small>
                  {shortDate(t.created_at)} · {t.approved
                    ? (t.payments_left ? `${t.payments_left} payments left` : 'Paid off')
                    : <span className="red">Declined: {t.decline_reason}</span>}
                </small>
              </div>
              <span className={'amount' + (t.approved ? '' : ' struck')}>{money(t.amount_cents)}</span>
            </div>
          ))}
        </div>
      </section>
      </div>
      <Toast msg={toast} />
    </>
  );
}
