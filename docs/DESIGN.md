# How THAW works

## The glacier

A glacier is a grid of ice blocks, up to 32 x 32. Each block is its own shared Sui object (`IceBlock`). The glacier object (`Glacier<T>`) stores the version, the pause switch, the rules and the list of block IDs. Play reads it and never writes it. `T` is the coin the glacier is played with.

| Object | Ownership | What it holds |
|---|---|---|
| `Glacier<T>` | shared | version, paused, width, height, strike fee, freeze and regrow times, a pending change, block IDs |
| `Registry` | shared | address to miner ID |
| `IceBlock<T>` | shared, one per tile | x, y, HP, its own pot, broken flag, when it broke |
| `Miner` | owned by the player | frozen-until time, strikes, breaks, jackpots, total won |
| `Charge` | owned by the player | the (x, y) of the fault line it came from |
| `Faucet` | shared | the tLOFI mint cap |

## A strike

`strike(glacier, block, miner, fee, random, clock)`

1. The fee must equal the glacier's strike fee. It goes into **that block's pot**.
2. The block loses 1 HP.
3. If the block reaches 0 HP, on-chain randomness picks what was inside:

| Roll (0-99) | Outcome | Effect |
|---|---|---|
| 0-54 | Jackpot | Block shatters. The striker takes the whole pot. |
| 55-74 | Refreeze | Block heals to full HP and keeps its pot. The striker is frozen for 20 s. |
| 75-99 | Fault line | Block shatters. The striker takes the pot and gets a `Charge`. |

You can see how much tLOFI is frozen in a block and how many HP it has left. You cannot see which outcome is inside: it does not exist until the block breaks.

## A blast

`blast2 / blast3 / blast4(glacier, charge, neighbours..., miner, random, clock)`

A charge deals 2 damage to each block next to the fault line (up, down, left, right). Every neighbour that breaks is resolved inside the same transaction, with its own roll. A neighbour that is also a fault line hands out another charge, so one blast can start the next.

## Regrowing a hole

`regrow(glacier, block, fee, clock)`

A broken block remembers when it broke. After 60 seconds anyone can pay the strike fee to pack the hole with snow: the block returns at full HP and the fee becomes its first pot. No `Miner` is needed, so a frozen player can do it while waiting.

## Miners and addresses

`join` gives an address one `Miner` and records it in the `Registry`; a second `join` aborts. A `Miner` has no `store` ability, so it cannot be traded or wrapped. `move_miner` moves it to an address that has none, and refuses while the miner is frozen. This stops one address from rotating miners to dodge a freeze. It does not stop a person from using a second address.

## Admin powers

| Action | When it takes effect |
|---|---|
| `set_paused` | At once. Stops strikes, blasts, regrowth, seeding, joining and moving |
| `propose_params`, then `apply_params` | After 24 public hours. Freeze is capped at 10 minutes, regrowth at 24 hours |
| `migrate` | After a package upgrade: older versions of the package stop working on this glacier |

No function lets the admin take coins out of a block. The admin also holds the upgrade right, which is not timelocked.

## Why it runs in parallel

- A strike writes one `IceBlock` and the player's own `Miner`. Two players striking different blocks share no object, so Sui runs their transactions side by side.
- Two players on the **same** block are ordered by consensus. The one whose strike lands first takes the block.
- A blast writes up to five blocks, so it is ordered against strikes on those blocks only.
- The `Glacier` object is only read during play, and shared objects that are only read do not order transactions against each other. The `Registry` is written when someone joins or moves a miner.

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
| 7 | `ERowOutOfOrder` | Rows are carved once each, top to bottom |
| 8 | `EBadSize` | Glacier size is 0 or over 32 |
| 9 | `ENotBroken` | Only a hole can be regrown |
| 10 | `ETooSoon` | The hole is less than 60 seconds old |
| 11 | `EWrongVersion` | This package version does not match the glacier |
| 12 | `EPaused` | Play is paused |
| 13 | `EAlreadyJoined` | That address already has a miner |
| 14 | `ENotJoined` | The sender has no miner in the registry |
| 15 | `EBadParams` | Parameters outside the allowed range |
| 16 | `ENoPendingChange` | Nothing was proposed |
| 17 | `ETimelocked` | The 24 hours are not over |
| 18 | `ESeedTooSmall` | A seed must be at least one strike fee |
