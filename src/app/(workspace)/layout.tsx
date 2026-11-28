import Link from "next/link";
import { signOut } from "@/app/actions/auth";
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
        <nav className="app-nav" aria-label="Main">
          <Link href="/updates">Updates</Link>
          <Link href="/saved">Saved</Link>
          <Link href="/drafts">Drafts</Link>
          <Link href="/workspace">Workspace</Link>
          {user.isPlatformAdmin ? <Link href="/admin">Admin</Link> : null}
          <Link href="/studio?new=1" className="button-primary small">
            Create post
          </Link>
          <form action={signOut}>
            <button className="link-button">Sign out</button>
          </form>
        </nav>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
