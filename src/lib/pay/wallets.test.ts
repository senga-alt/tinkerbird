import { describe, expect, it } from "vitest";
import { APPS } from "./wallets";

const page = "https://tinkerbird.vercel.app/pay#1.q83vEjRWeJCrze8SNFZ4kA.2qm0..t7k3f9.Ukulele.anoma1-pay_address.RnJvbnQgY291bnRlcg";
const link = (name: string) => new URL(APPS.find((app) => app.name === name)!.link(page));

/** Each wallet app gets its link its own way. This reads each one as that app does, down to the page it opens. */
const opened: Record<string, () => string | null> = {
  "Binance Wallet": () => new URLSearchParams(query()).get("url"),
  MetaMask: () => link("MetaMask").href.replace("https://link.metamask.io/dapp/", "https://"),
  "Trust Wallet": () => link("Trust Wallet").searchParams.get("url"),
  "OKX Wallet": () => new URL(link("OKX Wallet").searchParams.get("deeplink")!).searchParams.get("dappUrl"),
};
const query = () => atob(new URL(atob(link("Binance Wallet").searchParams.get("_dp")!)).searchParams.get("startPageQuery")!);

describe("handing the customer to a wallet app", () => {
  it.each(APPS.map(({ name }) => name))("%s opens the same page with its sale", (name) => expect(opened[name]()).toBe(page));

  // Seen on an iPhone, 2026-12-26: Binance cuts its query at a bare `#`, and the page opened without its sale.
  it("gives Binance no bare # to cut at", () => {
    expect(query()).not.toContain("#");
    expect(new URLSearchParams(query()).get("defaultChainId")).toBe("56");
  });
});
