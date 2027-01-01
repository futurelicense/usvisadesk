import { AppShell, type ShellLink } from "@/components/shell/AppShell";
import { requireAdmin } from "@/server/auth";
import "../platform.css";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  const links: ShellLink[] = [
    { href: "/admin", label: "Overview", icon: "chart", exact: true },
    { href: "/admin/users", label: "Users", icon: "me" },
    { href: "/admin/workspaces", label: "Workspaces", icon: "card" },
    { href: "/admin/posting", label: "Posting", icon: "share" },
    { href: "/admin/sources", label: "Sources", icon: "rss" },
    { href: "/admin/niches", label: "Industries", icon: "admin" },
    { href: "/updates", label: "Back to Today", icon: "today" },
  ];
  return (
    <AppShell links={links} user={{ name: user.name, email: user.email }} context="Platform admin" showMake={false}>
      <main className="s-page page wide">{children}</main>
    </AppShell>
  );
}
