
import Link from "next/link";
import { Bell, ChevronDown } from "lucide-react";
import { SignOutButton } from "@/app/sign-out-button";
import { MobileNavigation } from "./mobile-navigation";
import type { SidebarLink } from "./workspace-sidebar";

type WorkspaceTopbarProps = {
  firstName: string;
  lastName: string;
  email: string;
  roles: string[];
  unreadNotifications: number;
  links: SidebarLink[];
};

export function WorkspaceTopbar({
  firstName,
  lastName,
  email,
  roles,
  unreadNotifications,
  links,
}: WorkspaceTopbarProps) {
  const displayName = `${firstName} ${lastName}`.trim();
  const initials =
    `${firstName.slice(0, 1)}${lastName.slice(0, 1)}`.toUpperCase();

  return (
    <header className="portal-banner relative z-20 flex h-20 items-center justify-between px-4 text-white sm:px-7">
      <div className="flex items-center gap-3">
        <MobileNavigation
          links={links}
          unreadNotifications={unreadNotifications}
        />

        <div className="text-sm font-semibold tracking-wide text-white/90">
          <span className="hidden sm:block">Your learning workspace</span>
          <span className="sm:hidden">EIST CLASSROOM</span>
        </div>
      </div>

      <div className="ml-auto flex h-full items-center gap-2">
        <Link
          href="/notifications"
          aria-label={
            unreadNotifications > 0
              ? `Notifications, ${unreadNotifications} unread`
              : "Notifications"
          }
          className="relative flex size-10 items-center justify-center rounded-lg text-white/90 transition hover:bg-white/10"
        >
          <Bell size={19} />

          {unreadNotifications > 0 && (
            <span className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-[#d6ad2b] text-[9px] font-bold text-[#173c2a]">
              {unreadNotifications > 9
                ? "9+"
                : unreadNotifications}
            </span>
          )}
        </Link>

        <details className="group relative h-full">
          <summary className="flex h-full cursor-pointer list-none items-center gap-2 px-2 text-sm text-white transition hover:bg-black/10 sm:gap-3 sm:px-4 [&::-webkit-details-marker]:hidden">
            <span className="flex size-9 items-center justify-center rounded-full border border-white/60 bg-[#dcf2e3] text-xs font-bold text-[#004b2b]">
              {initials}
            </span>

            <span className="hidden sm:block">{firstName}</span>
            <ChevronDown size={15} className="text-white/70" />
          </summary>

          <div className="absolute right-0 top-[calc(100%-2px)] z-50 w-64 overflow-hidden rounded-b-xl border border-slate-200 bg-white py-2 text-sm text-slate-800 shadow-xl">
            <div className="border-b border-slate-100 px-4 py-3">
              <p className="font-semibold">{displayName}</p>
              <p className="mt-1 truncate text-xs text-slate-500">
                {email}
              </p>

              {roles.length > 0 && (
                <p className="mt-1 text-xs capitalize text-slate-500">
                  {roles.join(", ")}
                </p>
              )}
            </div>

            <Link
              href="/settings"
              className="block px-4 py-3 transition hover:bg-slate-50"
            >
              Profile and settings
            </Link>

            <Link
              href="/change-password"
              className="block px-4 py-3 transition hover:bg-slate-50"
            >
              Change password
            </Link>

            <div className="border-t border-slate-100 px-4 py-3">
              <SignOutButton />
            </div>
          </div>
        </details>
      </div>
    </header>
  );
}
