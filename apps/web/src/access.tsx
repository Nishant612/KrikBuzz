import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api, useStore, type Session } from "./data";
type Member = {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "FAN";
  adminRequested: boolean;
  protected?: boolean;
  owner?: boolean;
};
function Manager({ id }: { id: string }) {
  const [email, set] = useState(""),
    [search, find] = useState("");
  const members = useQuery({
    queryKey: ["admin-users", id, search],
    queryFn: () => api<Member[]>("/api/admin/members", { email: search }, true),
    gcTime: 0,
    retry: false,
    refetchInterval: search ? false : 15000,
  });
  const change = useMutation({
    mutationFn: async ({
      user,
      role,
    }: {
      user: Member;
      role: Member["role"];
    }) => {
      await api(
        "/api/admin/role",
        { id: user.id, expected: user.role, role },
        true,
      );
      return (
        user.email +
        (role === user.role
          ? " · Request declined"
          : role === "ADMIN"
            ? " · Promoted to admin"
            : " · Changed to fan")
      );
    },
    onSuccess: () => void members.refetch(),
  });
  function confirmChange(user: Member, role: Member["role"]) {
    const action =
      user.role === role
        ? "Decline admin request for"
        : role === "ADMIN"
          ? "Grant match operations access to"
          : "Remove admin access from";
    if (confirm(action + " " + user.email + "?")) change.mutate({ user, role });
  }
  return (
    <section className="panel pad role-panel">
      <h2>Manage roles</h2>
      <p>
        Search by registered email or review pending requests. Confirm the
        account owner before granting match operations access. Only the owner
        can manage roles.
      </p>
      <form
        className="kb-actions"
        onSubmit={(e) => {
          e.preventDefault();
          change.reset();
          const next = email.trim().toLowerCase();
          if (search === next) void members.refetch();
          find(next);
        }}
      >
        <input
          aria-label="Registered email"
          type="email"
          required
          placeholder="Registered email"
          value={email}
          onChange={(e) => set(e.target.value)}
        />
        <button className="primary">Find account</button>
        <button
          className="small"
          type="button"
          onClick={() => {
            change.reset();
            set("");
            find("");
            if (!search) void members.refetch();
          }}
        >
          Pending requests
        </button>
      </form>
      <p role="status">
        {change.error?.message ||
          change.data ||
          members.error?.message ||
          (members.isFetching
            ? "Checking accounts…"
            : members.data?.length
              ? ""
              : search
                ? "No registered account found."
                : "No pending requests.")}
      </p>
      {members.data?.map((u) => (
        <div className="kb-actions member" key={u.id}>
          <div>
            <strong>{u.name}</strong> · {u.role}
            <br />
            {u.email}
          </div>
          {u.id === id || u.protected ? (
            <small>Protected account</small>
          ) : (
            <>
              <button
                className="small"
                disabled={change.isPending}
                onClick={() =>
                  confirmChange(u, u.role === "FAN" ? "ADMIN" : "FAN")
                }
              >
                {u.role === "ADMIN" ? "Change to fan" : "Make admin"}
              </button>
              {u.adminRequested && (
                <button
                  className="small"
                  disabled={change.isPending}
                  onClick={() => confirmChange(u, "FAN")}
                >
                  Decline
                </button>
              )}
            </>
          )}
        </div>
      ))}
    </section>
  );
}
function Profile({ session }: { session: Session }) {
  const [open, toggle] = useState(false);
  const profile = useQuery({
    queryKey: ["my-role", session.user.id],
    queryFn: () => api<Member>("/api/auth/access", undefined, true),
    refetchInterval: 30000,
    gcTime: 0,
  });
  const user = profile.data;
  useEffect(() => {
    if (
      user &&
      user.role !== session.user.role &&
      useStore.getState().session === session
    )
      useStore.setState({ session: { ...session, user } });
  }, [session, user]);
  const pending = useQuery({
    queryKey: ["admin-users", session.user.id, ""],
    queryFn: () => api<Member[]>("/api/admin/members", { email: "" }, true),
    enabled: !!user?.owner,
    refetchInterval: open ? false : 30000,
    gcTime: 0,
    retry: false,
  });
  const request = useMutation({
    mutationFn: () =>
      api<Member>(
        "/api/auth/access",
        { requested: !user?.adminRequested },
        true,
      ),
    onSuccess: async () => {
      await profile.refetch();
    },
  });
  return (
    <div className="kb-extra">
      <div className="kb-actions">
        <span className="accent">
          {session.user.role === "ADMIN" ? "Admin" : "Fan"}
        </span>
        {user?.owner ? (
          <button
            className="small"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            Manage roles
            {pending.data?.length
              ? " · " + pending.data.length + " pending"
              : ""}
          </button>
        ) : (
          user?.role === "FAN" && (
            <>
              {user.adminRequested && (
                <small role="status">
                  Admin request submitted · Pending approval
                </small>
              )}
              <button
                className="small"
                disabled={request.isPending}
                onClick={() => request.mutate()}
              >
                {user.adminRequested
                  ? "Withdraw request"
                  : "Request admin access"}
              </button>
            </>
          )
        )}
        <span role="status">
          {request.error?.message ||
            profile.error?.message ||
            pending.error?.message ||
            (request.isPending
              ? "Saving request…"
              : request.isSuccess &&
                  !user?.adminRequested &&
                  user?.role === "FAN"
                ? "Request withdrawn"
                : "")}
        </span>
      </div>
      {open && user?.owner && <Manager id={user.id} />}
    </div>
  );
}
export function Access() {
  const session = useStore((s) => s.session);
  return session ? <Profile key={session.user.id} session={session} /> : null;
}
