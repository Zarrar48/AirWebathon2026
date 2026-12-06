import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '@/components/brand/Logo'
import { buttonClasses, IconButton } from '@/components/ui/Button'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useAuth } from '@/features/auth/AuthProvider'
import { RecoveryPanel } from '@/features/landing/RecoveryPanel'
import { Calculator } from '@/features/landing/Calculator'
import { useDocumentTitle } from '@/hooks'

const navLinks = [{ href: '#how', label: 'How it works' }, { href: '#benefits', label: 'Benefits' }, { href: '#savings', label: 'Estimate' }, { href: '#faq', label: 'FAQ' }]

function Header() {
  const [open, setOpen] = useState(false)
  const { session } = useAuth()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-porcelain/95 pt-safe backdrop-blur">
      <div className="container-nf flex h-16 items-center justify-between gap-4">
        <Link to="/" aria-label="NafaFlow home"><Logo variant="horizontal" /></Link>
        <nav aria-label="Sections" className="hidden items-center gap-1 md:flex">
          {navLinks.map((l) => <a key={l.href} href={l.href} className="rounded-md px-3 py-2 text-sm font-medium text-ink hover:bg-blush">{l.label}</a>)}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          {session ? <Link to="/app/dashboard" className={buttonClasses('primary', 'sm')}>Open workspace</Link> : <>
            <Link to="/login" className={buttonClasses('ghost', 'sm')}>Log in</Link>
            <Link to="/register" className={buttonClasses('primary', 'sm')}>Create account</Link></>}
        </div>
        <IconButton className="md:hidden" icon={open ? 'x' : 'menu'} label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)} />
      </div>
      {open ? (
        <div id="mobile-menu" className="container-nf flex flex-col gap-1 border-t border-line pb-4 pt-2 md:hidden">
          {navLinks.map((l) => <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-md px-2 font-medium hover:bg-blush">{l.label}</a>)}
          <div className="mt-2 grid grid-cols-2 gap-2">
            {session ? <Link to="/app/dashboard" className={`${buttonClasses('primary')} col-span-2`}>Open workspace</Link> : <>
              <Link to="/login" className={buttonClasses('secondary')}>Log in</Link>
              <Link to="/register" className={buttonClasses('primary')}>Create account</Link></>}
          </div>
        </div>
      ) : null}
    </header>
  )
}

const steps: Array<{ n: string; icon: IconName; title: string; body: string }> = [
  { n: '01', icon: 'calendar', title: 'A customer cancels', body: 'Record the cancellation in one step. NafaFlow opens a recovery case for the slot and shows what is at risk.' },
  { n: '02', icon: 'recovery', title: 'The best match is ranked', body: 'Waitlisted customers who agreed to be contacted and fit the whole slot are scored with a visible, rule-based formula. You create a secure 15-minute offer link and share it.' },
  { n: '03', icon: 'check', title: 'One tap claims the slot', body: 'The customer accepts on a private page. The slot books once, never twice, and your dashboard shows the estimated revenue recovered.' },
]

const benefits: Array<{ icon: IconName; title: string; body: string }> = [
  { icon: 'search', title: 'Explainable matching', body: 'Every ranked candidate shows exactly why: service fit, availability, preferred team member, priority and time waiting. No black box.' },
  { icon: 'shield', title: 'Consent first', body: 'Only customers who agreed to be contacted are ever matched. NafaFlow never messages anyone on its own: you share the link.' },
  { icon: 'clock', title: 'Race-safe acceptance', body: 'Offers are sequential and time-limited. Two people cannot take the same slot, and a staff booking made first always wins.' },
  { icon: 'trendingUp', title: 'Measured outcomes', body: 'See booking value at risk, recovered and realized, with a plain-language note that recovered value is an estimate, not payment received.' },
]

const faqs = [
  { q: 'Does NafaFlow message my customers?', a: 'No. NafaFlow creates a secure, time-limited offer link and shows it to your team. You decide how to share it. Nothing is sent automatically.' },
  { q: 'Is this artificial intelligence?', a: 'No. Matching uses a deterministic, rule-based score that you can read and verify. There is no trained model and no external AI service.' },
  { q: 'How is recovered revenue measured?', a: 'Recovered booking value is the price of appointments rebooked into cancelled slots. It is an estimate of rebooked revenue, not money received. Realized value counts only recovered appointments marked completed.' },
  { q: 'What happens if two people want the same slot?', a: 'Only one offer is active per slot at a time, and acceptance is checked again on the server. If the slot has been filled, the second person is told it is no longer available.' },
  { q: 'Who is it for?', a: 'Independent salons, spas, beauty studios and similar appointment businesses. It does not handle medical records or online payments.' },
]

