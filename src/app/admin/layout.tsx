import Link from "next/link";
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
        <nav className="app-nav" aria-label="Admin">
          <Link href="/admin">Sources</Link>
          <Link href="/admin/niches">Niches</Link>
          <Link href="/updates">Back to workspace</Link>
        </nav>
      </header>
      <main className="page wide">{children}</main>
    </div>
  );
}
