export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="none">
  <rect width="32" height="32" rx="8" fill="#C6613F"/>
  <path d="M9 9h11.5a3.5 3.5 0 0 1 0 7h-9a3.5 3.5 0 0 0 0 7H23" stroke="white" strokeWidth="2.1"/>
  <circle cx="9" cy="9" r="3" fill="white"/>
  <rect x="20" y="20" width="6" height="6" rx="1" fill="white"/>
</svg>
  );
}

export function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark size={size} />
      <span className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Flow Ledger</span>
    </span>
  );
}
