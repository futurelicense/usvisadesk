"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { signOut } from "@/app/actions/auth";

export interface NavLink {
  href: string;
  label: string;
}

interface AppNavProps {
  label: string;
  links: NavLink[];
  primary?: NavLink;
  /** Shown at the top of the phone menu, e.g. the workspace and industry. */
  context?: string;
  showSignOut?: boolean;
}

/** Inline links on wide screens; a menu button and side drawer on phones. */
export function AppNav({
  label,
  links,
  primary,
  context,
  showSignOut = true,
}: AppNavProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const [lastPath, setLastPath] = useState(pathname);

  // Close after navigating. Adjusting state during render is React's pattern for this.
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  const isActive = (href: string) => {
    const path = href.split("?")[0];
    return (
      pathname === path || (path !== "/" && pathname.startsWith(`${path}/`))
    );
  };

  useEffect(() => {
    if (!open) return;
    const panel = drawer.current;
    const trigger = button.current;
    // Move focus into the menu, keep Tab inside it, and restore focus on close.
    panel?.querySelector<HTMLElement>("a, button")?.focus();
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>("a, button")];
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      trigger?.focus();
    };
  }, [open]);

  const linkItems = links.map((l) => (
    <Link
      key={l.href}
      href={l.href}
      aria-current={isActive(l.href) ? "page" : undefined}
    >
      {l.label}
    </Link>
  ));

  return (
    <>
      <nav className="app-nav" aria-label={label}>
        {linkItems}
        {primary ? (
          <Link href={primary.href} className="button-primary small">
            {primary.label}
          </Link>
        ) : null}
        {showSignOut ? (
          <form action={signOut}>
            <button className="link-button">Sign out</button>
          </form>
        ) : null}
      </nav>

      <button
        ref={button}
        type="button"
        className="app-menu-button"
        aria-expanded={open}
        aria-controls="app-drawer"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
          <path
            d="M4 6h16M4 12h16M4 18h16"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <span className="visually-hidden">Open menu</span>
      </button>

      {/* Rendered at the end of <body>: the header's backdrop-filter would otherwise trap the
          fixed-position drawer inside the header's own box. */}
      {open
        ? createPortal(
            <div className="app-drawer-layer open">
              <div
                className="app-drawer-scrim"
                onClick={() => setOpen(false)}
                aria-hidden
              />
              <div
                ref={drawer}
                id="app-drawer"
                className="app-drawer"
                role="dialog"
                aria-modal="true"
                aria-label={label}
              >
                <div className="app-drawer-head">
                  <div>
                    <p className="app-logo">
                      USVisa<span>Desk</span>
                    </p>
                    {context ? (
                      <p className="app-drawer-context">{context}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="app-drawer-close"
                    onClick={() => setOpen(false)}
                  >
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
                      <path
                        d="M6 6l12 12M18 6L6 18"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="visually-hidden">Close menu</span>
                  </button>
                </div>
                <nav className="app-drawer-links" aria-label={label}>
                  {linkItems}
                </nav>
                <div className="app-drawer-foot">
                  {primary ? (
                    <Link href={primary.href} className="button-primary">
                      {primary.label}
                    </Link>
                  ) : null}
                  {showSignOut ? (
                    <form action={signOut}>
                      <button className="link-button">Sign out</button>
                    </form>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
