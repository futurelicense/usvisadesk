import Link from "next/link";
import { AppNav } from "@/components/AppNav";
import { requireWorkspace } from "@/server/workspace";
import "../platform.css";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { user, workspace, niche } = await requireWorkspace();
  return (
    <div className="app">
      <header className="app-bar">
        <div className="app-brand">
          <Link href="/updates" className="app-logo">
            USVisa<span>Desk</span>
          </Link>
          <span className="app-workspace">
            {workspace.name} · {niche.name}
          </span>
        </div>
        <AppNav
          label="Main"
          context={`${workspace.name} · ${niche.name}`}
          links={[
            { href: "/updates", label: "Updates" },
            { href: "/saved", label: "Saved" },
            { href: "/drafts", label: "Drafts" },
            { href: "/workspace", label: "Workspace" },
            ...(user.isPlatformAdmin ? [{ href: "/admin", label: "Admin" }] : []),
          ]}
          primary={{ href: "/studio?new=1", label: "Create post" }}
        />
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
