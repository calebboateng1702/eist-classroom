"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  X,
  LayoutDashboard,
} from "lucide-react";
import type { SidebarLink } from "./workspace-sidebar";

type MobileNavigationProps = {
  links: SidebarLink[];
  unreadNotifications: number;
};

export function MobileNavigation({
  links,
  unreadNotifications,
}: MobileNavigationProps) {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const closeMenu = () => setIsOpen(false);

  return (
    <>
      <button
        type="button"
        aria-label={isOpen ? "Close navigation menu" : "Open navigation menu"}
        aria-expanded={isOpen}
        aria-controls="eist-mobile-navigation"
        onClick={() => setIsOpen((current) => !current)}
        className="flex size-10 shrink-0 items-center justify-center rounded-lg text-white transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d6ad2b] lg:hidden"
      >
        {isOpen ? <X size={22} /> : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="size-[22px]"
          >
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        )}
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-[100] lg:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={closeMenu}
            className="absolute inset-0 h-full w-full bg-black/55"
          />

          <nav
            id="eist-mobile-navigation"
            aria-label="Mobile navigation"
            className="absolute inset-y-0 left-0 flex w-[min(20rem,86vw)] flex-col overflow-y-auto bg-[#0e2a1c] text-white shadow-2xl"
          >
            <div className="flex h-20 shrink-0 items-center gap-3 border-b border-white/10 px-5">
              <span className="flex size-10 items-center justify-center rounded-lg bg-[#d6ad2b] text-[#173c2a]">
                <LayoutDashboard size={21} />
              </span>
              <span className="text-sm font-bold tracking-wide">
                EIST CLASSROOM
              </span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={closeMenu}
                className="ml-auto flex size-10 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white"
              >
                <X size={21} />
              </button>
            </div>

            <p className="px-5 pb-2 pt-6 text-[10px] font-bold uppercase tracking-[0.15em] text-white/45">
              Main menu
            </p>

            <div className="flex-1 space-y-1 px-3 pb-6">
              <Link
                href="/"
                onClick={closeMenu}
                className="flex min-h-12 items-center gap-3 rounded-lg bg-white/10 px-4 text-sm font-semibold text-white"
              >
                <LayoutDashboard size={18} />
                Dashboard
              </Link>

              {links.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={closeMenu}
                  className="flex min-h-12 items-center gap-3 rounded-lg px-4 text-sm text-white/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#d6ad2b]"
                >
                  <Icon size={18} />
                  <span className="min-w-0 flex-1">{label}</span>

                  {href === "/notifications" && unreadNotifications > 0 && (
                    <span className="rounded-full bg-[#d6ad2b] px-2 py-0.5 text-[10px] font-bold text-[#173c2a]">
                      {unreadNotifications > 99
                        ? "99+"
                        : unreadNotifications}
                    </span>
                  )}
                </Link>
              ))}
            </div>

            <div className="shrink-0 border-t border-white/10 px-5 py-4 text-xs font-medium text-white/60">
              Secure learning workspace
            </div>
          </nav>
        </div>
      )}
    </>
  );
}
