import { redirect } from "next/navigation";

/** Drafts now live in the Library. */
export default function DraftsPage() {
  redirect("/library?show=drafts");
}
