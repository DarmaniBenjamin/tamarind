// Public landing page: what Tamarind is, with Sign up and Log in.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { money, session } from '../api.js';
import { Avatar, Icon, Wordmark } from '../ui.jsx';
import './landing.css';

const FALLBACK_STORES = ['Island Electronics', 'Spice Basket Market', 'Carenage Threads', 'Grand Anse Hardware',
  'Bay Pharmacy', 'Phone Hub GND', 'Levera Sports', 'Belmont Furniture'].map((name) => ({ name }));

const steps = (cfg) => [
  ['Apply in minutes', 'Tell us about you and your job, then add a photo of your ID. No paperwork, no office visit.'],
  ['Get your card', 'Once your ID is verified, read and sign your agreement and your Tamarind Card is ready to use.'],
  ['Shop and pay in 4', `Pay 25% at the till, then the rest in 3 payments every two weeks, interest-free.${cfg.enabled ? ' Bigger purchase? Spread it over up to 24 months.' : ''}`],
];

const FEATURES = [
  ['clock', 'Paid on payday', 'Payments come out of your salary automatically, so you never have to remember a due date.'],
  ['lock', 'Freeze in one tap', 'Lost your phone or card? Freeze it from the app instantly and unfreeze it when you are ready.'],
  ['bolt', 'Live updates', 'Your balance, payments and approvals update the moment something changes.'],
  ['eye', 'Verified and secure', 'Every account is ID-checked, which keeps fraud out and your account safe.'],
];

const faq = (cfg) => [
  ['Is there any interest?', !cfg.enabled
    ? 'No. You repay the price you paid at the store, split into four parts. There are no hidden fees.'
    : cfg.monthlyRatePct > 0
      ? 'Not on Pay in 4: you repay the price you paid at the store, split into four parts, with no hidden fees. Monthly plans on bigger purchases have interest, and you see the exact amount before you agree.'
      : 'No. Pay in 4 and monthly plans are both interest-free right now. If interest ever applies to a plan, you see the exact amount before you agree.'],
  ...(cfg.enabled ? [['Can I pay over a longer time?', 'Yes. Within 7 days of a purchase of EC$500 or more, you can switch it to monthly payments from the app: 3 or 6 months from EC$500, 12 months from EC$1,000, and 18 or 24 months from EC$2,000.']] : []),
  ['Who can apply?', 'Adults living and working in Grenada with a valid ID. Your limit depends on your income and payment history.'],
  ['How do payments work?', 'You pay 25% when you buy, then three equal payments every 14 days. If your employer is a partner, they come straight out of your pay.'],
  ['What if I miss a payment?', 'Your card is paused until the overdue payment is made, and we will contact you to sort it out. Paying on time keeps your limit growing.'],
  ['Where can I use it?', 'At any Tamarind partner store, in person or online. More stores are joining all the time.'],
];

// Fade sections in as they scroll into view.
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll('.lp-reveal');
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('in')); return undefined; }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { threshold: 0.15 });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

// The hero card tilts toward the pointer (desktop) and floats on its own (phones).
function TiltCard() {
  const ref = useRef(null);
  const onMove = (e) => {
    const el = ref.current;
    if (!el || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-y * 14).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(x * 18).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
  };
  const reset = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  };
  return (
    <div className="lp-card-stage" onPointerMove={onMove} onPointerLeave={reset}>
      <div className="lp-card" ref={ref}>
        <div className="lp-card-shine" />
        <div className="lp-card-top"><Wordmark size={24} /><span className="lp-card-tag">Pay in 4</span></div>
        <div className="lp-card-chip" />
        <div className="lp-card-num">•••• •••• •••• 4729</div>
        <div className="lp-card-bottom"><span>K. CHARLES</span><b>DEBIT</b></div>
      </div>
      <div className="lp-float lp-float-a">
        <Avatar name="Island Electronics" color="#2F6BFF" size={34} />
        <span><b>Island Electronics</b><small>EC$600 → 4 × EC$150</small></span>
      </div>
      <div className="lp-float lp-float-b">
        <span className="lp-tick"><Icon name="check" size={14} stroke={3} /></span>
        <span><b>Payment received</b><small>Paid from salary</small></span>
      </div>
    </div>
  );
}

// Same maths as the server (lib/longplans.js). Used until /api/plan-terms answers.
const FALLBACK_TERMS = { enabled: true, monthlyRatePct: 0, terms: [3, 6, 12, 18, 24].map((m) => ({ months: m, minCents: m >= 18 ? 200000 : m >= 12 ? 100000 : 50000 })) };
function monthly(financed, months, ratePct) {
  const interest = Math.round(financed * (ratePct / 100) * months);
  const total = financed + interest;
  return { interest, total, each: Math.floor(total / months) };
}

