import type { EncodedResource } from "@anomaorg/anoma-app-sdk";
import type { Hex } from "viem";
import { answer, finished } from "../counter/book";

/** One payment to the shop, as the owner's phone remembers it. */
export type Taking = {
  tag: Hex; tx: Hex; amount: bigint;
  /** Which counter took it. */
  counter: number;
  /** The sale's word, when the coin carries one. */
  word: string | null;
  at: number;
  /** The coin itself, needed to spend it. */
  encoded: EncodedResource;
  /** What the chain will show when it is spent. Nothing links it to the payment for anyone else. */
  mark: string;
  spent: boolean;
};

/** The owner's own records, in this phone's storage. Everything in it can be found again from the chain. */
export async function openLedger(name = "tinkerbird.owner") {
  const opening = indexedDB.open(name, 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore("takings", { keyPath: "tag" });
    opening.result.createObjectStore("marks");
  };
  const db = await answer(opening);

  return {
    takings: () => answer<Taking[]>(db.transaction("takings").objectStore("takings").getAll()),
    /** The last block that has been looked at. */
    covered: () => answer<bigint | undefined>(db.transaction("marks").objectStore("marks").get("covered")),

    /** Saves what one stretch of the chain held, together with how far it reaches, so neither can be saved alone. */
    async add(found: readonly Taking[], isSpent: (mark: string) => boolean, covered: bigint | null): Promise<void> {
      const tx = db.transaction(["takings", "marks"], "readwrite", { durability: "strict" });
      const saved = finished(tx), takings = tx.objectStore("takings");
      saved.catch(() => {});
      const known = new Map(((await answer(takings.getAll())) as Taking[]).map((one) => [one.tag, one]));
      for (const one of found) if (!known.has(one.tag)) known.set(one.tag, one);
      for (const one of known.values()) {
        const spent = one.spent || isSpent(one.mark);
        if (spent !== one.spent || found.includes(one)) takings.put({ ...one, spent });
      }
      if (covered !== null) tx.objectStore("marks").put(covered, "covered");
      await saved;
    },
    close: () => db.close(),
  };
}
export type Ledger = Awaited<ReturnType<typeof openLedger>>;
