import type { Metadata } from "next";
import { PayApp } from "@/components/pay/pay-app";

// `no-referrer`: the link holds the sale, and no other site should be told about it.
export const metadata: Metadata = { title: "Pay · Tinkerbird", robots: { index: false }, referrer: "no-referrer" };

export default function Page() {
  return <PayApp />;
}
