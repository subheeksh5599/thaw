# How THAW works

## The glacier

A glacier is a grid of ice blocks, up to 32 x 32. Each block is its own shared Sui object (`IceBlock`). The glacier object (`Glacier`) only stores the size, the strike fee and the list of block IDs. Nothing in play touches it.

| Object | Ownership | What it holds |
|---|---|---|
| `Glacier` | shared | width, height, strike fee, block IDs |
| `IceBlock` | shared, one per tile | x, y, HP, its own tLOFI pot, broken flag |
| `Miner` | owned by the player | frozen-until time, strikes, breaks, jackpots, total won |
| `Charge` | owned by the player | the (x, y) of the fault line it came from |
| `Faucet` | shared | the tLOFI mint cap |

## A strike

`strike(block, miner, fee, random, clock)`

1. The fee must equal the block's strike fee. It goes into **that block's pot**.
2. The block loses 1 HP.
3. If the block reaches 0 HP, on-chain randomness picks what was inside:

| Roll (0-99) | Outcome | Effect |
|---|---|---|
| 0-54 | Jackpot | Block shatters. The striker takes the whole pot. |
| 55-74 | Refreeze | Block heals to full HP and keeps its pot. The striker is frozen for 20 s. |
| 75-99 | Fault line | Block shatters. The striker takes the pot and gets a `Charge`. |

You can see how much tLOFI is frozen in a block and how many HP it has left. You cannot see which outcome is inside: it does not exist until the block breaks.

## A blast

`blast2 / blast3 / blast4(charge, neighbours..., miner, random, clock)`

A charge deals 2 damage to each block next to the fault line (up, down, left, right). Every neighbour that breaks is resolved inside the same transaction, with its own roll. A neighbour that is also a fault line hands out another charge, so one blast can start the next.

## Regrowing a hole

`regrow(block, fee, clock)`

A broken block remembers when it broke. After 60 seconds anyone can pay the strike fee to pack the hole with snow: the block returns at full HP and the fee becomes its first pot. No `Miner` is needed, so a frozen player can do it while waiting. Blocks broken before package version 2 carry no timestamp and can be regrown at once.

## Why it runs in parallel

- A strike writes one `IceBlock` and the player's own `Miner`. Two players striking different blocks share no object, so Sui runs their transactions side by side.
- Two players on the **same** block are ordered by consensus. The one whose strike lands first takes the block.
- A blast writes up to five blocks, so it is ordered against strikes on those blocks only.
- The `Glacier` object is read when a player joins and never written during play.

## Randomness and fairness

- `strike` and `blast*` are private `entry` functions. Sui does not let any later command in the transaction see their result, so a player cannot check the outcome and undo the transaction.
- Refreeze, the outcome a player would want to cancel, is the cheapest path. A player cannot set a gas budget that only aborts the bad outcome.
- The roll is drawn from Sui's on-chain randomness object (`0x8`) at the moment of the break.

## Money flow

THAW pays for itself. Every jackpot is made of fees other players paid into that block, plus whatever anyone seeded into it, plus the fee that regrew it. No tLOFI is created or destroyed by play: every fee ends up in a pot, and every pot ends up with a striker. The Move test `real_randomness_resolves_and_conserves_funds` checks this.

tLOFI is a testnet coin with no value. The shared faucet hands out 100,000 per claim.

## Error codes

| Code | Name | Meaning |
|---|---|---|
| 1 | `EWrongGlacier` | Block, miner or charge belong to different glaciers |
| 2 | `EAlreadyBroken` | Block is already broken |
| 3 | `EFrozen` | Miner is still frozen |
| 4 | `EWrongFee` | Fee is not exactly the strike fee |
| 5 | `ENotAdjacent` | Blast target is not next to the fault line |
| 6 | `ERowOutOfRange` | Row index past the glacier height |
| 7 | `ERowAlreadyCarved` | Row was already carved |
| 8 | `EBadSize` | Glacier size is 0 or over 32 |
| 9 | `ENotBroken` | Only a hole can be regrown |
| 10 | `ETooSoon` | The hole is less than 60 seconds old |
