"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  Check,
  Clock3,
  Copy,
  Download,
  Mail,
  Pencil,
  QrCode,
  RefreshCw,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { hasPermission } from "@/lib/oyiFoundation";
import facilityService, {
  type HomeInviteRow,
  type HomeMembershipRow,
} from "@/services/facilityService";
import { useSessionStore } from "@/store/useSessionStore";

type InviteRole = "owner" | "admin" | "resident" | "guest";
type InviteArtifact = {
  invite: HomeInviteRow;
  inviteUrl: string;
  qrDataUrl: string;
};
type EditMemberForm = {
  id: string;
  full_name: string;
  username: string;
  email: string;
  role: string;
  status: string;
};

const ROLE_OPTIONS: Array<{ value: InviteRole; label: string; hint: string }> = [
  { value: "owner", label: "Home Owner", hint: "Full home access" },
  { value: "admin", label: "Access Lead", hint: "Own home access" },
  { value: "resident", label: "Resident", hint: "Everyday resident access" },
  { value: "guest", label: "Guest", hint: "Limited temporary access" },
];

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function errorMessage(error: any, fallback: string) {
  return error?.response?.data?.error || error?.message || fallback;
}

function formatDate(value?: string | null) {
  if (!value) return "Unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function inviteStatus(invite: HomeInviteRow) {
  const status = String(invite.status || "pending").toLowerCase();
  if (status === "pending" && invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) {
    return "expired";
  }
  return status;
}

function StatusBadge({ status }: { status?: string }) {
  const normalized = String(status || "unknown").toLowerCase();
  const tone =
    normalized === "active" || normalized === "accepted"
      ? "border-emerald-500/25 bg-emerald-500/10 text-[var(--ois-status-stable)]"
      : normalized === "pending" || normalized === "invited"
      ? "border-amber-500/25 bg-amber-500/10 text-[var(--ois-status-warning)]"
      : normalized === "expired"
      ? "border-orange-500/25 bg-orange-500/10 text-[var(--ois-status-warning)]"
      : normalized === "revoked" || normalized === "disabled" || normalized === "suspended"
      ? "border-rose-500/25 bg-rose-500/10 text-[var(--ois-status-failed)]"
      : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink)]";

  return (
    <span className={cx("inline-flex rounded-full border px-2.5 py-1 text-xs font-medium capitalize", tone)}>
      {normalized}
    </span>
  );
}

function ModalShell({
  title,
  subtitle,
  onClose,
  children,
  footer,
  maxWidth = "max-w-2xl",
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <section className={cx("rounded-xl bg-[var(--card)] flex max-h-[min(760px,calc(100dvh-2rem))] w-full flex-col overflow-hidden border border-[var(--line)] shadow-xl", maxWidth)}>
        <header className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-3 py-3 sm:px-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">{title}</h2>
            <p className="mt-1 text-xs leading-5 text-[var(--muted)]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-2 text-[var(--muted)] transition hover:bg-[var(--panel)] hover:text-[var(--ink)]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">{children}</div>
        {footer ? <footer className="flex flex-wrap justify-end gap-2 border-t border-[var(--line)] px-3 py-3 sm:px-4">{footer}</footer> : null}
      </section>
    </div>
  );
}

