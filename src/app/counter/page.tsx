import type { Metadata } from "next";
import { CounterApp } from "@/components/counter/counter-app";

// `no-referrer`: the page is opened from a link that holds a key, and nothing about it should travel on.
export const metadata: Metadata = { title: "Counter · Tinkerbird", appleWebApp: { capable: true, title: "Counter", statusBarStyle: "black-translucent" }, robots: { index: false }, referrer: "no-referrer" };

export default function Page() {
  return <CounterApp />;
}
