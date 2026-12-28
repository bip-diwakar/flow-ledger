"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "@/components/Icon";

// Small iOS-style kit: navigation bar, grouped sections, rows, segmented control, sheet.

export function NavBar({ left, title, right }: { left?: ReactNode; title?: ReactNode; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-black/[0.08] bg-[#F9F9F9]/80 backdrop-blur-xl">
      <div className="mx-auto grid h-12 max-w-3xl grid-cols-[1fr_auto_1fr] items-center px-4">
        <div className="flex min-w-0 items-center">{left}</div>
        <div className="truncate text-center text-[17px] font-semibold">{title}</div>
        <div className="flex items-center justify-end gap-1">{right}</div>
      </div>
    </header>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="-ml-1.5 flex items-center gap-0.5 text-[17px] text-action">
      <svg viewBox="0 0 12 20" className="h-[20px] w-[12px]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 2L2 10l8 8" />
      </svg>
      <span className="ml-1 truncate">{label}</span>
    </Link>
  );
}

export function NavButton({ icon, label, onClick, disabled }: { icon: string; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="flex h-9 w-9 items-center justify-center rounded-full text-action transition active:bg-black/5 disabled:text-[#9E9B93]"
    >
      <Icon name={icon} className="h-[22px] w-[22px]" />
    </button>
  );
}

export function Section({ header, footer, children }: { header?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-7">
      {header ? <h2 className="mb-1.5 px-4 text-[13px] uppercase tracking-wide text-muted">{header}</h2> : null}
      <div className="overflow-hidden rounded-xl bg-white">{children}</div>
      {footer ? <p className="mt-1.5 px-4 text-[13px] leading-snug text-muted">{footer}</p> : null}
    </section>
  );
}

type RowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  href?: string;
  onClick?: () => void;
  chevron?: boolean;
  tone?: "default" | "action" | "danger";
};

export function Row({ title, subtitle, leading, trailing, href, onClick, chevron, tone = "default" }: RowProps) {
  const color = tone === "action" ? "text-action" : tone === "danger" ? "text-[#A5362C]" : "text-ink";
  const body = (
    <>
      {leading ? <span className="shrink-0">{leading}</span> : null}
      <span className="flex min-w-0 flex-1 items-center gap-3 border-b border-black/[0.08] py-[11px] pr-4 group-last:border-b-0">
        <span className="min-w-0 flex-1">
          <span className={`block text-[17px] leading-snug ${color}`}>{title}</span>
          {subtitle ? <span className="mt-0.5 block text-[15px] leading-snug text-muted">{subtitle}</span> : null}
        </span>
        {trailing ? <span className="shrink-0 text-[17px] text-muted">{trailing}</span> : null}
        {chevron ? (
          <svg viewBox="0 0 8 14" className="h-[14px] w-[8px] shrink-0 text-[#C4C4C7]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1.5 1.5L6.5 7l-5 5.5" />
          </svg>
        ) : null}
      </span>
    </>
  );
  const className = "group flex w-full items-center gap-3 pl-4 text-left transition active:bg-line";
  if (href) return <Link href={href} className={className}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={className}>{body}</button>;
  return <div className={className}>{body}</div>;
}

export function IconTile({ icon, color }: { icon: string; color: string }) {
  return (
    <span className="flex h-[30px] w-[30px] items-center justify-center rounded-[7px] text-white" style={{ background: color }}>
      <Icon name={icon} className="h-[17px] w-[17px]" />
    </span>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: ReactNode }[]; onChange: (id: T) => void }) {
  return (
    <div className="flex rounded-[9px] bg-[#767680]/[0.12] p-[2px]">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-w-0 flex-1 whitespace-nowrap rounded-[7px] px-1 py-[6px] text-[13px] font-semibold transition ${
            value === o.id ? "bg-white text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)]" : "text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Sheet({ title, onClose, children, action }: { title: string; onClose: () => void; children: ReactNode; action?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    const overflow = document.body.style.overflow;
    modal.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-inherit open:flex open:items-end open:justify-center backdrop:bg-black/40 sm:p-6 sm:open:items-center"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[14px] bg-canvas shadow-2xl sm:rounded-[14px]">
        <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-black/[0.08] bg-[#F9F9F9] px-4 py-3">
          <button type="button" onClick={onClose} className="justify-self-start text-[17px] text-action">
            Close
          </button>
          <span className="truncate px-2 text-[17px] font-semibold">{title}</span>
          <span className="justify-self-end">{action}</span>
        </div>
        <div className="overflow-y-auto px-4 pb-8 pt-1">{children}</div>
      </div>
    </dialog>
  );
}

export function Pill({ children, color }: { children: ReactNode; color: string }) {
  return (
    <span className="inline-flex items-center rounded-full px-2 py-[2px] text-[12px] font-semibold" style={{ background: `${color}1F`, color }}>
      {children}
    </span>
  );
}

export function PrimaryButton({ children, onClick, type = "button", disabled }: { children: ReactNode; onClick?: () => void; type?: "button" | "submit"; disabled?: boolean }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="w-full rounded-xl bg-action py-3 text-[17px] font-semibold text-white transition active:bg-[#76321B] disabled:bg-action/40"
    >
      {children}
    </button>
  );
}
