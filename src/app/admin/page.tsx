import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin-dashboard";

export const metadata: Metadata = {
  title: "LendLoop — Admin",
  description: "LendLoop administration console.",
};

export default function AdminPage() {
  return <AdminDashboard />;
}
