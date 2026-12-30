import { AppShell, type ShellLink } from "@/components/shell/AppShell";
import { getBilling } from "@/server/billing";
import { requireWorkspace } from "@/server/workspace";
import "../platform.css";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { user, workspace, niches } = await requireWorkspace();
  const billing = await getBilling(workspace.id);

  const links: ShellLink[] = [
    { href: "/updates", label: "Today", icon: "today" },
    { href: "/studio?new=1", label: "Studio", icon: "studio", also: ["/studio", "/infographic"] },
    { href: "/library", label: "Library", icon: "library", also: ["/drafts", "/saved"] },
    { href: "/workspace", label: "Settings", icon: "settings", also: ["/billing", "/me"] },
    ...(user.isPlatformAdmin ? [{ href: "/admin", label: "Admin", icon: "admin" as const }] : []),
  ];
  const banner =
    billing.enabled && billing.status === "trialing" && billing.hasAccess
      ? {
          text: `Free trial: ${billing.daysLeft} ${billing.daysLeft === 1 ? "day" : "days"} left, every feature unlocked.`,
          href: "/billing",
          action: "Choose a plan",
          tone: "info" as const,
        }
      : billing.enabled && billing.status === "past_due"
        ? { text: "Your last payment didn't go through.", href: "/billing", action: "Update payment", tone: "warn" as const }
        : null;

  return (
    <AppShell
      links={links}
      user={{ name: user.name, email: user.email }}
      context={`${workspace.name} · ${niches.map((n) => n.name).join(", ")}`}
      banner={banner}
    >
      <main className="s-page">{children}</main>
    </AppShell>
  );
}
