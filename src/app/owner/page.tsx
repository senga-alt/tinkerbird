import type { Metadata } from "next";
import { OwnerApp } from "@/components/owner/owner-app";

export const metadata: Metadata = { title: "Your shop · Tinkerbird", robots: { index: false }, referrer: "no-referrer" };

export default function Page() {
  return <OwnerApp />;
}
