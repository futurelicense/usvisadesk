import type { Metadata } from "next";
import Link from "next/link";
import { SourceForm } from "@/components/forms/SourceForm";

export const metadata: Metadata = { title: "Add source — Admin" };

export default function NewSourcePage() {
  return (
    <>
      <header className="page-head">
        <p className="muted small">
          <Link href="/admin/sources">Sources</Link> /
        </p>
        <h1>Add a source</h1>
        <p className="muted">
          Preview a feed to check it before enabling it. After saving, assign it to industries with filters on the next
          screen.
        </p>
      </header>
      <SourceForm />
    </>
  );
}
