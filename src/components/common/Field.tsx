import { forwardRef, type InputHTMLAttributes } from 'react'

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }

const Field = forwardRef<HTMLInputElement, Props>(({ label, hint, id, ...rest }, ref) => {
  const fieldId = id ?? label.toLowerCase().replace(/\s+/g, '-')
  return (
    <label htmlFor={fieldId} className="block">
      <span className="mb-1.5 flex items-baseline justify-between">
        <span className="text-sm font-medium text-bone">{label}</span>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </span>
      <input
        ref={ref}
        id={fieldId}
        {...rest}
        className="w-full rounded-xl border border-line bg-white/[0.03] px-4 py-3 text-sm text-bone placeholder:text-muted/60 outline-none transition-colors focus:border-signal/60 focus:bg-white/[0.05]"
      />
    </label>
  )
})

Field.displayName = 'Field'
export default Field
