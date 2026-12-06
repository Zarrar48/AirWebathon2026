import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Logo } from '@/components/brand/Logo'
import { buttonClasses, IconButton } from '@/components/ui/Button'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useAuth } from '@/features/auth/AuthProvider'
import { HeroSchedule } from '@/features/landing/HeroSchedule'
import { ScoreBreakdown } from '@/features/landing/ScoreBreakdown'
import { Calculator } from '@/features/landing/Calculator'
import { Faq, type FaqItem } from '@/features/landing/Faq'
import { Reveal } from '@/features/landing/Reveal'
import { useDocumentTitle } from '@/hooks'
import { cn } from '@/utils/cn'

const navLinks = [{ href: '#how', label: 'How it works' }, { href: '#ranking', label: 'Ranking' }, { href: '#benefits', label: 'Benefits' }, { href: '#savings', label: 'Estimate' }, { href: '#faq', label: 'FAQ' }]

function Header() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const { session } = useAuth()
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <header className={cn('sticky top-0 z-40 pt-safe transition-[background-color,border-color,box-shadow] duration-200', scrolled || open ? 'border-b border-line bg-porcelain/92 shadow-sm backdrop-blur' : 'border-b border-transparent bg-transparent')}>
      <div className="container-nf flex h-14 items-center justify-between gap-4">
        <Link to="/" aria-label="NafaFlow home"><Logo variant="horizontal" className="h-8" /></Link>
        <nav aria-label="Sections" className="hidden items-center gap-1 lg:flex">
          {navLinks.map((l) => (
            <a key={l.href} href={l.href} className="group relative px-3 py-2 text-sm font-medium text-ink">
              {l.label}
              <span aria-hidden="true" className="absolute inset-x-3 bottom-1 h-px origin-left scale-x-0 bg-ink transition-transform duration-200 group-hover:scale-x-100" />
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          {session ? <Link to="/app/dashboard" className={buttonClasses('primary', 'sm')}>Open workspace</Link> : <>
            <Link to="/login" className={buttonClasses('ghost', 'sm')}>Log in</Link>
            <Link to="/register" className={buttonClasses('primary', 'sm')}>Create account</Link></>}
        </div>
        <IconButton className="lg:hidden" icon={open ? 'x' : 'menu'} label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)} />
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div id="mobile-menu" className="overflow-hidden lg:hidden" initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} transition={{ duration: 0.24, ease: [0.22, 0.61, 0.36, 1] }}>
            <div className="container-nf flex flex-col gap-1 border-t border-line pb-4 pt-2">
              {navLinks.map((l) => <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center border-b border-line font-medium">{l.label}</a>)}
              <div className="mt-3 grid grid-cols-2 gap-2">
                {session ? <Link to="/app/dashboard" className={`${buttonClasses('primary')} col-span-2`}>Open workspace</Link> : <>
                  <Link to="/login" className={buttonClasses('secondary')}>Log in</Link>
                  <Link to="/register" className={buttonClasses('primary')}>Create account</Link></>}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  )
}

const ticker = ['Cancel', 'Match', 'Offer', 'Claim', 'Measure']

function Ticker() {
  const items = [...ticker, ...ticker, ...ticker, ...ticker]
  return (
    <div aria-hidden="true" className="overflow-hidden border-y border-ink bg-ink py-2.5 text-porcelain">
      <div className="nf-marquee flex w-max">
        {[0, 1].map((n) => (
          <div key={n} className="flex shrink-0 items-center">
            {items.map((t, i) => <span key={`${n}-${i}`} className="flex items-center"><span className="display px-6 text-lg italic">{t}</span><span className="size-1.5 rotate-45 bg-accent" /></span>)}
          </div>
        ))}
      </div>
    </div>
  )
}

