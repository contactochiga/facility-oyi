import { Activity, Building2, DoorOpen, FlaskConical, LayoutGrid, Settings, ShieldCheck, Users, Wallet, Wrench, Zap, type LucideIcon } from "lucide-react";

const workspaceIcons: Readonly<Record<string, LucideIcon>> = {
  "estate-structure": Building2,
  "hardware-devices": LayoutGrid,
  "security-access": ShieldCheck,
  utilities: Zap,
  "environment-sensors": FlaskConical,
  "traffic-mobility": DoorOpen,
  maintenance: Wrench,
  community: Users,
  wallets: Wallet,
  automation: Zap,
  "facility-administration": Settings,
};

export function facilityWorkspaceIcon(key: string): LucideIcon {
  return Object.prototype.hasOwnProperty.call(workspaceIcons, key) ? workspaceIcons[key] : Activity;
}
