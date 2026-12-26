import { createPublicClient, createWalletClient, custom, encodeFunctionData, erc20Abi, fallback, http, type Address, type EIP1193Provider, type Hex } from "viem";
import { bsc } from "viem/chains";
import { BNB_USDT, PERMIT2 } from "../anoma/deployment";
import { OPERATORS } from "../counter/confirm";
import type { Draft } from "./payment";

/**
 * Wallet apps that can open a page in their own browser. A phone's camera opens the ordinary one, which has no wallet
 * in it, so the customer has to be handed over. Formats are from each wallet's documentation or code, read 2026-12-25.
 * The sale sits after a `#`, so if a wallet drops that part the page asks the customer to scan from inside the wallet.
 */
export const APPS: readonly { name: string; link: (page: string) => string }[] = [
  {
    name: "Binance Wallet",
    link: (page) => {
      // Escaped, because Binance cuts what's inside at a bare `#` and the sale is lost. Its own helper doesn't do this.
      const inside = `bnc://app.binance.com/mp/app?appId=yFK5FCqYprrXDiVFbhyRx7&startPagePath=${btoa("/pages/browser/index")}&startPageQuery=${btoa(`url=${encodeURIComponent(page)}&defaultChainId=${BNB_USDT.chainId}`)}`;
      return `https://app.binance.com/en/download?_dp=${btoa(inside)}`;
    },
  },
  { name: "MetaMask", link: (page) => `https://link.metamask.io/dapp/${page.replace(/^https?:\/\//, "")}` },
  { name: "Trust Wallet", link: (page) => `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(page)}` },
  { name: "OKX Wallet", link: (page) => `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(page)}`)}` },
];

export type Found = { id: string; name: string; provider: EIP1193Provider };

/** Finds the wallets in this browser. Calls `tell` again whenever another one speaks up. */
export function findWallets(tell: (found: Found[]) => void): () => void {
  const found = new Map<string, Found>();
  const hear = (event: Event) => {
    const { info, provider } = (event as CustomEvent<{ info?: { uuid?: string; name?: string }; provider?: EIP1193Provider }>).detail ?? {};
    if (!info?.uuid || !provider) return;
    found.delete("own");
    found.set(info.uuid, { id: info.uuid, name: String(info.name ?? "Wallet").slice(0, 24), provider });
    tell([...found.values()]);
  };
  addEventListener("eip6963:announceProvider", hear);
  dispatchEvent(new Event("eip6963:requestProvider"));
  // Older wallet browsers only leave this behind.
  const own = window as { ethereum?: EIP1193Provider; binancew3w?: { ethereum?: EIP1193Provider } };
  const provider = own.ethereum ?? own.binancew3w?.ethereum;
  if (!found.size && provider) found.set("own", { id: "own", name: "Your wallet", provider });
  tell([...found.values()]);
  return () => removeEventListener("eip6963:announceProvider", hear);
}

/** What the payment asks of a customer's wallet. Each of these may open a prompt. */
export const ask = ({ provider }: Found) => {
  const client = (account?: Address) => createWalletClient({ account, chain: bsc, transport: custom(provider) });
  return {
    address: async () => (await client().requestAddresses())[0],
    chainId: () => client().getChainId(),
    async useBnbChain() {
      try {
        await client().switchChain({ id: bsc.id });
      } catch (error) {
        if (refused(error)) throw error;
        await client().addChain({ chain: bsc });
        await client().switchChain({ id: bsc.id });
      }
    },
    /** Lets Permit2 move exactly this much, and no more. */
    allow: (from: Address, amount: bigint) => client(from).sendTransaction({ account: from, chain: bsc, to: BNB_USDT.token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [PERMIT2, amount] }) }),
    sign: (from: Address, toSign: Draft["toSign"]) => client(from).signTypedData({ account: from, ...toSign }),
  };
};
export type Wallet = ReturnType<typeof ask>;

/** The customer said no. It can be buried several errors deep. */
export function refused(error: unknown): boolean {
  for (let e = error as { code?: unknown; name?: string; cause?: unknown } | undefined, i = 0; e && i < 6; e = e.cause as typeof e, i += 1)
    if (e.code === 4001 || e.name === "UserRejectedRequestError") return true;
  return false;
}

const BITMAP = [{ type: "function", name: "nonceBitmap", stateMutability: "view", inputs: [{ name: "owner", type: "address" }, { name: "word", type: "uint256" }], outputs: [{ type: "uint256" }] }] as const;

/** What the payment page reads from BNB Chain. It never asks the wallet: these answers decide whether it's safe to pay again. */
export function readChain() {
  const client = createPublicClient({ chain: bsc, transport: fallback(OPERATORS.map(({ url }) => http(url, { timeout: 6000, retryCount: 1 }))) });
  return {
    usdt: (who: Address) => client.readContract({ address: BNB_USDT.token, abi: erc20Abi, functionName: "balanceOf", args: [who] }),
    allowed: (who: Address) => client.readContract({ address: BNB_USDT.token, abi: erc20Abi, functionName: "allowance", args: [who, PERMIT2] }),
    /** What allowing costs, in BNB, with room to spare, against what the wallet has. */
    canAffordToAllow: async (who: Address) => {
      const [have, price] = await Promise.all([client.getBalance({ address: who }), client.getGasPrice()]);
      return have >= price * 70_000n;
    },
    done: async (hash: Hex) => (await client.waitForTransactionReceipt({ hash, pollingInterval: 700, timeout: 60_000 })).status === "success",
    /** The chain's own clock. A phone's can be minutes wrong, and signatures live and die by this one. */
    time: async () => Number((await client.getBlock()).timestamp) * 1000,
    /**
     * Whether a signed payment had taken the money, and the chain's time at that same block. Each signature has its own
     * number, ticked off when it is used. Both come from one block, so a node that lags can't give half an answer.
     */
    async used(who: Address, nonce: bigint) {
      const { number, timestamp } = await client.getBlock();
      const bits = await client.readContract({ address: PERMIT2, abi: BITMAP, functionName: "nonceBitmap", args: [who, nonce >> 8n], blockNumber: number });
      return { used: ((bits >> (nonce & 255n)) & 1n) === 1n, at: Number(timestamp) * 1000 };
    },
  };
}
export type Chain = ReturnType<typeof readChain>;
