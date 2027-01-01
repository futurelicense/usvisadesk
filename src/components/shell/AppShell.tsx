"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { signOut } from "@/app/actions/auth";
import { DueWatcher } from "@/components/schedule/DueWatcher";
import { Icon, type IconName } from "./icons";
import { Logo } from "./Logo";
import { buzz } from "./celebrate";
import { useIsClient } from "./useClient";

export interface ShellLink {
  href: string;
  label: string;
  icon: IconName;
  /** Paths that also count as this section, e.g. /drafts for the Library. */
  also?: string[];
  /** Only this exact path, not the pages under it. */
  exact?: boolean;
}

interface Props {
  links: ShellLink[];
  user: { name: string; email: string };
  context: string;
  /** Shown above the page while a trial runs or after it ends. */
  banner?: { text: string; href: string; action: string; tone: "info" | "warn" } | null;
  showMake?: boolean;
  children: React.ReactNode;
}

function initials(name: string, email: string): string {
  const source = name.trim() || email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

const tourName = (href: string) => (href === "/library" ? "library" : undefined);
const ME: ShellLink = { href: "/me", label: "Me", icon: "me", also: ["/workspace", "/billing"] };

const isActive = (pathname: string, link: ShellLink) =>
  [link.href, ...(link.also ?? [])].some((h) => {
    const path = h.split("?")[0];
    return pathname === path || (!link.exact && pathname.startsWith(`${path}/`));
  });

/** Icon rail on wide screens, bottom bar on phones, an account menu, and the Make sheet. */
export function AppShell({ links, user, context, banner, showMake = true, children }: Props) {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [make, setMake] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  const menuButton = useRef<HTMLButtonElement>(null);
  const makeButton = useRef<HTMLButtonElement | null>(null);
  const mounted = useIsClient();
  const makeTitle = useId();
  const [tucked, setTucked] = useState(false);

  // On phones the bottom bar slides away while reading down the page and comes back on the way up.
  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        if (Math.abs(y - last) < 8) return;
        setTucked(y > last && y > 120);
        last = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMenu(false);
    setMake(false);
    setTucked(false);
  }

  useEffect(() => {
    if (!menu && !make) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (make) {
        setMake(false);
        makeButton.current?.focus();
      } else {
        setMenu(false);
        menuButton.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (menu && !target.closest(".s-account")) setMenu(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, [menu, make]);

  const openMake = (button: HTMLButtonElement) => {
    makeButton.current = button;
    setMake(true);
  };

  const me = initials(user.name, user.email);
  const primary = links.slice(0, 3);
  const settings = links.find((l) => l.icon === "settings");

  return (
    <div className="s-app">
      <nav className="s-rail" aria-label="Main">
        <Logo href="/updates" wordmark={false} size={32} className="s-rail-logo" />
        <ul>
          {links.map((link) => {
            const active = isActive(pathname, link);
            return (
              <li key={link.href}>
                <Link href={link.href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined} title={link.label} data-tour={tourName(link.href)}>
                  <Icon name={link.icon} />
                  <span className="s-rail-label">{link.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        {showMake ? (
          <button type="button" className="s-rail-make" title="Make something" data-tour="make" onClick={(e) => openMake(e.currentTarget)}>
            <Icon name="plus" />
            <span className="visually-hidden">Make something</span>
          </button>
        ) : null}
        <div className="s-account">
          <button
            type="button"
            ref={menuButton}
            className="s-avatar"
            data-tour="me"
            aria-expanded={menu}
            aria-haspopup="menu"
            onClick={() => setMenu((m) => !m)}
            title={user.email}
          >
            {me}
            <span className="visually-hidden">Account menu</span>
          </button>
          {menu ? (
            <div className="s-account-menu" role="menu">
              <div className="s-account-who">
                <strong>{user.name || user.email}</strong>
                <span>{user.email}</span>
                <span className="s-account-ctx">{context}</span>
              </div>
              <Link href="/me" role="menuitem">
                Your progress
              </Link>
              <Link href="/workspace" role="menuitem">
                Settings
              </Link>
              <Link href="/billing" role="menuitem">
                Plan and billing
              </Link>
              <form action={signOut}>
                <button type="submit" role="menuitem">
                  Sign out
                </button>
              </form>
            </div>
          ) : null}
        </div>
      </nav>

      <div className="s-main">
        {banner ? (
          <div className={`s-banner ${banner.tone}`} role="status">
            <span>{banner.text}</span>
            <Link href={banner.href}>{banner.action}</Link>
          </div>
        ) : null}
        {children}
      </div>
      <DueWatcher />

      <nav className={`s-bottom${tucked && !make ? " tucked" : ""}`} aria-label="Main" onClick={(e) => (e.target as HTMLElement).closest("a, button") && buzz(6)}>
        {primary.slice(0, 2).map((link) => {
          const active = isActive(pathname, link);
          return (
            <Link key={link.href} href={link.href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
              <Icon name={link.icon} />
              <span>{link.label}</span>
            </Link>
          );
        })}
        {showMake ? (
          <button type="button" className="s-bottom-make" data-tour="make" onClick={(e) => openMake(e.currentTarget)}>
            <Icon name="plus" size={18} />
            <span>Make</span>
          </button>
        ) : null}
        {primary[2] ? (
          <Link
            href={primary[2].href}
            data-tour={tourName(primary[2].href)}
            className={isActive(pathname, primary[2]) ? "active" : undefined}
            aria-current={isActive(pathname, primary[2]) ? "page" : undefined}
          >
            <Icon name={primary[2].icon} />
            <span>{primary[2].label}</span>
          </Link>
        ) : null}
        {settings ? (
          <Link href="/me" data-tour="me" className={isActive(pathname, ME) ? "active" : undefined} aria-current={isActive(pathname, ME) ? "page" : undefined}>
            <Icon name="me" />
            <span>Me</span>
          </Link>
        ) : null}
      </nav>

      {mounted && make
        ? createPortal(
            <div className="s-sheet-layer" onClick={(e) => e.target === e.currentTarget && setMake(false)}>
              <div className="s-sheet" role="dialog" aria-modal="true" aria-labelledby={makeTitle}>
                <div className="s-sheet-head">
                  <h2 id={makeTitle}>Make something</h2>
                  <button type="button" className="s-icon-btn" onClick={() => setMake(false)} autoFocus>
                    <Icon name="close" title="Close" />
                  </button>
                </div>
                <div className="s-sheet-options">
                  <Link href="/studio?new=1" className="s-make-option">
                    <span className="s-make-icon">
                      <Icon name="post" />
                    </span>
                    <span>
                      <strong>Post</strong>
                      <small>A branded graphic with a caption, from your own notes.</small>
                    </span>
                  </Link>
                  <Link href="/infographic?new=1" className="s-make-option">
                    <span className="s-make-icon chart">
                      <Icon name="chart" />
                    </span>
                    <span>
                      <strong>Infographic</strong>
                      <small>A stat, comparison, timeline or list, ready to download.</small>
                    </span>
                  </Link>
                </div>
                <p className="s-sheet-tip">Tip: open any update in Today and press Make to start from it.</p>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
