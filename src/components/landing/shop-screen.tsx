"use client";

import { useMemo, useState } from "react";
import type { Hex } from "viem";
import { CounterScreen } from "@/components/counter/counter-screen";
import type { Sale } from "@/lib/counter/sale";
import type { Snapshot } from "@/lib/counter/session";
import { FRESH_MS, viewOf } from "@/lib/counter/view";

export type Moment = "waiting" | "checking" | "heard" | "earlier" | "deaf";
/** The payment that is on it, if one is, and when it was heard. */
export type Shown = { word: string; amount: bigint; tag: string; at: number };
type Props = { moment: Moment; paid: Shown | null; level: () => number };

const DUE = 50_000_000_000_000_000n, TAG: Hex = "0x1";
const nothing = () => {};

/** What a counter would know at this moment. Its screen is then worked out by the counter's own rules, not drawn for this page. */
function known(moment: Moment, paid: Shown | null, now: number): Snapshot {
  const sale: Sale = { id: "sale", nonce: new Uint8Array(16), word: paid?.word ?? "ukulele", due: paid?.amount ?? DUE, openedAt: now - 30_000, expiresAt: now + 3_600_000, closed: false, paidAt: null };
  const landed = moment === "heard" || moment === "earlier", at = moment === "earlier" ? now - FRESH_MS : now;
  return {
    counter: "Front counter", ears: { feeds: ["one"], caughtUp: true }, pulse: true, paused: false, place: "here", offline: false, triedAt: null, heardOnce: true, missed: null, sound: "on", recalled: true, broken: null,
    sales: [sale], payments: [], saleId: sale.id, deafSince: moment === "deaf" ? now : null,
    checking: moment === "checking" ? [{ tag: TAG, saleId: sale.id, amount: sale.due, stuck: false }] : [],
    notices: landed ? [{ tag: (paid?.tag ?? TAG) as Hex, tx: TAG, outcome: { kind: "heard", sale, arrived: sale.due, total: sale.due, extra: 0n, payments: 1 }, at, landed: at, live: true, order: 1 }] : [],
  };
}

/** The real counter's screen, for the phone in the picture. Nobody can press it there. */
export default function ShopScreen({ moment, paid, level }: Props) {
  const [opened] = useState(() => Date.now()), now = paid?.at ?? opened;
  const view = useMemo(() => viewOf(known(moment, paid, now), { typing: null, asking: false }, now), [moment, paid, now]);
  // Scanned with a real phone, the code opens the practice sale there. It never opens a payment.
  return <CounterScreen shown view={view} counter="Front counter" code={`${location.origin}/try`} level={level} onAction={nothing} onKey={nothing} onSound={nothing} />;
}
