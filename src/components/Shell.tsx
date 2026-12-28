"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { logout } from "@/app/actions";
import { Icon } from "@/components/Icon";
import { LogoMark } from "@/components/Logo";
import type { SidebarClient } from "@/lib/loadTeam";
import { initials } from "@/lib/ui";

const stageDot: Record<string, string> = { collecting: "#9E9B93", draft: "#885110", approved: "#266448" };

function NavItem({ href, icon, label, active }: { href: string; icon: ReactNode; label: ReactNode; active: boolean }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[14px] transition ${active ? "bg-wash font-semibold text-action" : "text-charcoal hover:bg-black/[0.04]"}`}>
      {icon}
      <span className="truncate">{label}</span>
    </Link>
  );
}

function Account({ user }: { user: { name: string; email: string; role: string } }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {open ? (
        <div className="absolute bottom-12 left-0 right-0 z-50 overflow-hidden rounded-xl bg-white py-1 shadow-xl ring-1 ring-black/[0.08]">
          <p className="truncate px-3 py-2 text-[12px] text-muted">{user.email}</p>
          <form action={logout}>
            <button type="submit" className="w-full px-3 py-2 text-left text-[14px] text-[#A5362C] hover:bg-canvas">
              Sign out
            </button>
          </form>
        </div>
      ) : null}
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-black/[0.04]">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-action text-[11px] font-semibold text-white">{initials(user.name)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">{user.name}</span>
          <span className="block truncate text-[12px] text-muted">{user.role}</span>
        </span>
        <Icon name="arrow" className="h-3.5 w-3.5 -rotate-90 text-muted" />
      </button>
    </div>
  );
}

export function Shell({ user, clients, children }: { user: { name: string; email: string; role: string }; clients: SidebarClient[]; children: ReactNode }) {
  const path = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const active = clients.filter((c) => !c.archived);
  const archived = clients.filter((c) => c.archived);

  const sidebar = (
    <div className="flex h-full flex-col gap-1 p-3">
      <Link href="/" className="-mx-3 -mt-3 mb-4 flex items-center gap-3 bg-charcoal px-5 py-5 text-white">
        <LogoMark size={36} />
        <span className="text-xl font-semibold leading-tight tracking-tight">Flow Ledger
          <span className="mt-1 block text-xs font-normal tracking-normal text-canvas">Discovery workspace</span>
        </span>
      </Link>

      <NavItem href="/" active={path === "/"} label="Home" icon={<Icon name="sparkle" className="h-4 w-4" />} />

      <div className="mt-5 flex items-center justify-between px-2.5">
        <span className="text-[12px] font-semibold uppercase tracking-wide text-muted">Clients</span>
        <Link href="/?new=1" className="rounded p-0.5 text-muted hover:bg-black/[0.06] hover:text-ink" aria-label="New client" title="New client">
          <span className="text-action text-sm font-semibold">+ New client</span>
        </Link>
      </div>
      <nav className="mt-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {active.length === 0 ? <p className="px-2.5 py-1.5 text-[13px] text-muted">No clients yet</p> : null}
        {active.map((c) => (
          <NavItem
            key={c.id}
            href={`/clients/${c.id}`}
            active={path.startsWith(`/clients/${c.id}`)}
            label={<>
              <span className="block truncate">{c.name}</span>
              <span className="block text-xs font-normal text-muted">
                {c.analysing ? "Analysing…" : c.version ? `v${c.version} · ${c.stage === "draft" ? "Draft" : "Approved"}` : "Collecting"}
              </span>
            </>}
            icon={
              <span className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-line text-[9px] font-bold text-charcoal">
                {initials(c.name)}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#F7F7F5] ${c.analysing ? "animate-pulse" : ""}`}
                  style={{ background: c.analysing ? "#993F23" : stageDot[c.stage] }}
                />
              </span>
            }
          />
        ))}
        {archived.length ? (
          <details className="group pt-2" open={archived.some((c) => path.startsWith(`/clients/${c.id}`))}>
            <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1 text-[12px] font-semibold uppercase tracking-wide text-muted hover:text-charcoal">
              <span className="transition group-open:rotate-90">›</span> Archived ({archived.length})
            </summary>
            {archived.map((c) => (
              <NavItem
                key={c.id}
                href={`/clients/${c.id}`}
                active={path.startsWith(`/clients/${c.id}`)}
                label={c.name}
                icon={<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-line text-[9px] font-bold text-muted">{initials(c.name)}</span>}
              />
            ))}
          </details>
        ) : null}
      </nav>

      <div className="border-t border-black/[0.06] pt-2">
        <Account user={user} />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-black/[0.06] bg-white lg:block">{sidebar}</aside>

      <div className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-black/[0.06] bg-white/90 px-4 backdrop-blur lg:hidden">
        <button type="button" onClick={() => setMobileOpen(true)} aria-label="Open menu" className="text-ink">
          <svg viewBox="0 0 20 14" className="h-4 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M1 1h18M1 7h18M1 13h18" />
          </svg>
        </button>
        <LogoMark size={22} />
        <span className="text-[15px] font-semibold">Flow Ledger</span>
      </div>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 bg-black/30 lg:hidden" onClick={() => setMobileOpen(false)}>
          <aside
            className="h-full w-[280px] bg-white shadow-2xl"
            onClick={(e) => {
              e.stopPropagation();
              if ((e.target as HTMLElement).closest("a")) setMobileOpen(false);
            }}
          >
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="min-w-0">{children}</div>
    </div>
  );
}
