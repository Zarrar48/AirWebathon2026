import { useId, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Icon } from '@/components/ui/Icon'
import { cn } from '@/utils/cn'

export interface FaqItem { q: string; a: string }

// One-open accordion with animated height; buttons expose aria-expanded and control their panel
export function Faq({ items }: { items: FaqItem[] }) {
  const base = useId()
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="border-t border-ink">
      {items.map((f, i) => {
        const isOpen = open === i
        return (
          <div key={f.q} className="border-b border-line-strong">
            <h3>
              <button
                type="button" id={`${base}-b${i}`} aria-expanded={isOpen} aria-controls={`${base}-p${i}`} onClick={() => setOpen(isOpen ? null : i)}
                className="group flex min-h-14 w-full items-center justify-between gap-6 py-3 text-left"
              >
                <span className="display text-[1.15rem] font-semibold leading-snug">{f.q}</span>
                <span className={cn('flex size-7 shrink-0 items-center justify-center border border-line-strong transition-colors', isOpen ? 'bg-ink text-porcelain' : 'bg-surface group-hover:bg-accent')}>
                  <Icon name="plusMinus" size={14} className={cn('transition-transform duration-200', isOpen && 'rotate-45')} />
                </span>
              </button>
            </h3>
            <AnimatePresence initial={false}>
              {isOpen ? (
                <motion.div
                  id={`${base}-p${i}`} role="region" aria-labelledby={`${base}-b${i}`} className="overflow-hidden"
                  initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.26, ease: [0.22, 0.61, 0.36, 1] }}
                >
                  <p className="max-w-2xl pb-5 text-muted">{f.a}</p>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        )
      })}
    </div>
  )
}
