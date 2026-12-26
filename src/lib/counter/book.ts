import type { Hex } from "viem";
import { isDust, matchSale, settle, wordIn, type Outcome, type Payment, type Sale } from "./sale";

/**
 * What one counter remembers, in this phone's own storage.
 *
 * A payment is written down before it is spoken, in a single step that also checks it is new. So two feeds,
 * a reload or a look back can deliver the same coin any number of times and it still counts once.
 */
/**
 * Something that landed and that staff haven't cleared yet. It is saved with the payment, in the same step, so
 * a crash or a reload can't make it disappear before anybody has seen it.
 */
export type Notice = {
  tag: Hex; tx: Hex; outcome: Outcome;
  at: number; landed: number;
  /** False when it was old, or found by looking back. */
  live: boolean;
  byHand?: true;
  order: number;
};
export type Book = Awaited<ReturnType<typeof openBook>>;

export const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("the counter couldn't save"));
  });

const totalFor = (sale: Sale, payments: readonly Payment[]) =>
  payments.reduce((sum, p) => (p.saleId === sale.id ? sum + p.amount : sum), 0n);

export async function openBook(name: string, counterAddress: string) {
  const opening = indexedDB.open(name, 2);
  opening.onupgradeneeded = ({ oldVersion }) => {
    if (oldVersion < 1) {
      opening.result.createObjectStore("payments", { keyPath: "tag" });
      opening.result.createObjectStore("sales", { keyPath: "id" });
      opening.result.createObjectStore("marks");
    }
    opening.result.createObjectStore("notices", { keyPath: "tag" });
  };
  const db = await answer(opening);

  /** Runs `work` in one transaction. Nothing in it may wait for anything but the store itself. */
  async function change<T>(work: (payments: IDBObjectStore, sales: IDBObjectStore, notices: IDBObjectStore) => Promise<T>): Promise<T> {
    const tx = db.transaction(["payments", "sales", "notices"], "readwrite", { durability: "strict" });
    const saved = finished(tx);
    saved.catch(() => {});
    try {
      const result = await work(tx.objectStore("payments"), tx.objectStore("sales"), tx.objectStore("notices"));
      await saved;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* already over */ }
      throw error;
    }
  }

  const all = <T>(store: "payments" | "sales" | "notices") => answer<T[]>(db.transaction(store).objectStore(store).getAll());

  /** Puts something on staff's screen until they clear it. The newest goes on top. */
  async function tell(notice: Omit<Notice, "order">, notices: IDBObjectStore) {
    const others = (await answer(notices.getAll())) as Notice[];
    notices.put({ ...notice, order: others.reduce((most, n) => Math.max(most, n.order), 0) + 1 });
  }

  /** Works out what a payment means and saves it, the sale and the notice together. */
  async function enter(payment: Payment, now: number, live: boolean, [payments, sales, notices]: IDBObjectStore[]): Promise<Outcome> {
    const sale = payment.saleId === null ? null : ((await answer(sales.get(payment.saleId))) as Sale | undefined) ?? null;
    const earlier = (await answer(payments.getAll())) as Payment[];
    let outcome = settle(payment, sale, earlier);
    payments.put(payment);
    if (outcome.kind === "heard") {
      outcome = { ...outcome, sale: { ...outcome.sale, paidAt: now } };
      sales.put(outcome.sale);
    }
    const { tag, tx, landed, byHand } = payment;
    if (!isDust(outcome)) await tell({ tag, tx, outcome, at: now, landed, live, ...(byHand && { byHand }) }, notices);
    return outcome;
  }

  return {
    sales: () => all<Sale>("sales"),
    payments: () => all<Payment>("payments"),
    /** What staff haven't cleared yet, newest first. */
    notices: async () => (await all<Notice>("notices")).sort((a, b) => b.order - a.order),
    clear: (tag: Hex) => change(async (_payments, _sales, notices) => void notices.delete(tag)),

    startSale: (sale: Sale) => change(async (_payments, sales) => void sales.add(sale)),

    closeSale: (id: string) =>
      change(async (_payments, sales) => {
        const sale = (await answer(sales.get(id))) as Sale | undefined;
        if (sale) sales.put({ ...sale, closed: true });
      }),

    /** Staff take money that came after its sale ended. The sale opens again, and everything that landed for it counts. */
    acceptLate: (tag: Hex, now: number, expiresAt: number) =>
      change(async (payments, sales, notices): Promise<Outcome | null> => {
        const notice = (await answer(notices.get(tag))) as Notice | undefined;
        if (notice?.outcome.kind !== "late") return null;
        const { arrived } = notice.outcome;
        const sale = (await answer(sales.get(notice.outcome.sale.id))) as Sale | undefined;
        if (!sale) return null;
        let outcome: Outcome;
        if (sale.paidAt !== null) outcome = { kind: "again", sale, arrived };
        else {
          const all = (await answer(payments.getAll())) as Payment[];
          const total = totalFor(sale, all);
          const open = { ...sale, closed: false, expiresAt, paidAt: total >= sale.due ? now : null };
          sales.put(open);
          outcome = open.paidAt === null
            ? { kind: "short", sale: open, arrived, total, missing: open.due - total }
            : { kind: "heard", sale: open, arrived, total, extra: total - open.due, payments: all.filter((p) => p.saleId === open.id).length };
          // Other late money for this sale has just been counted too. Accepting it again would count it twice.
          for (const other of (await answer(notices.getAll())) as Notice[]) if (other.tag !== tag && other.outcome.kind === "late" && other.outcome.sale.id === sale.id) notices.delete(other.tag);
        }
        await tell({ ...notice, outcome, at: now }, notices);
        return outcome;
      }),

    /** Writes a payment down. Null means it was already there, so there is nothing to say. `age` is how long ago it became final. */
    async record(coin: { tag: Hex; tx: Hex; amount: bigint; seed: Uint8Array }, now: number, { live = true, age = 0 } = {}): Promise<Outcome | null> {
      // Hashing can't happen inside the transaction, so the sale is found first and read again inside it.
      const sale = await matchSale(coin.seed, await all<Sale>("sales"), counterAddress);
      const word = sale ? null : await wordIn(coin.seed);
      return change(async (...stores) => {
        if (await answer(stores[0].get(coin.tag))) return null;
        return enter({ tag: coin.tag, tx: coin.tx, amount: coin.amount, saleId: sale?.id ?? null, at: now, landed: now - age, ...(word && { word }) }, now, live, stores);
      });
    },

    /** Staff tie a loose payment to a sale. It works once for each payment, and never for one older than the sale or made for another. */
    matchByHand: (tag: Hex, saleId: string, now: number) =>
      change(async (...stores): Promise<Outcome | null> => {
        const payment = (await answer(stores[0].get(tag))) as Payment | undefined;
        const sale = (await answer(stores[1].get(saleId))) as Sale | undefined;
        if (!payment || payment.saleId !== null || payment.word || !sale || payment.landed < sale.openedAt) return null;
        return enter({ ...payment, saleId, byHand: true }, now, true, stores);
      }),

    /** Coins already written down, which must never be announced again. */
    known: () => answer(db.transaction("payments").objectStore("payments").getAllKeys()) as Promise<Hex[]>,

    /** The block up to which this counter has checked everything. */
    mark: () => answer<bigint | undefined>(db.transaction("marks").objectStore("marks").get("covered")),
    async setMark(block: bigint) {
      const tx = db.transaction("marks", "readwrite");
      const saved = finished(tx);
      tx.objectStore("marks").put(block, "covered");
      await saved;
    },

    close: () => db.close(),
  };
}