export default function LandingPage() {
  useDocumentTitle('Keep your revenue flowing')
  return (
    <div>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
      <Header />
      <main id="main">
        <section className="grain border-b border-line">
          <div className="container-nf grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
            <div>
              <p className="eyebrow">Keep your revenue flowing</p>
              <h1 className="display mt-4 text-[clamp(2.4rem,1.6rem+4vw,4.4rem)] font-semibold leading-[1.05]">Turn empty appointments into revenue.</h1>
              <p className="mt-5 max-w-xl text-[clamp(1.05rem,1rem+0.3vw,1.2rem)] text-muted">When a customer cancels, NafaFlow ranks your waitlist, creates a secure time-limited offer and measures what you recover. Built for independent salons, spas and studios.</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/register" className={buttonClasses('primary', 'lg')}>Start recovering bookings<Icon name="arrowRight" size={18} /></Link>
                <a href="#how" className={buttonClasses('secondary', 'lg')}>See how it works</a>
              </div>
              <p className="mt-4 text-sm text-muted">Turn cancellations into opportunities.</p>
            </div>
            <RecoveryPanel />
          </div>
        </section>

        <section className="container-nf py-16 sm:py-20" aria-labelledby="problem-h">
          <div className="grid gap-8 lg:grid-cols-2 lg:gap-16">
            <div>
              <p className="eyebrow">The problem</p>
              <h2 id="problem-h" className="display mt-3 text-[clamp(1.7rem,1.3rem+1.6vw,2.6rem)] font-semibold leading-tight">A short-notice cancellation usually means an empty chair.</h2>
            </div>
            <div className="flex flex-col gap-4 text-lg text-muted">
              <p>Your team stops what they are doing to phone the waitlist one name at a time, hoping someone is free. By the time it works, the slot is gone.</p>
              <p className="text-ink">NafaFlow turns that scramble into a short, repeatable workflow: <strong>cancel, match, offer, claim.</strong></p>
            </div>
          </div>
        </section>

        <section id="how" className="border-y border-line bg-blush" aria-labelledby="how-h">
          <div className="container-nf py-16 sm:py-20">
            <p className="eyebrow">How it works</p>
            <h2 id="how-h" className="display mt-3 max-w-2xl text-[clamp(1.7rem,1.3rem+1.6vw,2.6rem)] font-semibold leading-tight">Three steps from cancellation to a full day.</h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {steps.map((s) => (
                <li key={s.n} className="border-t-2 border-action pt-5">
                  <div className="flex items-center justify-between"><span className="display text-3xl text-action">{s.n}</span><span className="flex size-11 items-center justify-center rounded-full bg-accent"><Icon name={s.icon} size={22} /></span></div>
                  <h3 className="display mt-4 text-xl font-semibold">{s.title}</h3>
                  <p className="mt-2 text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="benefits" className="container-nf py-16 sm:py-20" aria-labelledby="ben-h">
          <p className="eyebrow">Benefits</p>
          <h2 id="ben-h" className="display mt-3 max-w-2xl text-[clamp(1.7rem,1.3rem+1.6vw,2.6rem)] font-semibold leading-tight">Less phoning around. More of the day filled.</h2>
          <ul className="mt-10 divide-y divide-line border-y border-line">
            {benefits.map((b) => (
              <li key={b.title} className="grid gap-3 py-6 sm:grid-cols-[2.5rem_14rem_1fr] sm:gap-6">
                <Icon name={b.icon} size={26} className="text-action" />
                <h3 className="display text-xl font-semibold">{b.title}</h3>
                <p className="text-muted">{b.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="savings" className="border-y border-line bg-blush" aria-labelledby="calc-h">
          <div className="container-nf py-16 sm:py-20">
            <p className="eyebrow">Estimate</p>
            <h2 id="calc-h" className="display mt-3 max-w-2xl text-[clamp(1.7rem,1.3rem+1.6vw,2.6rem)] font-semibold leading-tight">What could refilled slots be worth to you?</h2>
            <p className="mt-3 max-w-2xl text-muted">Enter your own numbers. This is a simple illustration of cancellations × average value × the share you assume you could refill.</p>
            <div className="mt-8"><Calculator /></div>
          </div>
        </section>

        <section className="container-nf py-16 sm:py-20" aria-labelledby="price-h">
          <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-center lg:gap-16">
            <div>
              <p className="eyebrow">Proposed pricing</p>
              <h2 id="price-h" className="display mt-3 text-[clamp(1.7rem,1.3rem+1.6vw,2.6rem)] font-semibold leading-tight">One simple plan per business.</h2>
              <p className="mt-3 text-muted">Illustrative proposal for this demo. There is no billing or checkout in NafaFlow today.</p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-6 shadow-sm sm:p-8">
              <p className="display tnum text-5xl font-semibold">PKR 2,999<span className="text-lg font-normal text-muted"> / month</span></p>
              <p className="mt-1 text-sm text-muted">Proposed price per business</p>
              <ul className="mt-5 flex flex-col gap-2">
                {['Unlimited appointments and waitlist', 'Ranked recovery cases and secure offers', 'Dashboard with at-risk, recovered and realized value', 'Owner and staff roles'].map((t) => <li key={t} className="flex gap-2"><Icon name="check" size={18} className="mt-1 shrink-0 text-success" />{t}</li>)}
              </ul>
              <Link to="/register" className={`${buttonClasses('primary', 'lg')} mt-6 w-full`}>Create a free demo workspace</Link>
            </div>
          </div>
        </section>

        <section id="faq" className="border-t border-line bg-blush" aria-labelledby="faq-h">
          <div className="container-nf max-w-3xl py-16 sm:py-20">
            <p className="eyebrow">FAQ</p>
            <h2 id="faq-h" className="display mt-3 text-[clamp(1.7rem,1.3rem+1.6vw,2.6rem)] font-semibold leading-tight">Questions, answered plainly.</h2>
            <div className="mt-8 divide-y divide-line-strong border-y border-line-strong">
              {faqs.map((f) => (
                <details key={f.q} className="group py-4">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden">{f.q}<Icon name="chevronDown" className="shrink-0 transition-transform group-open:rotate-180" /></summary>
                  <p className="mt-2 text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <footer className="bg-ink text-porcelain">
        <div className="container-nf flex flex-col gap-6 py-10 sm:flex-row sm:items-end sm:justify-between">
          <div><Logo variant="horizontal" dark /><p className="mt-3 text-sm text-accent">Keep your revenue flowing.</p></div>
          <div className="text-sm text-accent sm:text-right">
            <p className="flex gap-4 sm:justify-end"><Link to="/login" className="underline underline-offset-4">Log in</Link><Link to="/register" className="underline underline-offset-4">Create account</Link></p>
            <p className="mt-2 max-w-sm">Demo build for Air Webathon &rsquo;26. All demo data is synthetic.</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
