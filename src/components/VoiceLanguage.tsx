"use client";
export function VoiceLanguage({ value, onChange, compact }: { value: string; onChange: (value: string) => void; compact?: boolean }) {
  if (compact) {
    return (
      <select aria-label="Voice language" title="Voice language" value={value} onChange={event => onChange(event.target.value)}
        className="h-8 cursor-pointer rounded-lg bg-canvas px-2 text-[13px] font-medium text-charcoal outline-none hover:bg-line">
        <option value="en-US">English</option>
        <option value="pt-PT">Português</option>
      </select>
    );
  }
  return <label className="inline-flex items-center gap-1 text-xs">
    Voice language
    <select value={value} onChange={event => onChange(event.target.value)} className="rounded border bg-white p-1">
      <option value="en-US">English</option>
      <option value="pt-PT">Português (Portugal)</option>
    </select>
  </label>;
}
