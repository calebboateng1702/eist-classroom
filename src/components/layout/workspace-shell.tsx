
import type { ReactNode } from "react";
import { WorkspaceSidebar } from "./workspace-sidebar";
import { WorkspaceTopbar } from "./workspace-topbar";
import type { SidebarLink } from "./workspace-sidebar";

type WorkspaceShellProps = {
  children: ReactNode;
  links: SidebarLink[];
  firstName: string;
  lastName: string;
  email: string;
  roles: string[];
  unreadNotifications: number;
  footerText?: string;
};

export function WorkspaceShell({
  children,
  links,
  firstName,
  lastName,
  email,
  roles,
  unreadNotifications,
  footerText = "EIST Classroom · KNUST-inspired learning workspace",
}: WorkspaceShellProps) {
  return (
    <div className="min-h-screen bg-[#f1f4f7] text-slate-900">
      <WorkspaceSidebar
        links={links}
        unreadNotifications={unreadNotifications}
      />

      <div className="min-h-screen lg:pl-[260px]">
        <WorkspaceTopbar
          firstName={firstName}
          lastName={lastName}
          email={email}
          roles={roles}
          unreadNotifications={unreadNotifications}
          links={links}
        />

        <main className="min-h-[calc(100vh-128px)] px-4 py-5 sm:px-7 sm:py-6">
          {children}
        </main>

        <footer className="flex min-h-16 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-4 text-xs text-slate-500 sm:px-7">
          <span>{footerText}</span>
        </footer>
      </div>
    </div>
  );
}
