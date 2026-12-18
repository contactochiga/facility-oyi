// app/(protected)/layout.tsx
"use client";

import { useEffect } from "react";
import Sidebar from "@/components/shell/Sidebar";
import { FacilityShellProvider } from "@/components/shell/FacilityShellContext";
import { isExpired } from "@/lib/auth";
import { useSessionStore } from "@/store/useSessionStore";
import { usePathname, useRouter } from "next/navigation";
import { connectFacilityRealtime, disconnectFacilityRealtime } from "@/services/facilityRealtime";
import MobileModuleFooter from "@/components/navigation/MobileModuleFooter";
import TabletModuleRail from "@/components/navigation/TabletModuleRail";
import { WorkflowDetailDrawerHost } from "@/components/modules/WorkflowDetailDrawer";
import { PredictionDetailDrawerHost } from "@/components/modules/PredictionDetailDrawer";
import { InfrastructureDetailDrawerHost } from "@/components/modules/InfrastructureDetailDrawer";
import { useContextStore } from "@/store/useContextStore";
import FacilityAssistantSheet from "@/components/shell/FacilityAssistantSheet";
import FacilityOyiHubLauncher from "@/components/shell/FacilityOyiHubLauncher";
import ShellTopbar from "@/components/shell/ShellTopbar";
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
    const destination = `${pathname || "/overview"}${query ? `?${query}` : ""}`;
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
        patchUser({ avatar_url: profile.avatar_url ?? null, profile_image_url: profile.profile_image_url ?? null, phone: profile.phone ?? null });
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

  const workspace = pathname === "/hardware-devices" ? "assets" : pathname === "/maintenance" ? "maintenance" : null;
  if (workspace) return <FacilityHomePreview workspace={workspace}>
    {children}
    <WorkflowDetailDrawerHost />
    <PredictionDetailDrawerHost />
    <InfrastructureDetailDrawerHost />
  </FacilityHomePreview>;

  return (
    <div className="overflow-hidden bg-zinc-950" style={{ height: "var(--oyi-viewport-height)", width: "100%", maxWidth: "100vw" }}>
      <div className="absolute inset-0 bg-grid opacity-[0.10]" />

      <div className="relative flex overflow-hidden" style={{ height: "var(--oyi-viewport-height)", width: "100%", maxWidth: "100vw" }}>
        <Sidebar mobileOpen={false} onClose={() => undefined} />
        <TabletModuleRail />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ height: "var(--oyi-viewport-height)", width: "100%", maxWidth: "100vw" }}>
          <FacilityShellProvider openMenu={() => undefined}>
            <ShellTopbar />
            <main key={context?.estate_id || (user as any)?.estate_id || "facility"} className="flex-1 min-h-0 overflow-x-hidden overflow-y-auto px-3 pb-[calc(104px+env(safe-area-inset-bottom))] pt-3 sm:px-5 sm:pb-6 sm:pt-5 xl:px-7 xl:pt-6">
              {children}
            </main>
            <MobileModuleFooter />
            <FacilityOyiHubLauncher />
            <FacilityAssistantSheet />
            <WorkflowDetailDrawerHost />
            <PredictionDetailDrawerHost />
            <InfrastructureDetailDrawerHost />
          </FacilityShellProvider>
        </div>
      </div>
    </div>
  );
}
