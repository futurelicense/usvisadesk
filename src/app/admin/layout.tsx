import Link from "next/link";
import { AppNav } from "@/components/AppNav";
import { requireAdmin } from "@/server/auth";
import "../platform.css";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="app">
      <header className="app-bar">
        <div className="app-brand">
          <Link href="/admin" className="app-logo">
            USVisa<span>Desk</span>
          </Link>
          <span className="app-workspace">Platform admin</span>
        </div>
        <AppNav
          label="Admin"
          context="Platform admin"
          links={[
            { href: "/admin", label: "Sources" },
            { href: "/admin/niches", label: "Industries" },
            { href: "/updates", label: "Back to workspace" },
          ]}
        />
      </header>
      <main className="page wide">{children}</main>
    </div>
  );
}