export default function HomeUsersPage() {
  const params = useParams<{ homeId: string }>();
  const homeId = String(params.homeId);
  const { user } = useSessionStore();

  const [members, setMembers] = useState<HomeMembershipRow[]>([]);
  const [invites, setInvites] = useState<HomeInviteRow[]>([]);
  const [backendCanManage, setBackendCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showInvite, setShowInvite] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<InviteRole>("resident");
  const [artifact, setArtifact] = useState<InviteArtifact | null>(null);
  const [editMember, setEditMember] = useState<EditMemberForm | null>(null);
  const [removeMember, setRemoveMember] = useState<HomeMembershipRow | null>(null);
  const [revokeInvite, setRevokeInvite] = useState<HomeInviteRow | null>(null);

  const canManage = backendCanManage && hasPermission(user, "staff.manage");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await facilityService.listHomeUsers(homeId);
      setMembers(response.users || []);
      setInvites(response.invites || []);
      setBackendCanManage(Boolean(response.can_manage));
    } catch (requestError: any) {
      setError(errorMessage(requestError, "Unable to load home access."));
    } finally {
      setLoading(false);
    }
  }, [homeId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createInvite() {
    if (!inviteName.trim()) {
      setError("Enter the resident name.");
      return;
    }
    if (!inviteEmail.trim()) {
      setError("Enter the resident email address.");
      return;
    }

    setBusyAction("create-invite");
    setError(null);
    try {
      const response = await facilityService.inviteHomeUser(homeId, {
        email: inviteEmail,
        full_name: inviteName,
        role: inviteRole,
        permissions: {},
      });
      setArtifact({
        invite: response.invite,
        inviteUrl: response.inviteUrl,
        qrDataUrl: response.qrDataUrl,
      });
      setNotice("Invite created. Share the secure setup link or QR code with the resident.");
      await load();
    } catch (requestError: any) {
      setError(errorMessage(requestError, "Unable to create invite."));
    } finally {
      setBusyAction(null);
    }
  }

  async function resendInvite(invite: HomeInviteRow) {
    setBusyAction(`resend:${invite.id}`);
    setError(null);
    try {
      const response = await facilityService.resendHomeInvite(homeId, invite.id);
      setArtifact({
        invite: response.invite,
        inviteUrl: response.inviteUrl,
        qrDataUrl: response.qrDataUrl,
      });
      setShowInvite(true);
      setNotice("Invite refreshed. The previous setup link is no longer valid.");
      await load();
    } catch (requestError: any) {
      setError(errorMessage(requestError, "Unable to resend invite."));
    } finally {
      setBusyAction(null);
    }
  }

  async function confirmRevoke() {
    if (!revokeInvite) return;
    setBusyAction(`revoke:${revokeInvite.id}`);
    setError(null);
    try {
      await facilityService.revokeHomeInvite(homeId, revokeInvite.id);
      setRevokeInvite(null);
      setNotice("Invite revoked. Its setup link can no longer be activated.");
      await load();
    } catch (requestError: any) {
      setError(errorMessage(requestError, "Unable to revoke invite."));
    } finally {
      setBusyAction(null);
    }
  }

  async function saveMember() {
    if (!editMember) return;
    setBusyAction(`member:${editMember.id}`);
    setError(null);
    try {
      await facilityService.updateHomeUser(editMember.id, {
        role: editMember.role,
        status: editMember.status,
      });
      setEditMember(null);
      setNotice("Member access updated.");
      await load();
    } catch (requestError: any) {
      setError(errorMessage(requestError, "Unable to update member."));
    } finally {
      setBusyAction(null);
    }
  }

  async function setMemberStatus(member: HomeMembershipRow, status: "active" | "disabled") {
    setBusyAction(`status:${member.id}`);
    setError(null);
    try {
      await facilityService.updateHomeUser(member.id, { status });
      setNotice(status === "active" ? "Member access restored." : "Member access suspended.");
      await load();
    } catch (requestError: any) {
      setError(errorMessage(requestError, "Unable to update member access."));
    } finally {
      setBusyAction(null);
    }
  }

  async function confirmRemoveMember() {
    if (!removeMember) return;
    setBusyAction(`remove:${removeMember.id}`);
    setError(null);
    try {
      await facilityService.removeHomeUser(removeMember.id);
      setRemoveMember(null);
      setNotice("Member removed from this home.");
      await load();
    } catch (requestError: any) {
      setError(errorMessage(requestError, "Unable to remove member."));
    } finally {
      setBusyAction(null);
    }
  }

  async function copySetupLink() {
    if (!artifact?.inviteUrl) return;
    try {
      await navigator.clipboard.writeText(artifact.inviteUrl);
      setNotice("Setup link copied.");
    } catch {
      setError("Could not copy automatically. Select and copy the setup link manually.");
    }
  }

  function openInviteSheet() {
    setInviteName("");
    setInviteEmail("");
    setInviteRole("resident");
    setArtifact(null);
    setNotice(null);
    setError(null);
    setShowInvite(true);
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/buildings" className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)]"><ArrowLeft className="size-4"/>Building registry</Link>
          <h1 className="mt-2 text-xl font-semibold text-[var(--ink)]">Household access</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">Manage invitations and access to this home.</p>
        </div>
        {canManage ? <Button onClick={openInviteSheet}><UserPlus className="mr-2 size-4"/>Invite resident</Button> : null}
      </header>

      {error ? <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-sm text-[var(--ois-status-failed)]">{error}</div> : null}
      {notice ? <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/10 px-4 py-3 text-sm text-[var(--fcp-link)]">{notice}</div> : null}

      {!canManage && !loading ? (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-[var(--ois-status-warning)]">
          You do not have permission to manage home access.
        </div>
      ) : null}

      <section className="rounded-xl border border-[var(--line)] bg-[var(--card)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-3 sm:px-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">Current members</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">Real home memberships and access roles.</p>
          </div>
          <Users className="h-4 w-4 text-[var(--fcp-link)]" />
        </div>
        <div className="divide-y divide-[var(--line)]">
          {members.filter(member => !canManage || member.status !== "invited").map((member) => {
            const profile = member.users || {};
            const editable = canManage && member.status !== "invited" && member.role !== "owner" && profile.id !== user?.id;
            return (
              <article key={member.id} className="flex flex-col gap-3 px-3 py-3 sm:px-4 md:flex-row md:items-center md:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-blue-500/20 bg-blue-500/10 text-sm font-semibold text-[var(--fcp-link)]">
                    {(profile.full_name || profile.username || profile.email || "?").slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--ink)]">{profile.full_name || profile.username || "Resident"}</p>
                    <p className="mt-0.5 truncate text-xs text-[var(--muted)]">{profile.email || "Email unavailable"}</p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">Assigned {formatDate(member.created_at)}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[var(--line)] bg-[var(--panel)] px-2.5 py-1 text-xs capitalize text-[var(--ink)]">{member.role}</span>
                  <StatusBadge status={member.status} />
                  {editable ? (
                    <>
                      <Button
                        variant="ghost"
                        className="px-3 py-1.5 text-xs"
                        onClick={() =>
                          setEditMember({
                            id: member.id,
                            full_name: profile.full_name || "",
                            username: profile.username || "",
                            email: profile.email || "",
                            role: member.role,
                            status: member.status,
                          })
                        }
                      >
                        <Pencil className="mr-1.5 h-3.5 w-3.5" />
                        Edit access
                      </Button>
                      {["disabled", "suspended"].includes(String(member.status).toLowerCase()) ? (
                        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busyAction === `status:${member.id}`} onClick={() => void setMemberStatus(member, "active")}>
                          <UserCheck className="mr-1.5 h-3.5 w-3.5" />
                          Restore
                        </Button>
                      ) : (
                        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busyAction === `status:${member.id}`} onClick={() => void setMemberStatus(member, "disabled")}>
                          <UserX className="mr-1.5 h-3.5 w-3.5" />
                          Suspend
                        </Button>
                      )}
                      <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => setRemoveMember(member)}>
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        Remove
                      </Button>
                    </>
                  ) : null}
                </div>
              </article>
            );
          })}
          {!members.some(member=>!canManage || member.status!=="invited") && !loading ? (
            <div className="px-5 py-10 text-center text-sm text-[var(--muted)]">No members are assigned to this home yet.</div>
          ) : null}
          {loading && !members.length ? (
            <div className="px-5 py-10 text-center text-sm text-[var(--muted)]">Loading home members…</div>
          ) : null}
        </div>
      </section>

      {canManage ? (
        <section className="rounded-xl border border-[var(--line)] bg-[var(--card)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-3 sm:px-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Resident invitations</h2>
              <p className="mt-1 text-xs text-[var(--muted)]">Secure setup invitations generated for this home.</p>
            </div>
            <QrCode className="h-4 w-4 text-[var(--fcp-link)]" />
          </div>
          <div className="divide-y divide-[var(--line)]">
            {invites.map((invite) => {
              const status = inviteStatus(invite);
              const canResend = status === "pending" || status === "expired";
              const canRevoke = status === "pending";
              return (
                <article key={invite.id} className="flex flex-col gap-3 px-3 py-3 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-500/20 bg-cyan-500/10">
                      <Mail className="h-4 w-4 text-[var(--fcp-link)]" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--ink)]">{invite.invited_email || "Resident invitation"}</p>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        {invite.role || "resident"} · expires {formatDate(invite.expires_at)}
                      </p>
                      {invite.last_sent_at ? <p className="mt-1 text-[11px] text-[var(--muted)]">Last delivery attempt {formatDate(invite.last_sent_at)}</p> : null}
                      {invite.claimed_at ? <p className="mt-1 text-[11px] text-[var(--ois-status-stable)]">Activated {formatDate(invite.claimed_at)}</p> : null}
                      {invite.revoked_at ? <p className="mt-1 text-[11px] text-[var(--ois-status-failed)]">Revoked {formatDate(invite.revoked_at)}</p> : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={status} />
                    <StatusBadge status={invite.delivery_status || "pending"} />
                    {canResend ? (
                      <Button
                        variant="ghost"
                        className="px-3 py-1.5 text-xs"
                        disabled={busyAction === `resend:${invite.id}`}
                        onClick={() => void resendInvite(invite)}
                      >
                        <RefreshCw className={cx("mr-1.5 h-3.5 w-3.5", busyAction === `resend:${invite.id}` && "animate-spin")} />
                        Resend invite
                      </Button>
                    ) : null}
                    {canRevoke ? (
                      <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => setRevokeInvite(invite)}>
                        <Ban className="mr-1.5 h-3.5 w-3.5" />
                        Revoke invite
                      </Button>
                    ) : null}
                  </div>
                </article>
              );
            })}
            {!invites.length && !loading ? (
              <div className="px-5 py-10 text-center text-sm text-[var(--muted)]">No resident invitations have been generated for this home.</div>
            ) : null}
          </div>
        </section>
      ) : null}

      {showInvite ? (
        <ModalShell
          title={artifact ? "Resident setup invite" : "Invite resident"}
          subtitle={artifact ? "Share this secure one-time setup link or QR code with the resident." : "Access begins when the resident accepts the invitation."}
          onClose={() => setShowInvite(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setShowInvite(false)}>Close</Button>
              {!artifact ? <Button onClick={() => void createInvite()} disabled={busyAction === "create-invite"}>{busyAction === "create-invite" ? "Creating…" : "Create invite"}</Button> : null}
            </>
          }
        >
          {!artifact ? (
            <div className="space-y-5">
              <label className="block">
                <span className="text-xs font-medium text-[var(--ink)]">Resident name</span>
                <Input className="mt-2" placeholder="Resident full name" value={inviteName} onChange={(event) => setInviteName(event.target.value)} />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[var(--ink)]">Resident email</span>
                <Input className="mt-2" type="email" placeholder="resident@example.com" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} />
              </label>
              <div>
                <p className="text-xs font-medium text-[var(--ink)]">Access role</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {ROLE_OPTIONS.map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      onClick={() => setInviteRole(option.value)}
                      className={cx(
                        "rounded-xl border px-3 py-3 text-left transition",
                        inviteRole === option.value
                          ? "border-blue-500/50 bg-blue-500/15 shadow-lg shadow-blue-950/20"
                          : "border-[var(--line)] bg-[var(--panel)] hover:bg-[var(--panel)]"
                      )}
                    >
                      <span className="block text-sm font-medium text-[var(--ink)]">{option.label}</span>
                      <span className="mt-1 block text-xs text-[var(--muted)]">{option.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-xs leading-5 text-[var(--muted)]">
                Oyi creates a one-time setup link and QR code. New residents create credentials; existing users sign in to accept without changing their account.
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-[1fr_190px]">
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-[var(--ois-status-stable)]">
                    <Check className="h-4 w-4" />
                    Secure invite ready
                  </div>
                  <p className="mt-2 text-xs text-[var(--ois-status-stable)]">Expires {formatDate(artifact.invite.expires_at)}</p>
                  <p className="mt-1 text-xs text-[var(--ois-status-stable)]">Email delivery: {artifact.invite.delivery_status || "pending"}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-[var(--ink)]">Setup link</p>
                  <p className="mt-2 break-all rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-3 text-xs leading-5 text-[var(--ink)]">{artifact.inviteUrl}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => void copySetupLink()}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copy setup link
                  </Button>
                  <a
                    href={artifact.qrDataUrl}
                    download={`oyi-home-invite-${artifact.invite.id}.png`}
                    className="inline-flex items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-2 text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--panel)]"
                  >
                    <Download className="mr-2 h-4 w-4" />
                    Download QR
                  </a>
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line)] bg-white p-3">
                <img src={artifact.qrDataUrl} alt="Resident setup QR code" className="aspect-square w-full" />
              </div>
            </div>
          )}
        </ModalShell>
      ) : null}

      {editMember ? (
        <ModalShell
          title="Edit member access"
          subtitle="Change this home’s role and access status. Their Oyi account stays unchanged."
          onClose={() => setEditMember(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setEditMember(null)}>Cancel</Button>
              <Button onClick={() => void saveMember()} disabled={busyAction === `member:${editMember.id}`}>Save changes</Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2 rounded-lg border border-[var(--line)] px-3 py-2 text-sm"><p className="font-medium">{editMember.full_name || editMember.username || "Resident"}</p><p className="text-xs text-[var(--muted)]">{editMember.email}</p></div>
            <label>
              <span className="text-xs text-[var(--muted)]">Role</span>
              <select className="mt-2 w-full rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-sm text-[var(--ink)] outline-none" value={editMember.role} onChange={(event) => setEditMember({ ...editMember, role: event.target.value })}>
                {ROLE_OPTIONS.filter(option=>option.value!=="owner").map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                {!ROLE_OPTIONS.some(option=>option.value===editMember.role) ? <option value={editMember.role}>{editMember.role}</option> : null}
              </select>
            </label>
            <label>
              <span className="text-xs text-[var(--muted)]">Access status</span>
              <select className="mt-2 w-full rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-sm text-[var(--ink)] outline-none" value={editMember.status} onChange={(event) => setEditMember({ ...editMember, status: event.target.value })}>
                <option value="active">Active</option>
                <option value="disabled">Suspended</option>
              </select>
            </label>
          </div>
        </ModalShell>
      ) : null}

      {removeMember ? (
        <ModalShell
          title="Remove member?"
          subtitle="This removes the member's access to this home. It does not delete their Oyi account."
          onClose={() => setRemoveMember(null)}
          maxWidth="max-w-md"
          footer={
            <>
              <Button variant="ghost" onClick={() => setRemoveMember(null)}>Keep member</Button>
              <Button variant="danger" onClick={() => void confirmRemoveMember()} disabled={busyAction === `remove:${removeMember.id}`}>Remove access</Button>
            </>
          }
        >
          <p className="text-sm text-[var(--ink)]">{removeMember.users?.email || "This resident"} will lose home access immediately.</p>
        </ModalShell>
      ) : null}

      {revokeInvite ? (
        <ModalShell
          title="Revoke invite?"
          subtitle="The resident will no longer be able to activate this setup link."
          onClose={() => setRevokeInvite(null)}
          maxWidth="max-w-md"
          footer={
            <>
              <Button variant="ghost" onClick={() => setRevokeInvite(null)}>Keep invite</Button>
              <Button variant="danger" onClick={() => void confirmRevoke()} disabled={busyAction === `revoke:${revokeInvite.id}`}>Revoke invite</Button>
            </>
          }
        >
          <div className="flex items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3">
            <Clock3 className="h-4 w-4 text-amber-300" />
            <p className="text-sm text-[var(--ink)]">{revokeInvite.invited_email || "Resident invitation"}</p>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}
