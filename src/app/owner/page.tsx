import type { Metadata } from "next";
import { OwnerApp } from "@/components/owner/owner-app";

export const metadata: Metadata = { title: "Your shop · Tinkerbird", appleWebApp: { capable: true, title: "Tinkerbird", statusBarStyle: "black-translucent" }, robots: { index: false }, referrer: "no-referrer" };

export default function Page() {
  return <OwnerApp />;
}
