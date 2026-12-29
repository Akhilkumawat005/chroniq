interface ChroniqLogoProps {
  readonly compact?: boolean;
}

/**
 * Minimalist geometric Chroniq monogram: crisp open C-ring + chamfered diamond core.
 * Theme-adaptive via CSS tokens — strictly zero inline style= attributes.
 */
export function ChroniqLogo({ compact = false }: ChroniqLogoProps) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap">
      <svg
        viewBox="0 0 32 32"
        width="28"
        height="28"
        aria-hidden="true"
        className="h-7 w-7 shrink-0"
      >
        <rect width="32" height="32" rx="8" className="cq-logo-bg" />
        <path
          d="M22.2 10.8a8 8 0 1 0 0 10.4"
          fill="none"
          strokeWidth="3.2"
          strokeLinecap="butt"
          className="cq-logo-ring"
        />
        <rect
          x="13.75"
          y="13.75"
          width="4.5"
          height="4.5"
          rx="0.8"
          transform="rotate(45 16 16)"
          className="cq-logo-core"
        />
        <circle cx="23.2" cy="16" r="1.5" className="cq-logo-dot" />
      </svg>
      {!compact && (
        <span className="font-display text-[15px] font-semibold tracking-tight">
          Chroniq
        </span>
      )}
    </span>
  );
}
