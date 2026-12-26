import type { Metadata } from "next";
import { TryApp } from "@/components/try/try-app";

export const metadata: Metadata = { title: "Try a practice sale · Tinkerbird", description: "Run a whole sale on one phone, with pretend money: type a price, play the customer, and hear the counter say it." };

export default function Page() {
  return <TryApp />;
}
