"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Megaphone,
  Menu,
  MessageSquareText,
  MessagesSquare,
  Presentation,
  Settings2,
  Sparkles,
  Table2,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { SignOutButton } from "@/app/sign-out-button";
import type { NavGroup, NavIconKey } from "@/lib/navigation";

const icons: Record<NavIconKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  courses: BookOpen,
  tutor: Sparkles,
  assignments: ClipboardList,
  quizzes: ClipboardCheck,
  presentations: Presentation,
  materials: FileText,
  forum: MessagesSquare,
  attendance: CalendarCheck,
  calendar: CalendarDays,
  timetable: Table2,
  announcements: Megaphone,
  feedback: MessageSquareText,
  notifications: Bell,
  reports: FileText,
  analytics: BarChart3,
  academics: Settings2,
  users: Users,
  settings: Settings2,
};

export type NavEntry = {
  href: string;
  label: string;
  group: NavGroup;
  icon: NavIconKey;
};

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavList({
  items,
  groups,
  unread,
  onNavigate,
}: {
  items: NavEntry[];
  groups: NavGroup[];
  unread: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  const renderLink = (item: NavEntry) => {
    const Icon = icons[item.icon];
    const active = isActive(pathname, item.href);
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className="app-nav-link"
          data-active={active ? "true" : undefined}
        >
          <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
          <span className="truncate">{item.label}</span>
          {item.href === "/notifications" && unread > 0 ? (
            <span className="app-nav-badge" aria-label={`${unread} unread`}>
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Link>
      </li>
    );
  };

  return (
    <nav aria-label="Main navigation" className="app-nav">
      <ul className="app-nav-group">
        {renderLink({ href: "/", label: "Dashboard", group: "Learn", icon: "dashboard" })}
      </ul>
      {groups.map((group) => {
        const groupItems = items.filter((item) => item.group === group);
        if (!groupItems.length) return null;
        return (
          <div key={group}>
            <p className="app-nav-heading">{group}</p>
            <ul className="app-nav-group">{groupItems.map(renderLink)}</ul>
          </div>
        );
      })}
    </nav>
  );
}

export function SidebarNav(props: { items: NavEntry[]; groups: NavGroup[]; unread: number }) {
  return <NavList {...props} />;
}

export function MobileNav(props: { items: NavEntry[]; groups: NavGroup[]; unread: number }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="app-icon-button app-mobile-only"
        aria-label="Open navigation menu"
        aria-controls="eist-mobile-navigation"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      {mounted && open
        ? createPortal(
            <div
              id="eist-mobile-navigation"
              className="app-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
            >
              <button
                type="button"
                className="app-drawer-backdrop"
                aria-label="Close navigation menu"
                onClick={() => setOpen(false)}
              />
              <div className="app-drawer-panel">
                <div className="app-brand">
                  <span className="app-brand-mark">
                    <GraduationCap size={20} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <span className="app-brand-copy"><span className="app-brand-name">EIST Classroom</span><span className="app-brand-caption">Department learning portal</span></span>
                  <button
                    type="button"
                    className="app-icon-button app-drawer-close"
                    aria-label="Close navigation menu"
                    onClick={() => setOpen(false)}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
                <NavList {...props} onNavigate={() => setOpen(false)} />
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function UserMenu({
  name,
  email,
  initials,
  roleLabel,
}: {
  name: string;
  email: string;
  initials: string;
  roleLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="app-user" ref={rootRef}>
      <button
        type="button"
        className="app-user-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="app-avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="app-user-text">
          <span className="app-user-name">{name}</span>
          <span className="app-user-role">{roleLabel}</span>
        </span>
      </button>
      {open ? (
        <div role="menu" className="app-menu">
          <div className="app-menu-head">
            <p className="font-semibold">{name}</p>
            <p className="app-menu-email">{email}</p>
          </div>
          <Link role="menuitem" href="/settings" className="app-menu-item" onClick={() => setOpen(false)}>
            Profile and settings
          </Link>
          <Link role="menuitem" href="/change-password" className="app-menu-item" onClick={() => setOpen(false)}>
            Change password
          </Link>
          <div className="app-menu-foot">
            <SignOutButton />
          </div>
        </div>
      ) : null}
    </div>
  );
}
