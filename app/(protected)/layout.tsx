// app/(protected)/layout.tsx
"use client";

import { useEffect } from "react";
import { isExpired } from "@/lib/auth";
import { useSessionStore } from "@/store/useSessionStore";
import { usePathname, useRouter } from "next/navigation";
import { connectFacilityRealtime, disconnectFacilityRealtime } from "@/services/facilityRealtime";
import { WorkflowDetailDrawerHost } from "@/components/modules/WorkflowDetailDrawer";
import { PredictionDetailDrawerHost } from "@/components/modules/PredictionDetailDrawer";
import { InfrastructureDetailDrawerHost } from "@/components/modules/InfrastructureDetailDrawer";
import { useContextStore } from "@/store/useContextStore";
import { facilityModuleForPath } from "@/lib/moduleRegistry";
import FacilityHomePreview from "./oyi-home-preview/FacilityHomePreview";
import { cleanupFacilityPushRegistration, ensureFacilityPushRegistration } from "@/services/pushRegistrationService";
import { useViewportDockLayout } from "@/hooks/useViewportDockLayout";
import { authService } from "@/services/authService";

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { hydrate, hydrated, token, user, patchUser } = useSessionStore();
  const { context, refresh: refreshContext, clear: clearContext } = useContextStore();
  const pathname = usePathname();
  const router = useRouter();
  const activeToken = hydrated && token && user && !isExpired(user) ? token : null;
  const actorId = activeToken ? user?.id ?? null : null;
  const estateId = context?.estate_id ?? user?.estate_id ?? null;
  useViewportDockLayout({ active: true });

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    if (activeToken) return;
    const query = typeof window === "undefined" ? "" : window.location.search.replace(/^\?/, "");
    const destination = `${pathname || "/home"}${query ? `?${query}` : ""}`;
    router.replace(`/login?next=${encodeURIComponent(destination)}`);
  }, [activeToken, hydrated, pathname, router]);

  useEffect(() => {
    if (!hydrated) return;
    if (!activeToken) {
      clearContext();
      void cleanupFacilityPushRegistration();
      return;
    }

    let active = true;
    void refreshContext();
    void ensureFacilityPushRegistration();
    // Profile enrichment must not restart session bootstrap or reconnect the socket.
    void authService.myContext().then((res) => {
      if (!active || useSessionStore.getState().token !== activeToken) return;
      if (res?.ok && (res.user || res.profile)) {
        const profile = { ...(res.profile || {}), ...(res.user || {}) };
        if (profile.id !== useSessionStore.getState().user?.id) return;
        const fullName = typeof profile.full_name === "string" ? profile.full_name.trim() : "";
        patchUser({
          ...(fullName ? { full_name: fullName } : {}),
          avatar_url: profile.avatar_url ?? null,
          profile_image_url: profile.profile_image_url ?? null,
          phone: profile.phone ?? null,
        });
      }
    }).catch(() => { /* Optional profile enrichment must not break session bootstrap. */ });
    return () => { active = false; };
  }, [activeToken, clearContext, hydrated, patchUser, refreshContext]);

  useEffect(() => {
    if (!activeToken || !actorId) {
      disconnectFacilityRealtime();
      return;
    }
    connectFacilityRealtime({ token: activeToken, estateId, userId: actorId });
    return () => disconnectFacilityRealtime();
  }, [activeToken, actorId, estateId]);

  if (!activeToken) {
    return (
      <div className="grid place-items-center overflow-hidden bg-zinc-950" style={{ height: "var(--oyi-viewport-height)" }}>
        <div className="absolute inset-0 bg-grid opacity-[0.10]" />
        <div className="relative flex items-center gap-3 text-sm text-zinc-400">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-sky-400" />
          Securing operator session
        </div>
      </div>
    );
  }

  if (pathname === "/oyi-home-preview" || pathname === "/home") return children;

  const activeModule = facilityModuleForPath(pathname);
  const workspace = pathname === "/messages" ? "messages" : activeModule?.key === "hardware-devices" ? "assets" : activeModule?.key || "facility-workspace";
  return <FacilityHomePreview workspace={workspace}>
    {children}
    <WorkflowDetailDrawerHost />
    <PredictionDetailDrawerHost />
    <InfrastructureDetailDrawerHost />
  </FacilityHomePreview>;
}