function Calculator({ cfg }) {
  const [amount, setAmount] = useState(600);
  const [mode, setMode] = useState('pay4');
  const [months, setMonths] = useState(6);
  const monthlyMode = cfg.enabled && mode === 'monthly';

  const cents = amount * 100;
  const down = Math.round(cents * 0.25);
  const rest = cents - down;
  const each = Math.floor(rest / 3);
  const payments = [down, each, each, rest - each * 2];
  const dates = useMemo(() => [0, 14, 28, 42].map((d) => {
    const t = new Date();
    t.setDate(t.getDate() + d);
    return d === 0 ? 'Today' : t.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }), []);
  const pct = ((amount - 50) / (5000 - 50)) * 100;
  const allowed = cfg.terms.filter((t) => cents >= t.minCents);
  const term = allowed.find((t) => t.months === months) || allowed[allowed.length - 1];
  const m = term ? monthly(rest, term.months, cfg.monthlyRatePct) : null;

  return (
    <div className="lp-calc">
      {cfg.enabled && (
        <div className="lp-mode" role="tablist" aria-label="Plan type">
          <button role="tab" aria-selected={!monthlyMode} className={!monthlyMode ? 'on' : ''} onClick={() => setMode('pay4')}>Pay in 4</button>
          <button role="tab" aria-selected={monthlyMode} className={monthlyMode ? 'on' : ''} onClick={() => setMode('monthly')}>Monthly</button>
        </div>
      )}
      <div className="lp-calc-top">
        <label htmlFor="lp-amount">If you spend</label>
        <output htmlFor="lp-amount" className="lp-calc-amount">{money(cents, { whole: true })}</output>
      </div>
      <input id="lp-amount" type="range" min="50" max="5000" step="10" value={amount}
        onChange={(e) => setAmount(Number(e.target.value))} style={{ '--pct': `${pct}%` }} />
      <div className="lp-calc-range"><span>EC$50</span><span>EC$5,000</span></div>

      {!monthlyMode ? (
        <>
          <ol className="lp-calc-plan">
            {payments.map((p, i) => (
              <li key={i} style={{ '--i': i }}>
                <span className="lp-pie" style={{ '--fill': `${(i + 1) * 25}%` }} />
                <b>{money(p)}</b>
                <small>{dates[i]}</small>
              </li>
            ))}
          </ol>
          <p className="lp-calc-note"><Icon name="check" size={15} stroke={2.6} /> Total interest: <b>EC$0.00</b></p>
        </>
      ) : (
        <>
          <div className="lp-terms">
            {cfg.terms.map((t) => (
              <button key={t.months} disabled={cents < t.minCents} className={term && term.months === t.months ? 'on' : ''}
                onClick={() => setMonths(t.months)}>{t.months} mo</button>
            ))}
          </div>
          {m ? (
            <div className="lp-monthly">
              <div><b>{money(m.each)}</b><span>a month for {term.months} months</span></div>
              <p>{money(down)} today, then {money(rest)} over {term.months} months. {m.interest > 0 ? `Interest ${money(m.interest)}, total ${money(down + m.total)}.` : 'No interest.'}</p>
            </div>
          ) : (
            <p className="lp-monthly-empty">Monthly plans start at {money(cfg.terms[0].minCents, { whole: true })}. Slide up to see them.</p>
          )}
          <p className="lp-calc-note muted-note">Longer plans are for bigger purchases: up to 12 months from {money(100000, { whole: true })}, up to 24 months from {money(200000, { whole: true })}.</p>
        </>
      )}
    </div>
  );
}

