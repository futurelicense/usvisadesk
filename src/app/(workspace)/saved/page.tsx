import { redirect } from "next/navigation";

/** Saved updates now live in the Library. */
export default function SavedPage() {
  redirect("/library?show=saved");
}
