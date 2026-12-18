import { redirect } from "next/navigation";
import FacilityHomePreview from "./FacilityHomePreview";
import "./preview.css";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default function Page() {
  if (process.env.VERCEL_ENV !== "preview" && !(process.env.NODE_ENV === "development" && process.env.OYI_FACILITY_SHELL_PREVIEW === "1")) redirect("/overview");
  return <FacilityHomePreview />;
}
