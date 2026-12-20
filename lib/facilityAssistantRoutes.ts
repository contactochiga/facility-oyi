// Facility operator workspaces only. Home already has full chat; onboarding,
// platform administration and the separate Luna simulator are not live workspaces.
export const facilityAssistantRoutes = [
  "/alerts", "/automation", "/cameras", "/community", "/digital-twin",
  "/environment", "/estate-structure", "/facility-administration",
  "/hardware-devices", "/maintenance", "/messages", "/security-access",
  "/services", "/traffic", "/wallets", "/water",
] as const;

export function hasFacilityAssistantDock(pathname: string) {
  return facilityAssistantRoutes.some(route => route === pathname) ||
    /^\/homes\/[^/]+\/(rooms|users)$/.test(pathname);
}

// Only share explicit operational navigation context, not arbitrary query data
// from account or integrations screens.
const FILTER_KEYS = [
  "tab", "view", "panel", "homeId", "buildingId", "roomId", "deviceId",
  "cameraId", "meterId", "providerId", "serviceId", "requestId", "ticketId",
  "visitorId", "incidentId", "transactionId", "notificationId", "threadId", "postId",
] as const;

export function facilityAssistantFilters(params: Pick<URLSearchParams, "get">) {
  const values: Array<[string, string]> = [];
  for (const key of FILTER_KEYS) {
    const value = params.get(key)?.trim();
    if (value && value.length <= 160 && /^[a-zA-Z0-9_-]+$/.test(value)) values.push([key, value]);
  }
  return Object.fromEntries(values);
}

export function isFacilityAssistantPageLink(route: unknown): route is string {
  return typeof route === "string" && route.startsWith("/") && !route.startsWith("//") &&
    !/[\\\u0000-\u001f\u007f]/.test(route);
}
