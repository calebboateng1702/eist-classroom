
import Link from "next/link";
import {
  GraduationCap,
  LayoutDashboard,
  ShieldCheck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type SidebarLink = {
  href: string;
  label: string;
  icon: LucideIcon;
};

type WorkspaceSidebarProps = {
  links: SidebarLink[];
  unreadNotifications: number;
};

export function WorkspaceSidebar({
  links,
  unreadNotifications,
}: WorkspaceSidebarProps) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] flex-col overflow-hidden border-r border-slate-200 bg-white lg:flex">
      <Link
        href="/"
        className="flex h-20 shrink-0 items-center gap-3 border-b border-[#d6ad2b] bg-[#004b2b] px-6 text-white"
        aria-label="EIST Classroom dashboard"
      >
        <span className="flex size-10 items-center justify-center text-[#f2d879]">
          <GraduationCap size={30} strokeWidth={1.8} />
        </span>
        <span className="text-sm font-bold tracking-wide">
          EIST CLASSROOM
        </span>
      </Link>

      <p className="px-6 pb-3 pt-6 text-[10px] font-bold uppercase tracking-[0.15em] text-slate-400">
        Main menu
      </p>

      <nav
        aria-label="Main navigation"
        className="dashboard-sidebar-nav min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-4"
      >
        <Link
          href="/"
          aria-current="page"
          className="flex h-11 items-center gap-3 rounded-lg bg-[#e7f4eb] px-4 text-sm font-semibold text-[#006b3f]"
        >
          <LayoutDashboard size={18} />
          Dashboard
        </Link>

        {links.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-11 items-center gap-3 rounded-lg px-4 text-sm text-slate-600 transition hover:bg-[#eff8f2] hover:text-[#005531]"
          >
            <Icon size={18} strokeWidth={1.9} />
            <span className="flex-1">{label}</span>

            {href === "/notifications" && unreadNotifications > 0 && (
              <span className="rounded-full bg-[#006b3f] px-2 py-0.5 text-[10px] font-semibold text-white">
                {unreadNotifications > 99
                  ? "99+"
                  : unreadNotifications}
              </span>
            )}
          </Link>
        ))}
      </nav>

      <div className="border-t border-slate-100 px-6 py-4">
        <span className="flex items-center gap-2 text-xs font-semibold text-[#005531]">
          <ShieldCheck size={15} />
          Secure learning workspace
        </span>
      </div>
    </aside>
  );
}
