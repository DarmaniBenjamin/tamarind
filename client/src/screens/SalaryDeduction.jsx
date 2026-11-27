// Account > Salary deduction: see whether it's on, turn it on (signed by typing your name),
// turn it off once nothing is owed, and download the signed authority.
import { useState } from 'react';
import { api, session, shortDate } from '../api.js';
import { Icon, Sheet, Spinner } from '../ui.jsx';
import { downloadPdf } from './SignDoc.jsx';

export default function SalaryDeduction({ me, onChanged, onToast }) {
  const [sheet, setSheet] = useState(false);
  const [terms, setTerms] = useState(null); // the wording to sign
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const open = async () => {
    setError('');
    setName('');
    setSheet(true);
    try { setTerms(await api('/me/salary-deduction')); } catch (e) { setError(e.message); }
  };
  const change = async (on) => {
    setBusy(on ? 'on' : 'off');
    setError('');
    try {
      await api('/me/salary-deduction', { method: 'PUT', body: on ? { on, signature: name } : { on } });
      setSheet(false);
      onToast(on ? 'Salary deduction is on' : 'Salary deduction is off');
      onChanged();
    } catch (e) { (on ? setError : onToast)(e.message); }
    setBusy('');
  };
  const download = async () => {
    setBusy('pdf');
    try { await downloadPdf('/api/me/salary-deduction.pdf', session.token); } catch (e) { onToast(e.message); }
    setBusy('');
  };

  const on = me.salaryDeduction;
  return (
    <>
      <div className={'row sd-row' + (on ? ' joined' : '')}>
        <div className="row-main"><b>Salary deduction</b>
          <small>{on ? `Payments come out of your pay on payday · since ${shortDate(me.salaryDeductionSince)}`
            : me.canSalaryDeduct ? 'Your employer takes each payment from your pay, so you never miss one'
              : 'Only for people who work for a Tamarind partner employer'}</small>
        </div>
        {on && <span className="chip chip-green">On</span>}
        {!on && me.canSalaryDeduct && <button className="btn-pill small" onClick={open}>Turn on</button>}
        {!on && !me.canSalaryDeduct && <span className="chip chip-violet">Off</span>}
      </div>
      {on && (
        <div className="row sd-actions">
          <button className="btn-pill small ghost" disabled={busy === 'pdf'} onClick={download}>
            {busy === 'pdf' ? <Spinner /> : <><Icon name="download" size={15} /> Signed authority</>}</button>
          {me.owesAnything
            ? <small className="muted">Stays on until your payments are done</small>
            : <button className="btn-pill small ghost" disabled={busy === 'off'} onClick={() => change(false)}>{busy === 'off' ? <Spinner /> : 'Turn off'}</button>}
        </div>
      )}

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Pay from your salary">
        {sheet && (
          <form className="sd-sheet" onSubmit={(e) => { e.preventDefault(); change(true); }}>
            {!terms && !error && <Spinner />}
            {terms && (
              <>
                <p className="muted">{terms.employer} takes each payment from your pay on payday and sends it to Tamarind. You never have to remember a due date.</p>
                <div className="sd-terms">{terms.text.map((t) => <p key={t}>{t}</p>)}</div>
                <label className="field"><span className="field-label">Type your full name to sign</span>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={terms.name} autoComplete="name" /></label>
              </>
            )}
            {error && <p className="error">{error}</p>}
            {terms && <button className="btn-primary" disabled={busy === 'on' || name.trim().length < 3}>{busy === 'on' ? <Spinner /> : 'Sign and turn on'}</button>}
          </form>
        )}
      </Sheet>
    </>
  );
}
