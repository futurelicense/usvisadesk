"use client";

import { useActionState, useState } from "react";
import {
  extendTrialAction,
  restoreUserAction,
  signOutUserAction,
  suspendUserAction,
  type AdminActionState,
} from "@/app/actions/admin-dashboard";

function Result({ state }: { state: AdminActionState }) {
  if (state.error)
    return (
      <span className="adm-result bad" role="alert">
        {state.error}
      </span>
    );
  if (state.ok)
    return (
      <span className="adm-result ok" role="status">
        {state.ok}
      </span>
    );
  return null;
}

export function ExtendTrial({ workspaceId }: { workspaceId: string }) {
  const [state, action, pending] = useActionState(extendTrialAction, {});
  return (
    <form action={action} className="adm-inline">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <label>
        <span className="visually-hidden">Days to add</span>
        <select name="days" defaultValue="7">
          {[3, 7, 14, 30].map((d) => (
            <option key={d} value={d}>
              +{d} days
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="s-btn" disabled={pending}>
        {pending ? "Extending…" : "Extend trial"}
      </button>
      <Result state={state} />
    </form>
  );
}

export function UserActions({ userId, suspended, isAdmin, isSelf, back }: { userId: string; suspended: boolean; isAdmin: boolean; isSelf: boolean; back: string }) {
  const [suspendState, suspend, suspending] = useActionState(suspendUserAction, {});
  const [restoreState, restore, restoring] = useActionState(restoreUserAction, {});
  const [outState, signOut, signingOut] = useActionState(signOutUserAction, {});
  const [asking, setAsking] = useState(false);
  return (
    <div className="adm-actions">
      {!isSelf ? (
        <form action={signOut}>
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" className="s-btn ghost" disabled={signingOut}>
            Sign out everywhere
          </button>
        </form>
      ) : null}
      {suspended ? (
        <form action={restore}>
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" className="s-btn" disabled={restoring}>
            Restore
          </button>
        </form>
      ) : !isAdmin && !isSelf ? (
        asking ? (
          <form action={suspend} className="adm-inline">
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="back" value={back} />
            <label>
              <span className="visually-hidden">Reason</span>
              <input name="reason" placeholder="Reason (kept in the log)" maxLength={300} required />
            </label>
            <button type="submit" className="s-btn danger" disabled={suspending}>
              Suspend
            </button>
            <button type="button" className="s-btn ghost" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <button type="button" className="s-btn ghost danger" onClick={() => setAsking(true)}>
            Suspend…
          </button>
        )
      ) : null}
      <Result state={outState} />
      <Result state={suspendState} />
      <Result state={restoreState} />
    </div>
  );
}