function SectionHead({ eyebrow, title, intro, light, className }: { eyebrow: string; title: string; intro?: string; light?: boolean; className?: string }) {
  return (
    <div className={cn('max-w-2xl', className)}>
      <p className={cn('eyebrow eyebrow-rule', light && '!text-accent')}>{eyebrow}</p>
      <h2 className="display mt-3 text-[clamp(1.75rem,1.2rem+1.9vw,2.7rem)] font-semibold leading-[1.1]">{title}</h2>
      {intro ? <p className={cn('mt-3', light ? 'text-accent/85' : 'text-muted')}>{intro}</p> : null}
    </div>
  )
}

const without = ['Staff stop work to phone the waitlist one name at a time', 'Nobody is sure who agreed to be contacted', 'Two customers can be promised the same slot', 'No record of what was actually won back']
const withFlow = ['One ranked list, with the reasons visible', 'Only customers who consented are ever matched', 'One live offer per slot, checked again at booking', 'At risk, recovered and realized value on one screen']

const steps: Array<{ n: string; title: string; body: string; visual: 'cancel' | 'match' | 'claim' }> = [
  { n: '01', title: 'A customer cancels', body: 'Record the cancellation with a reason. NafaFlow opens a recovery case and shows what is at risk.', visual: 'cancel' },
  { n: '02', title: 'The best match is ranked', body: 'Consented, waitlisted customers who fit the whole slot are scored by a rule you can read. You create a secure 15-minute offer link.', visual: 'match' },
  { n: '03', title: 'One tap claims the slot', body: 'The customer accepts on a private page. The slot books once, never twice, and the dashboard counts the estimated recovery.', visual: 'claim' },
]

