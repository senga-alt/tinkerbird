import { bigIntReplacer } from "@anomaorg/anoma-app-sdk/primitives";
import type { Parameters } from "@anomaorg/anoma-app-sdk";
import type { Hex } from "viem";
import { z } from "zod";
import { BNB_USDT } from "../anoma/deployment";

/** AnomaPay's own server. It makes the proof for a payment and sends it to BNB Chain. It needs no key and answers browsers. */
const SERVER = "https://pay.v2.prod.heliax.app";
const CHAIN = "bsc";

/** What went wrong, in terms of what the customer can do about it. */
export class PayError extends Error {
  constructor(readonly reason: "changed" | "busy" | "refused" | "offline", message: string) { super(message); }
}

const key = z.string().regex(/^(0x)?[0-9a-f]{64,66}$/i).transform((text) => `0x${text.replace(/^0x/, "")}` as Hex);
const Chain = z.object({
  chainId: z.number(), enabled: z.boolean(), protocolAdapterAddress: z.string(), forwarderAddress: z.string(), transferLogicVerifyingKey: z.string(),
  feeAuthorityPk: key, feeDiscoveryPk: key, feeEncryptionPk: key, feeNullifierKeyCommitment: key,
});
export type Settings = z.infer<typeof Chain>;

const Status = z.object({ status: z.enum(["pending", "validating", "proofGeneration", "broadcast", "completed", "failed"]), transactionHash: z.string().nullish() });
export type Status = z.infer<typeof Status>;

async function ask(path: string, body?: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(SERVER + path, {
      ...(body !== undefined && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body, bigIntReplacer) }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new PayError("offline", "AnomaPay’s server didn’t answer.");
  }
  if (response.ok) return response.json();
  const text = (await response.text().catch(() => "")).slice(0, 200);
  throw new PayError(response.status === 429 || response.status >= 500 ? "busy" : "refused", `${path} ${response.status} ${text}`);
}

const same = (a: string, b: string) => a.replace(/^0x/, "").toLowerCase() === b.replace(/^0x/, "").toLowerCase();

/** AnomaPay's settings for BNB Chain. If its contracts aren't the ones we checked by hand, nothing gets signed. */
export async function settings(): Promise<Settings> {
  const all = z.object({ configurations: z.array(z.object({ chainId: z.number() }).loose()) }).parse(await ask("/configuration/all"));
  const found = Chain.safeParse(all.configurations.find((c) => c.chainId === BNB_USDT.chainId));
  if (!found.success || !found.data.enabled) throw new PayError("changed", "AnomaPay isn’t taking payments on BNB Chain.");
  const live = found.data;
  if (!same(live.protocolAdapterAddress, BNB_USDT.adapter) || !same(live.forwarderAddress, BNB_USDT.forwarder) || !same(live.transferLogicVerifyingKey, BNB_USDT.transferLogic))
    throw new PayError("changed", "AnomaPay has moved to contracts we haven’t checked.");
  return live;
}

/** The server spells a coin's fields with underscores; the kit doesn't. */
const spelled = (resource: object) => Object.fromEntries(Object.entries(resource).map(([name, value]) => [name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), value]));
const wire = ({ resources }: Parameters) => ({
  resources: resources.map((item) => ("consumed" in item ? { consumed: { ...item.consumed, resource: spelled(item.consumed.resource) } } : { created: { ...item.created, resource: spelled(item.created.resource) } })),
});

/** What AnomaPay wants for making this payment, in the token's smallest unit. Often nothing. */
export async function quote(payment: Parameters): Promise<bigint> {
  const fee = z.object({ baseFee: z.coerce.bigint(), percentageFee: z.coerce.bigint() }).parse(await ask(`/transactions/${CHAIN}/estimate-fee`, { feeToken: BNB_USDT.token, transaction: wire(payment) }));
  return fee.baseFee > fee.percentageFee ? fee.baseFee : fee.percentageFee;
}

/**
 * Hands the payment over. Sending the same one again is safe: its signature works only once.
 * "refused" means AnomaPay never took it. Anything else leaves that open, and only the chain can settle it.
 */
export async function send(payment: Parameters): Promise<string> {
  for (let tries = 0; ; tries += 1) {
    try {
      return z.object({ requestId: z.string() }).parse(await ask(`/transactions/${CHAIN}`, wire(payment))).requestId;
    } catch (error) {
      if (!(error instanceof PayError)) throw error;
      // An earlier try may have got through before its answer was lost, so this no may only mean "I have it already".
      if (error.reason === "refused") throw tries ? new PayError("busy", error.message) : error;
      if (tries > 1) throw error;
      await new Promise((next) => setTimeout(next, 2500 * (tries + 1)));
    }
  }
}

export const progress = async (id: string): Promise<Status> => Status.parse(await ask(`/transactions/${encodeURIComponent(id)}`));
