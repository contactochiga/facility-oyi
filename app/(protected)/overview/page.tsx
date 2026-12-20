import { redirect } from "next/navigation";

// Keep old bookmarks working without restoring the retired dashboard.
export default function LegacyOverviewRoute() {
  redirect("/home");
}
