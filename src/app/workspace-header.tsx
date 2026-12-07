import { Bell, GraduationCap } from "lucide-react";
import Link from "next/link";
import { MobileNav, SidebarNav, UserMenu } from "@/app/app-nav";
import { getCurrentUser } from "@/lib/current-user";
import { navGroups, visibleNavItems } from "@/lib/navigation";
import { prisma } from "@/lib/prisma";

/**
 * The workspace chrome shared by every signed-in page: a fixed sidebar on
 * desktop (a drawer on mobile) and a top bar with the page title,
 * notifications and the account menu. Pages keep rendering
 * <WorkspaceHeader subtitle="..." /> exactly as before; `subtitle` is the page
 * title shown in the top bar.
 */
export async function WorkspaceHeader({ subtitle }: { subtitle: string }) {
  const user = await getCurrentUser();
  const permissions = new Set(user?.permissions ?? []);
  const unread = user
    ? await prisma.notification.count({ where: { userId: user.id, readAt: null } })
    : 0;
  const items = visibleNavItems(permissions).map(({ href, label, group, icon }) => ({
    href,
    label,
    group,
    icon,
  }));

  const name = user ? `${user.firstName} ${user.lastName}`.trim() : "";
  const initials = user
    ? `${user.firstName.slice(0, 1)}${user.lastName.slice(0, 1)}`.toUpperCase()
    : "";
  const roleLabel = (user?.roles ?? [])
    .map((role) => role.replaceAll("_", " ").toLowerCase())
    .join(", ");

  return (
    <>
      <aside className="app-sidebar">
        <Link href="/" className="app-brand" aria-label="EIST Classroom dashboard">
          <span className="app-brand-mark">
            <GraduationCap size={20} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="app-brand-copy"><span className="app-brand-name">EIST Classroom</span><span className="app-brand-caption">Department learning portal</span></span>
        </Link>
        <SidebarNav items={items} groups={navGroups} unread={unread} />
      </aside>

      <header className="app-topbar">
        <MobileNav items={items} groups={navGroups} unread={unread} />
        <p className="app-topbar-title">{subtitle}</p>
        <div className="app-topbar-actions">
          <Link
            href="/notifications"
            className="app-icon-button app-bell"
            aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          >
            <Bell size={19} aria-hidden="true" />
            {unread > 0 ? <span className="app-bell-dot" aria-hidden="true" /> : null}
          </Link>
          {user ? (
            <UserMenu name={name} email={user.email} initials={initials} roleLabel={roleLabel} />
          ) : null}
        </div>
      </header>
    </>
  );
}
