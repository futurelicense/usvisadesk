import Image from "next/image";
import Link from "next/link";

/** The Syntra mark and wordmark. */
export function Logo({ href = "/", size = 28, wordmark = true, className }: { href?: string; size?: number; wordmark?: boolean; className?: string }) {
  return (
    <Link href={href} className={`s-logo${className ? ` ${className}` : ""}`} aria-label={wordmark ? undefined : "Syntra home"}>
      <Image src="/syntra-mark.png" alt="" width={size} height={size} priority />
      {wordmark ? <span>Syntra</span> : null}
    </Link>
  );
}
