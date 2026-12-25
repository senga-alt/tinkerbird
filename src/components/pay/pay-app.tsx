"use client";

import { useCallback, useEffect, useState } from "react";
import type { Checkout, Keep, State } from "@/lib/pay/checkout";
import type { Found, Wallet } from "@/lib/pay/wallets";
import { viewOf, type Action, type Page } from "@/lib/pay/view";
import { PayScreen } from "./pay-screen";

/** How long a finished payment is remembered on this phone. */
const FORGET_MS = 24 * 3_600_000;
const PREFIX = "tinkerbird:pay:";

/** This phone's note of one payment. Private browsing may refuse to store it, so it is held here as well. */
function notebook(sale: string): Keep {
  let held: ReturnType<Keep["read"]> = null;
  try {
    for (const name of Object.keys(localStorage))
      if (name.startsWith(PREFIX) && !(Date.now() - JSON.parse(localStorage.getItem(name) ?? "{}").since < FORGET_MS)) localStorage.removeItem(name);
  } catch {}
  return {
    read() { try { return JSON.parse(localStorage.getItem(PREFIX + sale) ?? "null") ?? held; } catch { return held; } },
    write(record) { held = record; try { if (record) localStorage.setItem(PREFIX + sale, JSON.stringify(record)); else localStorage.removeItem(PREFIX + sale); } catch {} },
  };
}

const START: Page = { offer: undefined, payment: { at: "open" }, fee: 0n, wallets: null, apps: [], phone: true, choosing: false, copied: false, online: true, failed: false };
type Tools = { checkout: Checkout; ask: (found: Found) => Wallet; clock: () => number };

export function PayApp() {
  const [page, setPage] = useState<Page>(START);
  const [tools, setTools] = useState<Tools | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const [now, setNow] = useState(0);
  const change = useCallback((next: Partial<Page>) => setPage((was) => ({ ...was, ...next })), []);

  useEffect(() => {
    let over = false;
    const ends: (() => void)[] = [];
    const run = async () => {
      const code = location.hash.slice(1);
      const [{ decodeOffer }, { createCheckout }, wallets, server] = await Promise.all([import("@/lib/shop/sale-link"), import("@/lib/pay/checkout"), import("@/lib/pay/wallets"), import("@/lib/pay/server")]);
      if (over) return;
      const offer = decodeOffer(code);
      if (!offer) return change({ offer });
      const chain = wallets.readChain();
      // The chain's clock decides when a sale has closed. This phone's own may be minutes out.
      let ahead = 0;
      const clock = () => Date.now() - ahead;
      await Promise.race([chain.time().then((time) => { const by = Date.now() - time; if (Math.abs(by) > 20_000) ahead = by; }, () => {}), new Promise((next) => setTimeout(next, 4000))]);
      if (over) return;
      const checkout = createCheckout({
        offer, chain, server: server as never, now: clock, refused: wallets.refused, keep: notebook(code.split(".").slice(1, 4).join(".")),
        // The kit that builds the payment is large. It loads while the customer reads.
        make: async (...of) => (await import("@/lib/pay/payment")).draft(of[0], of[1], of[2], of[3], of[4]),
      });
      void import("@/lib/pay/payment").catch(() => {});
      const tell = () => { setNow(clock()); change({ payment: checkout.getState() as State, fee: checkout.fee() }); };
      ends.push(checkout.subscribe(tell), checkout.stop);
      checkout.resume();
      ends.push(wallets.findWallets((all) => { setFound(all); change({ wallets: all.map(({ id, name }) => ({ id, name })) }); }));
      change({ offer, apps: wallets.APPS.map(({ name, link }) => ({ name, to: link(location.href) })), phone: matchMedia("(pointer: coarse)").matches, online: navigator.onLine });
      setNow(clock());
      setTools({ checkout, ask: wallets.ask, clock });
      const timer = setInterval(() => setNow(clock()), 1000);
      ends.push(() => clearInterval(timer));
    };
    run().catch(() => over || change({ failed: true }));
    const again = () => location.reload();
    const line = () => change({ online: navigator.onLine });
    addEventListener("hashchange", again);
    addEventListener("online", line);
    addEventListener("offline", line);
    return () => { over = true; ends.forEach((end) => end()); removeEventListener("hashchange", again); removeEventListener("online", line); removeEventListener("offline", line); };
  }, [change]);

  // Leaving while a payment is being signed or handed over could lose it.
  const { at } = page.payment;
  useEffect(() => {
    if (at !== "moving") return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [at]);

  const act = (action: Action) => {
    const pay = (id?: string) => {
      const wallet = found.find((one) => one.id === id) ?? found[0];
      if (!wallet || !tools) return change({ choosing: true });
      change({ choosing: false });
      void tools.checkout.pay(tools.ask(wallet));
    };
    switch (action.do) {
      case "pay": return pay(used);
      case "use": setUsed(action.wallet); return pay(action.wallet);
      case "choose": return change({ choosing: true });
      case "back": tools?.checkout.back(); return change({ choosing: false, copied: false });
      case "copy": return void navigator.clipboard.writeText(location.href).then(() => change({ copied: true }), () => {});
      case "reload": return location.reload();
    }
  };
  const [used, setUsed] = useState<string>();

  return <PayScreen view={viewOf(page, now)} counter={page.offer?.counter ?? null} onAction={act} />;
}
