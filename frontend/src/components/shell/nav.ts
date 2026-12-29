import { AppWindow, BookOpen, Bug, FileChartColumn, FlaskConical, LayoutDashboard, Radar, Settings, ShieldCheck, type LucideIcon } from "lucide-react";

export const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/applications", label: "Applications", icon: AppWindow },
  { href: "/scans", label: "Security Scans", icon: Radar },
  { href: "/playground", label: "Red Team Playground", icon: FlaskConical },
  { href: "/vulnerabilities", label: "Vulnerabilities", icon: Bug },
  { href: "/shield", label: "Shield", icon: ShieldCheck },
  { href: "/library", label: "Attack Library", icon: BookOpen },
  { href: "/reports", label: "Reports", icon: FileChartColumn },
  { href: "/settings", label: "Settings", icon: Settings },
];
