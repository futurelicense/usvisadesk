import Link from "next/link";
import { Logo } from "@/components/shell/Logo";
import "@/app/auth.css";

/** The calm frame around sign-in, sign-up and setup. */
export function AuthFrame({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="a-page">
      <header className="a-top">
        <Logo />
        {aside ?? (
          <Link href="/" className="a-home">
            Back to home
          </Link>
        )}
      </header>
      <main className="a-main">{children}</main>
      <footer className="a-foot s-mono">Syntra · Discover · Create · Share</footer>
    </div>
  );
}
