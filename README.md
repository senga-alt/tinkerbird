<a href="https://tinkerbird.vercel.app"><img src=".github/counter.jpg" width="1000" alt="The same shop counter twice. Not yet: the phone shows 0.05 USDT and a code to scan, waiting for the USDT. Then the phone and the room turn green, and it says: Five cents. Ukulele. Paid and final."></a>

# Tinkerbird

**A spare phone says when your USDT has really landed. It can't spend it, and the chain can't say whose it is.**

[Try it](https://tinkerbird.vercel.app): one tap plays a real payment again, then you can try to fool the counter. Or [run a practice sale](https://tinkerbird.vercel.app/try) on one phone. You don't need a wallet for either.

[Watch the film](https://youtu.be/y_Hlk0n2C2k) (2:46): a real sale between two phones, from typing the price to hearing it land.

## The problem

Shops have handed over goods for fake USDT. In September 2026, [GNcrypto reported](https://www.gncrypto.news/news/counterfeit-usdt-tokens-defraud-venezuelan-merchants) that it was happening across Venezuela, because many tills and wallet apps show a balance "without checking the token's contract address". One merchant told them: "We thought we had been paid in dollars. By the time we realized something was wrong, the buyer had already left."

Staff can look at the customer's screen, which can be faked, or hold the owner's wallet, which can be emptied. An ordinary shop address also shows everyone who looks what the shop takes.

## What's different

Each counter hears only its own USDT, and the chain doesn't show which shop was paid. Neither half is new on its own. Sound boxes for public chains announce payments that anyone can add up. Shop apps for Monero keep payments private, but the one key they use sees everything the wallet receives.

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
| `/pay` | The customer, by scanning the counter's code. It has nothing to show without one |
| [`/try`](https://tinkerbird.vercel.app/try) | Anyone, on one device. The counter's own screens and rules with a pretend payment, always labelled as practice |

## How AnomaPay makes it possible

AnomaPay keeps the key that opens a payment apart from the key that spends it. Each counter gets its own address and only its own listening key ([`src/lib/shop/keys.ts`](src/lib/shop/keys.ts)).

A real counter turns green only when all of these are true:

- **The payment is genuine.** Everything inside it is compared with what the chain committed to: contract, token, amount and address ([`coin.ts`](src/lib/counter/coin.ts)).
- **It belongs to this sale.** The sale's secret travels inside the locked payment, so an old one, or one for the same amount, doesn't match ([`sale.ts`](src/lib/counter/sale.ts)).
- **It is final.** Two node operators run by different organisations must report the same payment in a final block ([`confirm.ts`](src/lib/counter/confirm.ts)).

## Proof

### Can the chain say whose shop was paid?

Every payment our test counters were ever sent is [in a list](public/payments.json): 26 payments, 0.42 USDT. `pnpm proof` reads everything BNB Chain shows about each one and looks for the shop. Then it does the same to the 26 latest ordinary USDT payments. On 26 December 2026 it found:

| What anybody can read | Ordinary USDT payments | Payments to our counters |
|---|---|---|
| Who was paid | 26 of 26 | **0 of 26** |
| Who paid | 26 of 26 | 4 of 26 |
| How much | 26 of 26 | 4 of 26 |

It looks for every part of the shop's own address, and for anything else that is in every payment to one shop and in no other. The 4 came from an ordinary wallet, which is how `/pay` works. The other 22 came from inside AnomaPay. With the counters' listening keys, all 26 open. The command takes about 15 seconds, needs no key of yours and sends nothing.

### Does it work with real money?

Yes, and between two real phones. On 26 December 2026 an iPhone with Binance Wallet paid for a croissant. The counter, an Android phone, turned green and said "Ten cents. Croissant." It was our own test, on the live site with real USDT, and both phones recorded their screens.

| What | Time | Transaction |
|---|---|---|
| **0.10 USDT paid from an iPhone to an Android counter** | Green 21.4 s after the customer signed | [0xdb3a…e5b2](https://bscscan.com/tx/0xdb3ab61b625c6faa46ce5eeda1364411ba56f3b0df587a1e0f1b8ea8c952e5b2) |
| That money cashed out from the owner's page on a computer, less AnomaPay's fee of 0.013628 | 16.8 s after Cash out | [0x0cd0…8b26](https://bscscan.com/tx/0x0cd07c8cf1c055e4022695df401c225522f70df040047f1cf4de6ac53c348b26) |
| 25 December, on a computer: 0.05 USDT paid to a new shop | Green 20.0 s after Pay | [0x787b…76ff](https://bscscan.com/tx/0x787b0180e2feb394c173fbfc6ac4e3bbed76a86f1fff559becda9625c21b76ff) |
| That money cashed out, less AnomaPay's fee of 0.01375 | 15.5 s after Cash out | [0x7cd4…69ab](https://bscscan.com/tx/0x7cd416a34fdaa7c31b0588610a79f748efb6ea1e2f972c508e145f01696069ab) |

The 25 December payment and its cash-out were made in desktop Chrome with a scripted wallet, and one demo wallet played both the customer and the owner. The croissant's counter is newer and its key isn't published, so it isn't in the list of 26.

In an earlier test on a computer, two counters heard 22 of 22 real payments with no false announcement. Half were heard within 19.8 seconds, 20 within 27.1, and the slowest took 37.4. An ordinary transfer is final in about 2 seconds, so hiding the shop costs time.

## What it doesn't hide, and what isn't proven

- Paying from an ordinary wallet shows who paid and how much. Only the shop is hidden.
- AnomaPay's server sees the payments it makes proofs for.
- AnomaPay is young on BNB Chain, so a payment has few others to hide among. Someone who knows the moment of a sale can probably pick it out. Every shop that joins makes that harder.
- Cashing out shows the wallet and the amount. Right after a sale, someone could connect the two.
- A voice can be faked by another phone. The counter's own screen decides.
- Someone who copies a counter's code can hear that counter's payments. The counter notices only when the copy opens a sale of its own.
- On real phones it has made one sale: Binance Wallet on an iPhone, paying an Android counter. Other wallet apps, an iPhone as the counter and a full day on a shop counter haven't been tried.
- Payments from AnomaPay's own app don't carry the sale's secret. Staff match those by hand, and they never turn the screen green.

The listening keys in [`src/lib/demo/payment.ts`](src/lib/demo/payment.ts) and [`public/payments.json`](public/payments.json) are published on purpose, so anyone can open those payments. They can't spend, and nobody uses those counters any more.

## Run it

Node 26 and pnpm. It needs no keys and no settings.

```bash
pnpm install
pnpm dev                                  # http://localhost:3000
pnpm lint && pnpm typecheck && pnpm test
pnpm proof                                # reads the 26 test payments, sends nothing
```

It talks to BNB Chain mainnet, because AnomaPay has no testnet. Paying spends real money.

## Licence and credits

The code is under the [MIT licence](LICENSE).

3D objects from [Poly Haven](https://polyhaven.com) (CC0), lit and rendered for this project. Voice made with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0). Type is Anek Latin (OFL). Payments by [AnomaPay](https://anoma.net).
