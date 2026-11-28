import type { Metadata } from "next";
import Link from "next/link";
import { NicheForm } from "@/components/forms/NicheForm";

export const metadata: Metadata = { title: "Add niche — Admin" };

export default function NewNichePage() {
  return (
    <>
      <header className="page-head">
        <p className="muted small">
          <Link href="/admin/niches">Niches</Link> /
        </p>
        <h1>Add a niche</h1>
        <p className="muted">After creating it, assign sources to it from each source&apos;s page.</p>
      </header>
      <NicheForm />
    </>
  );
}
