import Reveal from './Reveal'

export default function SectionHead({
  index,
  eyebrow,
  title,
  intro,
  align = 'left',
}: {
  index?: string
  eyebrow: string
  title: React.ReactNode
  intro?: string
  align?: 'left' | 'center'
}) {
  return (
    <div
      className={align === 'center' ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}
    >
      <Reveal className="mb-4 flex items-center gap-3">
        {index && (
          <span className="font-mono text-xs text-signal/70">{index}</span>
        )}
        <span className="hairline w-8" />
        <span className="eyebrow">{eyebrow}</span>
      </Reveal>
      <Reveal delay={0.05}>
        <h2 className="font-display text-[clamp(1.9rem,4vw,3.2rem)] font-semibold leading-[1.02] text-bone">
          {title}
        </h2>
      </Reveal>
      {intro && (
        <Reveal delay={0.1}>
          <p
            className={
              'mt-5 text-[15px] leading-relaxed text-muted ' +
              (align === 'center' ? 'mx-auto max-w-xl' : 'max-w-xl')
            }
          >
            {intro}
          </p>
        </Reveal>
      )}
    </div>
  )
}
