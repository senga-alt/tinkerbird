<img src="src/app/icon.svg" width="72" alt="">

# Tinkerbird

**A spare phone says when your USDT has really landed. It can't spend it, and the chain can't say whose it is.**

[Try it](https://tinkerbird.vercel.app): one tap plays a real payment again, then you can try to fool the counter. Or [run a practice sale](https://tinkerbird.vercel.app/try) on one phone. You don't need a wallet for either.

## The problem

A shop that takes USDT has to know when a customer has really paid. Staff can look at the customer's screen, which can be faked, or hold the owner's wallet, which can be emptied. An ordinary shop address also shows everyone who looks what the shop takes.

## What it does

1. The owner makes a shop on their own phone and gives a spare phone its own code.
2. Staff type a price. The spare phone shows a code and a word for that sale, such as "Ukulele".
3. The customer scans it and pays USDT on BNB Chain through AnomaPay.
4. The spare phone opens the payment, checks it, turns green and says "Five cents. Ukulele."
5. The owner sees every counter's takings on their own phone and cashes out to any wallet.

| Page | Who uses it |
|---|---|
| [`/`](https://tinkerbird.vercel.app) | Anyone: a real payment, three tricks, and who sees what |
| [`/owner`](https://tinkerbird.vercel.app/owner) | The owner. Holds the only key that can spend |
| [`/counter`](https://tinkerbird.vercel.app/counter) | The spare phone. Holds one key, which can only listen |
| [`/pay`](https://tinkerbird.vercel.app/pay) | The customer, by scanning the counter's code |
| [`/try`](https://tinkerbird.vercel.app/try) | Anyone, on one device. The counter's own screens and rules with a pretend payment, always labelled as practice |

## How AnomaPay makes it possible

AnomaPay keeps the key that opens a payment apart from the key that spends it. Each counter gets its own address and only its own listening key ([`src/lib/shop/keys.ts`](src/lib/shop/keys.ts)).

A real counter turns green only when all of these are true:

- **The payment is genuine.** Everything inside it is compared with what the chain committed to: contract, token, amount and address ([`coin.ts`](src/lib/counter/coin.ts)).
- **It belongs to this sale.** The sale's secret travels inside the locked payment, so an old one, or one for the same amount, doesn't match ([`sale.ts`](src/lib/counter/sale.ts)).
- **It is final.** Two node operators run by different organisations must report the same payment in a final block ([`confirm.ts`](src/lib/counter/confirm.ts)).

## Proof

Real USDT on BNB Chain, 25 December 2026. Both transactions were made in desktop Chrome with a scripted wallet, and one demo wallet played both the customer and the owner.

| What | Time | Transaction |
|---|---|---|
| 0.05 USDT paid to a new shop; the counter turned green | 20.0 s after Pay | [0x787b…76ff](https://bscscan.com/tx/0x787b0180e2feb394c173fbfc6ac4e3bbed76a86f1fff559becda9625c21b76ff) |
| The same money cashed out, less AnomaPay's fee of 0.01375 | 15.5 s after Cash out | [0x7cd4…69ab](https://bscscan.com/tx/0x7cd416a34fdaa7c31b0588610a79f748efb6ea1e2f972c508e145f01696069ab) |

In an earlier test on a computer, two counters heard 22 of 22 real payments with no false announcement. Half were heard within 19.8 seconds, 20 within 27.1, and the slowest took 37.4.

## What it doesn't hide, and what isn't proven

- Paying from an ordinary wallet shows who paid and how much. Only the shop is hidden.
- AnomaPay's server sees the payments it makes proofs for.
- Cashing out shows the wallet and the amount. Right after a sale, someone could connect the two.
- A voice can be faked by another phone. The counter's own screen decides.
- Someone who copies a counter's code can hear that counter's payments. The counter notices only when the copy opens a sale of its own.
- It hasn't been tested on a real phone, or with a wallet app a customer would use.
- Payments from AnomaPay's own app don't carry the sale's secret. Staff match those by hand, and they never turn the screen green.

The listening key in [`src/lib/demo/payment.ts`](src/lib/demo/payment.ts) is published on purpose, so your browser can open the payment on the home page. It can't spend, and that shop is empty.

## Run it

Node 26 and pnpm. It needs no keys and no settings.

```bash
pnpm install
pnpm dev                                  # http://localhost:3000
pnpm lint && pnpm typecheck && pnpm test
```

It talks to BNB Chain mainnet, because AnomaPay has no testnet. Paying spends real money.

## Credits

3D objects from [Poly Haven](https://polyhaven.com) (CC0), lit and rendered for this project. Voice made with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0). Type is Anek Latin (OFL). Payments by [AnomaPay](https://anoma.net).