function StepVisual({ kind }: { kind: 'cancel' | 'match' | 'claim' }) {
  if (kind === 'cancel') {
    return (
      <div className="border border-dashed border-danger bg-surface p-3 hatch">
        <p className="text-sm font-semibold text-muted line-through">Zoya · Hair Styling · 2:00 PM</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-danger"><Icon name="x" size={13} strokeWidth={2.6} />Cancelled · <span className="tnum">PKR 3,000</span> at risk</p>
      </div>
    )
  }
  if (kind === 'match') {
    return (
      <ul className="flex flex-col gap-2 border border-line bg-surface p-3 text-sm">
        {[['Mariam', 90], ['Hania', 70]].map(([n, s]) => (
          <li key={n} className="grid grid-cols-[3.6rem_1fr_1.5rem] items-center gap-2">
            <span className="font-semibold">{n}</span><span className="h-1.5 bg-blush"><span className="block h-full bg-action" style={{ width: `${s}%` }} /></span><span className="tnum text-right font-semibold">{s}</span>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <div className="flex items-center gap-3 border-l-4 border-success bg-success-soft p-3">
      <Icon name="check" size={18} strokeWidth={2.6} className="shrink-0 text-success" />
      <div><p className="text-sm font-semibold">Booked once · Mariam</p><p className="tnum text-xs text-success">+PKR 3,000 estimated recovered</p></div>
    </div>
  )
}

const benefits: Array<{ icon: IconName; title: string; body: string; span: string; tone: string }> = [
  { icon: 'search', title: 'Explainable matching', body: 'Every candidate shows exactly why it ranks where it does: service fit, availability, preferred team member, priority and time waiting. No black box.', span: 'lg:col-span-7', tone: 'bg-surface' },
  { icon: 'shield', title: 'Consent first', body: 'Only customers who agreed to be contacted are matched. NafaFlow never messages anyone on its own: you share the link.', span: 'lg:col-span-5', tone: 'bg-accent' },
  { icon: 'clock', title: 'Race-safe acceptance', body: 'Offers are sequential and time-limited. Two people cannot take the same slot, and a booking your team makes first always wins.', span: 'lg:col-span-5', tone: 'bg-blush' },
  { icon: 'trendingUp', title: 'Measured outcomes', body: 'See booking value at risk, recovered and realized, with a plain note that recovered value is an estimate, not payment received.', span: 'lg:col-span-7', tone: 'bg-surface' },
]

const faqs: FaqItem[] = [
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
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
      <Header />
      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div aria-hidden="true" className="grid-lines pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
          <div className="container-nf relative grid items-center gap-12 pb-16 pt-8 sm:pt-12 lg:grid-cols-[1.02fr_0.98fr] lg:gap-14 lg:pb-24 lg:pt-14">
            <div className="nf-stagger">
              <p className="eyebrow eyebrow-rule">Keep your revenue flowing</p>
              <h1 className="display mt-5 text-[clamp(2.3rem,1.4rem+3.6vw,4.3rem)] font-semibold leading-[1.04]">
                Turn <em className="nf-hl">empty appointments</em> into revenue.
              </h1>
              <p className="mt-6 max-w-xl text-[clamp(1.02rem,0.98rem+0.3vw,1.2rem)] text-muted">
                When a customer cancels, NafaFlow ranks your waitlist, creates a secure time-limited offer and measures what you recover. Built for independent salons, spas and studios.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/register" className={cn(buttonClasses('primary', 'lg'), 'group')}>Start recovering bookings<Icon name="arrowRight" size={18} className="transition-transform duration-200 group-hover:translate-x-1" /></Link>
                <a href="#how" className={buttonClasses('secondary', 'lg')}>See how it works</a>
              </div>
              <ul className="mt-9 grid max-w-xl gap-x-6 gap-y-2.5 border-t border-line pt-5 text-sm sm:grid-cols-2">
                {['Rule-based ranking you can read', 'Consent-first, nothing sent automatically', 'Secure offer links, 15 minutes', 'Booked once, never twice'].map((t) => (
                  <li key={t} className="flex items-start gap-2"><Icon name="check" size={16} strokeWidth={2.5} className="mt-0.5 shrink-0 text-success" />{t}</li>
                ))}
              </ul>
            </div>
            <div className="pr-3 lg:pl-4"><HeroSchedule /></div>
          </div>
        </section>
        <Ticker />

        {/* Problem */}
        <section className="container-nf py-16 sm:py-24" aria-labelledby="problem-h">
          <Reveal>
            <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
              <div>
                <p className="eyebrow eyebrow-rule">The problem</p>
                <h2 id="problem-h" className="display mt-3 text-[clamp(1.75rem,1.2rem+1.9vw,2.7rem)] font-semibold leading-[1.1]">A short-notice cancellation shouldn&rsquo;t mean an empty chair.</h2>
                <p className="mt-4 text-muted">By the time someone has phoned down the waitlist, the slot is usually gone. NafaFlow turns that scramble into one short, repeatable flow: <strong className="text-ink">cancel, match, offer, claim.</strong></p>
              </div>
              <div className="grid border border-ink sm:grid-cols-2">
                <div className="border-b border-ink bg-surface p-5 sm:border-b-0 sm:border-r">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Without NafaFlow</p>
                  <ul className="mt-4 flex flex-col gap-3">{without.map((t) => <li key={t} className="flex items-start gap-2.5 text-sm"><Icon name="x" size={16} strokeWidth={2.4} className="mt-0.5 shrink-0 text-danger" />{t}</li>)}</ul>
                </div>
                <div className="bg-accent p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ink">With NafaFlow</p>
                  <ul className="mt-4 flex flex-col gap-3">{withFlow.map((t) => <li key={t} className="flex items-start gap-2.5 text-sm"><Icon name="check" size={16} strokeWidth={2.6} className="mt-0.5 shrink-0 text-success" />{t}</li>)}</ul>
                </div>
              </div>
            </div>
          </Reveal>
        </section>

        {/* How it works */}
        <section id="how" className="border-y border-line bg-blush" aria-labelledby="how-h">
          <div className="container-nf py-16 sm:py-24">
            <Reveal><SectionHead eyebrow="How it works" title="Three steps from cancellation to a full day." className="[&_h2]:max-w-xl" /></Reveal>
            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-0">
              {steps.map((s, i) => (
                <li key={s.n} className="md:border-l md:border-line-strong md:px-7 md:first:border-l-0 md:first:pl-0 md:last:pr-0">
                  <Reveal delay={i * 0.1}>
                    <span className="display tnum text-6xl font-semibold leading-none text-rose [-webkit-text-stroke:1px_var(--nf-ink)] [-webkit-text-fill-color:transparent]">{s.n}</span>
                    <h3 className="display mt-4 text-[1.35rem] font-semibold leading-snug">{s.title}</h3>
                    <p className="mt-2 text-sm text-muted">{s.body}</p>
                    <div className="mt-5"><StepVisual kind={s.visual} /></div>
                  </Reveal>
                </li>
              ))}
            </ol>
            <p className="mt-8 text-xs text-muted">Cards show sample names and numbers for illustration.</p>
          </div>
        </section>

        {/* Explainable ranking */}
        <section id="ranking" className="bg-ink text-porcelain" aria-labelledby="rank-h">
          <div className="container-nf grid items-center gap-10 py-16 sm:py-24 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
            <Reveal>
              <p className="eyebrow eyebrow-rule !text-accent">Explainable by design</p>
              <h2 id="rank-h" className="display mt-3 text-[clamp(1.75rem,1.2rem+1.9vw,2.7rem)] font-semibold leading-[1.1]">Every ranking shows its working.</h2>
              <p className="mt-4 text-accent/85">Fifty points for the right service, twenty if the customer is free for the whole slot, then small boosts for a preferred team member, high priority and time spent waiting. The same inputs always give the same order.</p>
              <ul className="mt-6 flex flex-col gap-2.5 text-sm text-accent/90">
                {['A deterministic rule, not a trained model', 'Ties go to whoever has waited longest', 'Customers without consent never appear'].map((t) => <li key={t} className="flex gap-2.5"><Icon name="check" size={16} strokeWidth={2.5} className="mt-0.5 shrink-0 text-accent" />{t}</li>)}
              </ul>
            </Reveal>
            <Reveal delay={0.1}><ScoreBreakdown /></Reveal>
          </div>
        </section>

        {/* Benefits */}
        <section id="benefits" className="container-nf py-16 sm:py-24" aria-labelledby="ben-h">
          <Reveal><SectionHead eyebrow="Benefits" title="Less phoning around. More of the day filled." /></Reveal>
          <h2 id="ben-h" className="sr-only">Benefits</h2>
          <ul className="mt-10 grid gap-4 lg:grid-cols-12">
            {benefits.map((b, i) => (
              <li key={b.title} className={b.span}>
                <Reveal delay={(i % 2) * 0.08} className="h-full">
                  <div className={cn('group h-full border border-line p-6 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-ink hover:shadow-md', b.tone)}>
                    <span className="flex size-10 items-center justify-center border border-ink bg-porcelain transition-colors duration-200 group-hover:bg-ink group-hover:text-porcelain"><Icon name={b.icon} size={20} /></span>
                    <h3 className="display mt-5 text-[1.3rem] font-semibold">{b.title}</h3>
                    <p className="mt-2 max-w-md text-sm text-muted [.bg-accent_&]:text-ink">{b.body}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>

        {/* Calculator */}
        <section id="savings" className="border-y border-line bg-blush" aria-labelledby="calc-h">
          <div className="container-nf py-16 sm:py-24">
            <Reveal>
              <p className="eyebrow eyebrow-rule">Estimate</p>
              <h2 id="calc-h" className="display mt-3 max-w-2xl text-[clamp(1.75rem,1.2rem+1.9vw,2.7rem)] font-semibold leading-[1.1]">What could refilled slots be worth to you?</h2>
              <p className="mt-3 max-w-2xl text-muted">Enter your own numbers. A simple illustration of cancellations × average value × the share you assume you could refill.</p>
            </Reveal>
            <Reveal delay={0.08} className="mt-8"><Calculator /></Reveal>
          </div>
        </section>

        {/* Pricing */}
        <section className="container-nf py-16 sm:py-24" aria-labelledby="price-h">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
            <Reveal>
              <p className="eyebrow eyebrow-rule">Proposed pricing</p>
              <h2 id="price-h" className="display mt-3 text-[clamp(1.75rem,1.2rem+1.9vw,2.7rem)] font-semibold leading-[1.1]">One simple plan per business.</h2>
              <p className="mt-3 max-w-md text-muted">An illustrative proposal for this demo. There is no billing or checkout in NafaFlow today.</p>
            </Reveal>
            <Reveal delay={0.08}>
              <div className="border border-ink bg-surface">
                <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-ink bg-accent px-5 py-5 sm:px-6">
                  <p className="display tnum text-[2.6rem] font-semibold leading-none sm:text-5xl">PKR 2,999</p>
                  <p className="pb-1 text-sm">per business, per month<br /><span className="text-muted">proposed price</span></p>
                </div>
                <ul className="flex flex-col gap-2.5 px-6 py-5 text-sm">
                  {['Unlimited appointments and waitlist', 'Ranked recovery cases and secure offers', 'Dashboard with at-risk, recovered and realized value', 'Owner and staff roles'].map((t) => <li key={t} className="flex gap-2.5"><Icon name="check" size={16} strokeWidth={2.5} className="mt-0.5 shrink-0 text-success" />{t}</li>)}
                </ul>
                <div className="border-t border-line px-4 py-4 sm:px-6"><Link to="/register" className={cn(buttonClasses('primary', 'lg'), 'w-full px-4')}>Create a demo workspace</Link></div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t border-line bg-blush" aria-labelledby="faq-h">
          <div className="container-nf grid gap-10 py-16 sm:py-24 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
            <Reveal>
              <p className="eyebrow eyebrow-rule">FAQ</p>
              <h2 id="faq-h" className="display mt-3 text-[clamp(1.75rem,1.2rem+1.9vw,2.7rem)] font-semibold leading-[1.1]">Questions, answered plainly.</h2>
            </Reveal>
            <Reveal delay={0.06}><Faq items={faqs} /></Reveal>
          </div>
        </section>

        {/* Closing call to action */}
        <section className="bg-accent" aria-labelledby="cta-h">
          <div className="container-nf flex flex-col items-start justify-between gap-6 py-14 sm:py-16 md:flex-row md:items-center">
            <Reveal>
              <h2 id="cta-h" className="display text-[clamp(1.9rem,1.3rem+2.4vw,3.2rem)] font-semibold italic leading-[1.05]">Keep your revenue flowing.</h2>
              <p className="mt-2 text-ink/80">Turn cancellations into opportunities.</p>
            </Reveal>
            <Reveal delay={0.08}><Link to="/register" className={cn(buttonClasses('primary', 'lg'), 'group')}>Start recovering bookings<Icon name="arrowRight" size={18} className="transition-transform duration-200 group-hover:translate-x-1" /></Link></Reveal>
          </div>
        </section>
      </main>

      <footer className="bg-ink text-porcelain">
        <div className="container-nf grid gap-8 py-10 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div><Logo variant="horizontal" dark className="h-8" /><p className="mt-4 max-w-xs text-sm text-accent/80">Intelligent appointment and revenue recovery for independent salons, spas and studios.</p></div>
          <div className="text-sm"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent/70">Product</p><ul className="mt-3 flex flex-col gap-2 text-accent">{navLinks.slice(0, 4).map((l) => <li key={l.href}><a href={l.href} className="underline-offset-4 hover:underline">{l.label}</a></li>)}</ul></div>
          <div className="text-sm"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent/70">Account</p><ul className="mt-3 flex flex-col gap-2 text-accent"><li><Link to="/login" className="underline-offset-4 hover:underline">Log in</Link></li><li><Link to="/register" className="underline-offset-4 hover:underline">Create account</Link></li><li><Link to="/portal/login" className="underline-offset-4 hover:underline">For customers</Link></li></ul></div>
        </div>
        <div className="border-t border-porcelain/15"><p className="container-nf py-4 text-xs text-accent/70">Demo build for Air Webathon &rsquo;26. All demo data is synthetic.</p></div>
      </footer>
    </div>
  )
}