export default function Landing() {
  useReveal();
  const loggedIn = !!session.token;
  const [stores, setStores] = useState(FALLBACK_STORES);
  const [cfg, setCfg] = useState(FALLBACK_TERMS); // monthly plans on/off and rate, from the admin Settings page
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    fetch('/api/plan-terms').then((r) => (r.ok ? r.json() : Promise.reject())).then(setCfg).catch(() => {});
    fetch('/api/stores').then((r) => (r.ok ? r.json() : Promise.reject())).then((s) => s.length && setStores(s)).catch(() => {});
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const cta = loggedIn
    ? <Link to="/" className="lp-btn lp-btn-primary">Open the app <Icon name="chevron" size={18} /></Link>
    : <Link to="/signup" className="lp-btn lp-btn-primary">Sign up free <Icon name="chevron" size={18} /></Link>;

  return (
    <div className="lp">
      <div className="lp-bg" aria-hidden="true"><span className="orb o1" /><span className="orb o2" /><span className="orb o3" /><span className="grid" /></div>

      <header className={'lp-nav' + (scrolled ? ' scrolled' : '')}>
        <div className="lp-wrap lp-nav-inner">
          <Link to="/welcome" aria-label="Tamarind home"><Wordmark size={26} /></Link>
          <nav className="lp-links">
            <a href="#how">How it works</a>
            <a href="#calculator">Calculator</a>
            <a href="#stores">Stores</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="lp-nav-actions">
            {loggedIn ? (
              <Link to="/" className="lp-btn lp-btn-primary sm">Open app</Link>
            ) : (
              <>
                <Link to="/login" className="lp-btn lp-btn-ghost sm">Log in</Link>
                <Link to="/signup" className="lp-btn lp-btn-primary sm">Sign up</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="lp-hero lp-wrap">
        <div className="lp-hero-copy">
          <span className="lp-eyebrow"><span className="pulse" /> Now in Grenada</span>
          <h1>Buy it today.<br /><span className="grad">Pay in 4.</span></h1>
          <p className="lp-lead">The Tamarind Card splits your purchases at stores across Grenada into four interest-free payments, paid straight from your salary.</p>
          <div className="lp-ctas">
            {cta}
            {!loggedIn && <Link to="/login" className="lp-btn lp-btn-ghost">Log in</Link>}
          </div>
          <ul className="lp-trust">
            <li><Icon name="check" size={15} stroke={2.6} /> Pay in 4 interest-free</li>
            <li><Icon name="check" size={15} stroke={2.6} /> {cfg.enabled ? 'Up to 24 months' : 'No hidden fees'}</li>
            <li><Icon name="check" size={15} stroke={2.6} /> Apply in minutes</li>
          </ul>
        </div>
        <TiltCard />
      </section>

      <section id="stores" className="lp-stores" aria-label="Partner stores">
        <p className="lp-stores-title">Shop at partner stores across the island</p>
        <div className="lp-marquee">
          <div className="lp-marquee-track">
            {[...stores, ...stores].map((s, i) => (
              <span key={i} className="lp-store" aria-hidden={i >= stores.length}>
                <Avatar name={s.name} color={s.color} size={30} />{s.name}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section id="how" className="lp-section lp-wrap">
        <div className="lp-head lp-reveal">
          <span className="lp-kicker">How it works</span>
          <h2>From sign-up to shopping in three steps</h2>
        </div>
        <div className="lp-steps">
          {steps(cfg).map(([t, d], i) => (
            <div key={t} className="lp-step lp-reveal" style={{ '--d': `${i * 90}ms` }}>
              <span className="lp-step-n">{i + 1}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="calculator" className="lp-section lp-wrap lp-split">
        <div className="lp-head left lp-reveal">
          <span className="lp-kicker">See your plan</span>
          <h2>Know exactly what you will pay, and when</h2>
          <p className="lp-sub">Slide to any amount. Pay in 4 is a quarter today and three payments two weeks apart, with no interest.{cfg.enabled ? ' On bigger purchases, spread it monthly.' : ''} What you see is what you pay.</p>
        </div>
        <div className="lp-reveal" style={{ '--d': '120ms' }}><Calculator cfg={cfg} /></div>
      </section>

      <section className="lp-section lp-wrap">
        <div className="lp-head lp-reveal">
          <span className="lp-kicker">Why Tamarind</span>
          <h2>Built for the way Grenada gets paid</h2>
        </div>
        <div className="lp-features">
          {FEATURES.map(([icon, t, d], i) => (
            <div key={t} className="lp-feature lp-reveal" style={{ '--d': `${i * 80}ms` }}>
              <span className="lp-feature-icon"><Icon name={icon} size={22} /></span>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="faq" className="lp-section lp-wrap lp-faq-wrap">
        <div className="lp-head lp-reveal">
          <span className="lp-kicker">FAQ</span>
          <h2>Questions, answered</h2>
        </div>
        <div className="lp-faq lp-reveal">
          {faq(cfg).map(([qn, a]) => (
            <details key={qn}>
              <summary>{qn}<Icon name="chevron" size={18} /></summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-wrap">
        <div className="lp-final lp-reveal">
          <h2>Your next purchase, split four ways.</h2>
          <p>Apply in minutes. It's free.</p>
          <div className="lp-ctas center">
            {cta}
            {!loggedIn && <Link to="/login" className="lp-btn lp-btn-ghost">I have an account</Link>}
          </div>
        </div>
      </section>

      <footer className="lp-footer lp-wrap">
        <Wordmark size={20} />
        <p>Tamarind is in early access in Grenada. Plans are subject to approval and identity verification.</p>
        <p>© {new Date().getFullYear()} Tamarind</p>
      </footer>
    </div>
  );
}
