
import Link from "next/link";
import { Menu, LayoutDashboard } from "lucide-react";
import type { SidebarLink } from "./workspace-sidebar";

type MobileNavigationProps = {
  links: SidebarLink[];
  unreadNotifications: number;
};

export function MobileNavigation({
  links,
  unreadNotifications,
}: MobileNavigationProps) {
  return (
    <details className="relative lg:hidden">
      <summary
        aria-label="Open navigation menu"
        className="flex size-10 cursor-pointer list-none items-center justify-center rounded-lg text-white transition hover:bg-white/10 [&::-webkit-details-marker]:hidden"
      >
        <Menu size={22} />
      </summary>

      <nav
        aria-label="Mobile navigation"
        className="absolute left-0 top-12 z-50 max-h-[75vh] w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-2 text-slate-800 shadow-xl"
      >
        <Link
          href="/"
          className="flex items-center gap-3 bg-[#e7f4eb] px-4 py-3 text-sm font-semibold text-[#006b3f]"
        >
          <LayoutDashboard size={18} />
          Dashboard
        </Link>

        {links.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex items-center gap-3 px-4 py-3 text-sm transition hover:bg-[#eff8f2]"
          >
            <Icon size={18} />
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
    </details>
  );
}
