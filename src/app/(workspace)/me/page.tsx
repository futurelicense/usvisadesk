import type { Metadata } from "next";
import { signOut } from "@/app/actions/auth";
import { MeHub } from "@/components/me/MeHub";
import { getActivity } from "@/server/activity";
import { requireWorkspace } from "@/server/workspace";
import "./me.css";

export const metadata: Metadata = { title: "Me" };
export const dynamic = "force-dynamic";

export default async function MePage() {
  const { user, workspace } = await requireWorkspace("/me");
  const activity = await getActivity(workspace.id);
  return (
    <>
      <MeHub activity={activity} name={user.name} email={user.email} workspace={workspace.name} />
      <form action={signOut} className="me-signout">
        <button className="s-btn ghost block">Sign out</button>
      </form>
    </>
  );
}
