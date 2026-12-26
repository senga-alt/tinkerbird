import type { Address, Hex } from "viem";

/** Where AnomaPay lives on BNB Chain, and which token a counter accepts. */
export type Deployment = {
  chainId: number;
  /** Emits one `ResourcePayload` event for every coin a payment creates. */
  adapter: Address;
  /** Holds the tokens behind the coins. */
  forwarder: Address;
  /** Identifies AnomaPay's transfer rules. A coin made under other rules may not be backed. */
  transferLogic: Hex;
  token: Address;
  tokenDecimals: number;
  tokenSymbol: string;
};

/** AnomaPay v2, USDT. Read from AnomaPay's live settings and checked by hand on 2026-12-25. */
export const BNB_USDT: Deployment = {
  chainId: 56,
  adapter: "0x96F77C57a9fD3C3bD9fa249dEd3D81335BFD053b",
  forwarder: "0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607",
  transferLogic: "0xbcab4a348e091a47923a602d09d79077ff8a31f227355c9acdf628b6900db9f3",
  token: "0x55d398326f99059fF775485246999027B3197955",
  tokenDecimals: 18,
  tokenSymbol: "USDT",
};

/** AnomaPay's own server. It makes the proof for a payment and sends it to BNB Chain. It needs no key and answers browsers. */
export const SERVER = "https://pay.v2.prod.heliax.app";

/** The part of AnomaPay's public settings that says where it is. */
export type Whereabouts = { protocolAdapterAddress: string; forwarderAddress: string; transferLogicVerifyingKey: string };
const same = (a: string, b: string) => a.replace(/^0x/, "").toLowerCase() === b.replace(/^0x/, "").toLowerCase();
/** Whether AnomaPay still uses the contracts and the rules we checked by hand. */
export const isHere = (live: Whereabouts, on: Deployment = BNB_USDT) =>
  same(live.protocolAdapterAddress, on.adapter) && same(live.forwarderAddress, on.forwarder) && same(live.transferLogicVerifyingKey, on.transferLogic);

export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
