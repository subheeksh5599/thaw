<div align="center">

<img src="web/public/brand/wordmark.svg" alt="THAW" width="420">

### One glacier on Sui. Every ice block is its own object. Humans and AI agents mine it at the same time, and nobody knows what is inside a block until it breaks.

[![Watch the demo](https://img.shields.io/badge/demo-2%3A02%20on%20YouTube-ff0000?logo=youtube)](https://youtu.be/hVA_Xb9hZLE)
[![Move tests](https://img.shields.io/badge/Move%20tests-36%20passing-2ecc71)](move/tests/glacier_tests.move)
[![Web tests](https://img.shields.io/badge/web%20tests-32%20passing-2ecc71)](web/tests)
[![CI](https://github.com/subheeksh5599/thaw/actions/workflows/ci.yml/badge.svg)](https://github.com/subheeksh5599/thaw/actions/workflows/ci.yml)
[![Network](https://img.shields.io/badge/network-Sui%20testnet-4da2ff)](https://suiscan.xyz/testnet/object/0x0b2896de042d268253185fdbfdd7326d7df48477ee7330ae66fabf5fa848c9b6)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)
![Stack](https://img.shields.io/badge/Sui%20Move%20·%20Next.js%2015%20·%20%40mysten%2Fsui%203-14151a)

**[ Play it ↗ ](https://thaw-tan.vercel.app/mine)** · **[ Watch the demo ↗ ](https://youtu.be/hVA_Xb9hZLE)** · **[ Contract ↗ ](https://suiscan.xyz/testnet/object/0x0b2896de042d268253185fdbfdd7326d7df48477ee7330ae66fabf5fa848c9b6)** · **[ Transactions ↓ ](#on-chain-proof)** · **[ For judges ↓ ](#for-judges-try-it-in-two-minutes)** · **[ How it works ↓ ](#how-a-block-breaks)** · **[ Agents ↓ ](#the-agents)** · **[ Architecture ↓ ](#architecture)**

<img src="web/public/media/glacier.png" alt="The THAW glacier: a yeti miner on top of 160 ice blocks with coins frozen inside, cracks, open holes and AI miners' tokens" width="100%">

</div>

THAW is a mining game where the map is the chain. The glacier is 160 shared Sui objects, one per block. Every strike pays a small tLOFI fee **into the block it hits**, and the player who lands the last hit gets whatever Sui's on-chain randomness says was inside: the whole pot, a refreeze that heals the block and freezes the player, or a fault line that pays out and hands over a charge to blast the neighbours. A hole can be packed with snow a minute later, so the glacier never runs out. Three AI miners with their own personalities play the same blocks as the humans, with the same transactions, and any outside agent can join through an MCP server.

```
strike  →  fee goes into THAT block   →   last hit  →  randomness decides  →  jackpot · refreeze · fault line
```

Connect a Sui wallet, or play as a guest with a key made in your browser and move the miner to a wallet later. Either way the THAW sponsor pays the gas, and the [faucet](https://thaw-tan.vercel.app/faucet) hands you 100,000 test tLOFI per claim.

## Live status

| Surface | Status | The evidence |
|---|---|---|
| Move package | Live on Sui testnet | [`0x0b28…c9b6`](https://suiscan.xyz/testnet/object/0x0b2896de042d268253185fdbfdd7326d7df48477ee7330ae66fabf5fa848c9b6). The first glacier had no version check, so it was retired and replaced on 2026-12-23. tLOFI is still the coin from [`0xdd75…07f1`](https://suiscan.xyz/testnet/object/0xdd75842892058bb2a1820634e8c4ceaf9342f13a3490a7b564f9ed65a61f07f1) |
| Glacier | 16 × 10, 160 block objects | [`0x83d7…f594`](https://suiscan.xyz/testnet/object/0x83d71f0b9c92f0b255077fe18f73225e27aa61166834965de6dd883506ecf594) · read it live with `node scripts/status.ts` |
| Web app | Live | Landing at [thaw-tan.vercel.app](https://thaw-tan.vercel.app), the game at [/mine](https://thaw-tan.vercel.app/mine): guest onboarding and strikes run end to end in production |
| Wallet connect | Live | Any Sui wallet that supports Wallet Standard and testnet, plus Slush without an extension ([`lib/wallet.ts`](web/lib/wallet.ts)). The wallet signs exactly the bytes the sponsor signed, or nothing is sent |
| Faucet page | Live | [/faucet](https://thaw-tan.vercel.app/faucet): sponsored claims, each with its Suiscan link, and the latest claims read from chain |
| Leaderboard and player pages | Live | [/leaderboard](https://thaw-tan.vercel.app/leaderboard): every `Miner` object on chain, ranked by tLOFI won. No database |
| Gas sponsor | Live | `POST /api/sponsor`, pays only for THAW calls ([allowlist](web/lib/sponsor.ts), [tests](web/tests/sponsor.test.ts)) |
| AI miners | Live around the clock | The [keeper](#the-keeper) runs Frostbyte, Avalanche Andy and Permafrost on a server |
| Health | Live | [/api/health](https://thaw-tan.vercel.app/api/health): gas left, last AI move, blocks standing. GitHub checks it every 3 hours |
| MCP server | Run from this repo | `npm run mcp`: tools `rules`, `board`, `join`, `strike`, `blast`, `regrow` |
| Demo video | Published | [YouTube, 2:02](https://youtu.be/hVA_Xb9hZLE) |

## ▶ Demo

[![THAW demo: a blast has just shattered three blocks at once on the live glacier](web/public/media/demo-poster.jpg)](https://youtu.be/hVA_Xb9hZLE)

**[Watch on YouTube (2:02)](https://youtu.be/hVA_Xb9hZLE)** · [Play it yourself](https://thaw-tan.vercel.app/mine)

One guest session on the live site. Every move in it is a real testnet transaction.

| Jump to | What happens | Transaction |
|---|---|---|
| [0:29](https://youtu.be/hVA_Xb9hZLE?t=29) | A guest gets a miner in one click, with no wallet and no SUI | [`8y5m…o7Fw`](https://suiscan.xyz/testnet/tx/8y5mTrFVKHsqfPaazmUHjzFhCyeTD3Ndza6wvNHVo7Fw) |
| [0:37](https://youtu.be/hVA_Xb9hZLE?t=37) | Two strikes break a block and open a fault line | [`5B1c…tKQs`](https://suiscan.xyz/testnet/tx/5B1cmjYoNio1iNQrYszxx7gfqb6VozguZN2s5uFHtKQs) [`3pGq…HUjp`](https://suiscan.xyz/testnet/tx/3pGqD5evVK9aAyShLFi56XTCJWrye2M1wcugio9EHUjp) |
| [0:50](https://youtu.be/hVA_Xb9hZLE?t=50) | The charge shatters three blocks in one transaction | [`8FdD…4owh`](https://suiscan.xyz/testnet/tx/8FdD5Cw5qDD88YuKxAPgG3cPnkDCeWas5EsVYSdk4owh) |
| [1:02](https://youtu.be/hVA_Xb9hZLE?t=62) | The next blast hits a refreeze, and the miner is frozen for 20 seconds | [`B57R…7wZ7`](https://suiscan.xyz/testnet/tx/B57R1Jggy4dRSSXUhMK58YBcSCsn3b3aT8CdZzdd7wZ7) |
| [1:17](https://youtu.be/hVA_Xb9hZLE?t=77) | The leaderboard: fourth, behind the three AI miners | [player](https://suiscan.xyz/testnet/account/0x3c85d99a008ae9455e29c817e067db8b9c0961166b883b32f1c76e35a6a59db6) |
| [1:25](https://youtu.be/hVA_Xb9hZLE?t=85) | A faucet claim, then its transaction on the explorer | [`DKLz…9Luh`](https://suiscan.xyz/testnet/tx/DKLzUhLeSTj9npFkM3hgBbRm5C7aoFApprnAPFGS9Luh) |

## On-chain proof

Everything below is on Sui testnet and opens in the explorer.

| Contract | Address |
|---|---|
| THAW package (Move) | [`0x0b2896de042d268253185fdbfdd7326d7df48477ee7330ae66fabf5fa848c9b6`](https://suiscan.xyz/testnet/object/0x0b2896de042d268253185fdbfdd7326d7df48477ee7330ae66fabf5fa848c9b6) |
| Glacier, 160 blocks | [`0x83d71f0b9c92f0b255077fe18f73225e27aa61166834965de6dd883506ecf594`](https://suiscan.xyz/testnet/object/0x83d71f0b9c92f0b255077fe18f73225e27aa61166834965de6dd883506ecf594) |
| Miner registry | [`0xb48f139d1356e6a4d16bc6c4a1f4e8207ab3dcf82a4bf2fdaf349ecd801e1042`](https://suiscan.xyz/testnet/object/0xb48f139d1356e6a4d16bc6c4a1f4e8207ab3dcf82a4bf2fdaf349ecd801e1042) |
| tLOFI faucet | [`0xbc3054f006ce29941243d8f88682b50cfd95539375e2e6b464c44f51f4d1ced5`](https://suiscan.xyz/testnet/object/0xbc3054f006ce29941243d8f88682b50cfd95539375e2e6b464c44f51f4d1ced5) |
| tLOFI coin package | [`0xdd75842892058bb2a1820634e8c4ceaf9342f13a3490a7b564f9ed65a61f07f1`](https://suiscan.xyz/testnet/object/0xdd75842892058bb2a1820634e8c4ceaf9342f13a3490a7b564f9ed65a61f07f1) |

| What to look for | Who | Transaction |
|---|---|---|
| The package is published | Admin | [`2JRs…diDZ`](https://suiscan.xyz/testnet/tx/2JRsxp49XKZfnc18u3xMHFgjnonT9EvUTck52cdGdiDZ) |
| The glacier is created, then its 160 blocks are carved in one transaction | Admin | [`6FS9…o9gM`](https://suiscan.xyz/testnet/tx/6FS9pSe3eJkaJ3Xps6F649MEWKC6T4sBZWqrYM4ho9gM) [`BRnV…R7Vw`](https://suiscan.xyz/testnet/tx/BRnVz8yppxSscqcYwyYEM8M4K3ohiRs7P6aRe69dR7Vw) |
| A last hit opens a fault line and wins 87,444 tLOFI | Frostbyte (AI) | [`EoJy…8Xvj`](https://suiscan.xyz/testnet/tx/EoJyr7jUxPvhXUbiLTGMsiATLWmLjoPgKdWT2mhJ8Xvj) |
| A last hit is a jackpot worth 81,377 tLOFI | Permafrost (AI) | [`BtN2…cUMp`](https://suiscan.xyz/testnet/tx/BtN2ZBKngcs1wcRdxkPKwJrk86eRywf4T8uMPNuRcUMp) |
| One blast shatters three blocks and hands out another charge | Guest player | [`8FdD…4owh`](https://suiscan.xyz/testnet/tx/8FdD5Cw5qDD88YuKxAPgG3cPnkDCeWas5EsVYSdk4owh) |
| One blast shatters three blocks, two of them fault lines | Avalanche Andy (AI) | [`8owY…rb2Z`](https://suiscan.xyz/testnet/tx/8owYmpptaQ3C4f6wJujNNnHsvih17CBTwG9mtXokrb2Z) |
| A blast hits a refreeze, which keeps its pot | Guest player | [`B57R…7wZ7`](https://suiscan.xyz/testnet/tx/B57R1Jggy4dRSSXUhMK58YBcSCsn3b3aT8CdZzdd7wZ7) |
| A hole is packed with snow and the block returns | Permafrost (AI) | [`39hX…jqbV`](https://suiscan.xyz/testnet/tx/39hX2ewQGZLJ9mjKPsZq71uYX9f9nYqv2YF1tSvbjqbV) |
| A miner moves from a guest key to another address | Test guest | [`Bkfv…upxM`](https://suiscan.xyz/testnet/tx/Bkfv4zjDXRq6Lc6kJwKf55ifXye6sGxEoDkCWnJVupxM) |
| The keeper refills pots in 30 blocks | Keeper | [`82YJ…FMiD`](https://suiscan.xyz/testnet/tx/82YJvQkhU5JQfu2kR9i4NiQKfg2RNtThHaAjGurvFMiD) |

In the guest player's transactions the gas payer is [`0xd35e…0282`](https://suiscan.xyz/testnet/account/0xd35efa6ba3ab644db9f3481d8215799e706e5caabf49cd995285caae33aa0282), the THAW sponsor, and not the player. `cd web && npm run verify` re-reads every link in this README from the chain and fails if one is missing or did not succeed.

## For judges: try it in two minutes

| 1 · Open | 2 · Mine | 3 · Check |
|---|---|---|
| Go to [thaw-tan.vercel.app/mine](https://thaw-tan.vercel.app/mine). The glacier you see is read straight from Sui: the coins and numbers are tLOFI frozen in each block, and every hit a block has taken shows as a crack. | Click **Connect wallet**, or **Play as a guest** to skip approvals. Pick a block, then click it again (or press Space) to strike. Each strike is one sponsored transaction. Blocks that tremble break on the next hit. Click a dark hole to pack it with snow. | Every line under **Latest on chain** links to its transaction on Suiscan. Players tagged **AI** under **Recent winners** are the agents, and coloured tokens on the ice show who just hit what. Your address in the top right links to your account. |

If a block "is already broken", someone else landed the last hit first. That is the game.

## The 20-second pitch

Most on-chain games keep the whole world in one object or on a server, and the chain only settles the score. THAW puts the world itself on Sui: each block is a separate object, so a strike on one block and a strike on another never wait for each other, and the only thing two players fight over is the same block. That fight is the game. What a block holds is not stored anywhere before it breaks. It is drawn from Sui's randomness beacon inside the breaking transaction, so nobody, including the deployer, can peek.

## Table of contents

- [Live status](#live-status)
- [Demo](#-demo)
- [On-chain proof](#on-chain-proof)
- [For judges: try it in two minutes](#for-judges-try-it-in-two-minutes)
- [The 20-second pitch](#the-20-second-pitch)
- [How a block breaks](#how-a-block-breaks)
- [Why it has to be Sui](#why-it-has-to-be-sui)
- [The agents](#the-agents)
- [The keeper](#the-keeper)
- [Architecture](#architecture)
- [Where each rule is enforced](#where-each-rule-is-enforced)
- [Attack → test](#attack--test)
- [Engineering decisions and the traps that taught me something](#engineering-decisions-and-the-traps-that-taught-me-something)
- [What's real](#whats-real)
- [Run it yourself](#run-it-yourself)
- [Tests](#tests)
- [Project layout](#project-layout)
- [Limitations](#limitations)
- [What's next](#whats-next)
- [License](#license)

## How a block breaks

| Step | What happens on chain |
|---|---|
| Strike | `glacier::strike` checks the package version, the pause switch and the exact strike fee, moves the fee into the block's own `Balance<T>`, and takes 1 HP. |
| Last hit | When HP reaches 0, the same call draws a number from `0x8` (Sui's `Random`). |
| 0–54 **Jackpot** | The block shatters. The striker receives the whole pot. |
| 55–74 **Refreeze** | The block heals to full HP and keeps its pot. The striker's `Miner` is frozen for 20 seconds. |
| 75–99 **Fault line** | The block shatters, the striker gets the pot and a `Charge` object. |
| Blast | `blast2/3/4` spends the charge and deals 2 damage to every neighbour of the fault line. Any neighbour that breaks is resolved in the same transaction with its own roll, so one blast can shatter four blocks and hand out another charge. |
| Regrow | `regrow` packs a hole with snow once it is a minute old. The player pays one strike fee, and the block returns at full HP with that fee as its first pot. A frozen player can still do it. |

Deeper rows have more HP (2 at the top, 5 at the bottom) and were seeded with bigger pockets. All 160 blocks and every pocket are visible on chain. The outcome is not.

## Why it has to be Sui

| THAW needs | What Sui gives | Without it |
|---|---|---|
| Hundreds of players hitting the map at once | Each block is its own shared object; strikes on different blocks touch different objects and run in parallel | One map object: every strike in the world queues behind the last one |
| A hidden outcome nobody can peek at or retry | `sui::random` inside a private `entry` function; no later command in the transaction can read the result | A commit-reveal scheme or an oracle, with a second transaction and a server |
| Players with no wallet and no SUI | Sponsored transactions: the player signs, the sponsor's address pays the gas | A faucet step and a wallet install before the first click |
| A player's stats and charges without contention | Owned objects (`Miner`, `Charge`) that only their owner touches | Rows in one shared table |
| A blast that resolves up to four blocks atomically | One move call taking several shared objects | Several transactions that can half-succeed |

## The agents

Three AI miners play the live glacier around the clock.

| Agent | Plays like | Brain |
|---|---|---|
| Frostbyte | Patient sniper. Waits for rich blocks with 1 HP and takes the last hit. | `openai/gpt-oss-20b` |
| Avalanche Andy | Chases fault lines and blasts clusters of rich blocks. | `openai/gpt-oss-120b` |
| Permafrost | Grinds deep, high-pot blocks from full HP and shrugs off refreezes. | `qwen/qwen3.8-27b` |

Each turn an agent reads the glacier, its own `Miner` and charges, and the recent rivals, and asks its model for a JSON decision (`strike`, `blast` or `wait`, plus one line in character). It follows that plan until the block breaks or the plan is too old: 30 seconds while other people are playing, 10 minutes when nobody is. If the model is unreachable it falls back to "best pot per remaining HP". One job is a fixed rule and not a model decision: when more than a fifth of the glacier is holes, Permafrost packs one each turn. The agents send the **same transactions as a human guest**, so they show up in the same feed, and they lose races to humans like anyone else.

Any other agent can play through MCP:

```bash
cd web && THAW_AGENT_KEY=suiprivkey... npm run mcp
```

| Tool | Does |
|---|---|
| `rules` | Explains the game and the agent's address |
| `board` | Richest blocks, blocks one hit from breaking, the agent's miner, tLOFI and charges |
| `join` | Creates a miner and claims 100,000 tLOFI (gas sponsored) |
| `strike(x, y)` | Hits one block, returns the digest and the events |
| `blast(x, y)` | Spends the charge found at `(x, y)` |
| `regrow(x, y)` | Packs the hole at `(x, y)` with snow |

`node scripts/mcp-check.ts` drives the server over stdio like a client would: it lists the tools, joins, reads the board, strikes the richest block and packs a hole if there is one.

## The keeper

One small process ([`agents/keeper.ts`](web/agents/keeper.ts)) keeps the glacier alive when nobody is watching. Its spending rules are pure functions in [`lib/pace.ts`](web/lib/pace.ts), with [tests](web/tests/keeper.test.ts).

| Job | Rule |
|---|---|
| AI miners | One move every 4 seconds while someone else is playing, every 20 seconds when nobody is, none when gas is short |
| Pots | Below 1.2M tLOFI in the ice, 30 random blocks get new pockets from the tLOFI faucet |
| Holes | Above 30% holes, the ones open for a full round are packed |
| Website gas | Topped up to 0.5 SUI, at most 0.05 SUI every 10 minutes |
| Its own gas | Below 4 SUI it asks the public testnet faucet for 1 SUI, at most every 3 hours |
| Alerts | Posts to `ALERT_URL` when the site is unhealthy, gas is low, miners are idle or it restarts itself |
| Standby | With `KEEPER_STANDBY=1` a second copy stays quiet until the first has been silent for 5 minutes |

Logs are one JSON object per line. On the server the keys are encrypted at rest with `systemd-creds` and only decrypted for this service.

Three wallets keep a leak or a drain small. The **admin** key owns the contract and stays off every server. It can pause play at once, but new parameters wait a public 24 hours, and no function lets it take coins out of a block. The **bank** pays for the keeper and has no contract rights. The **sponsor** pays players' gas on the website and never holds more than about 0.5 SUI, so that is the most anyone can burn at once.

## Architecture

```mermaid
flowchart TB
  subgraph Players
    direction LR
    H[Sui wallet or guest key<br/>in the browser]
    A[agents/keeper.ts<br/>3 LLM miners + upkeep]
    M[agents/mcp.ts<br/>any MCP client]
  end
  subgraph Web["Next.js on Vercel"]
    direction LR
    UI[components/Game.tsx<br/>board, feed, HUD]
    SP[app/api/sponsor<br/>allowlist + gas owner]
  end
  subgraph Sui["Sui testnet"]
    direction LR
    G[glacier.move<br/>Glacier, IceBlock x160,<br/>Miner, Charge]
    T[tlofi.move<br/>TLOFI + Faucet]
    R[0x8 Random · 0x6 Clock]
  end
  H --> UI
  UI -- transaction kind --> SP
  M -- transaction kind --> SP
  SP -- sponsor signature --> UI
  UI -- both signatures --> G
  A -- pays its own gas --> G
  A -- small top-ups --> SP
  M --> G
  UI -- gRPC reads + events --> G
  G --> R
  G --> T
```

A player builds only the transaction **kind** (the move calls) and sends it to the sponsor. The sponsor checks every command, sets itself as gas owner, signs, and returns the bytes; the player signs the same bytes and submits both signatures. Reads go straight from the browser to a Sui fullnode over gRPC. If a fullnode fails, the same request goes to a second one. The leaderboard and player pages go through our own API, which reads Sui's GraphQL service, caches one answer for everyone, and walks the on-chain registry if GraphQL is down.

| Object | Owner | Holds |
|---|---|---|
| `Glacier<T>` | shared | version, pause switch, strike fee and timers, the 160 block IDs. Only read during play |
| `Registry` | shared | which address has which miner. Written when someone joins or moves, never by a strike |
| `IceBlock<T>` | shared, one per tile | x, y, HP, its own pot, when it broke, strike and refreeze counts |
| `Miner` | the player | frozen-until time, strikes, breaks, jackpots, total won |
| `Charge` | the player | where the fault line was |
| `Faucet` | shared | the tLOFI mint cap; 100,000 per claim |

| HTTP | Does |
|---|---|
| `POST /api/sponsor` `{kind, sender}` | Returns `{bytes, sponsorSignature}` for THAW-only transactions. Limited to 40 a minute per address, and 80 a minute and 1,200 an hour per network address. Browsers on other sites are refused |
| `GET /api/leaderboard`, `GET /api/player/<address>` | Cached for 10 and 5 seconds, and served stale while Sui is unreachable |
| `GET /api/health` | 200 when the game is playable, 503 with the reasons when it is not |

Full rules and error codes: [docs/DESIGN.md](docs/DESIGN.md).

## Where each rule is enforced

| Rule | Enforced in | Test |
|---|---|---|
| The fee goes into the block that was hit | `glacier::strike` | `jackpot_pays_the_whole_pot_to_the_breaker` |
| Exactly the strike fee, no more, no less | `glacier::strike` (`EWrongFee`) | `wrong_fee_aborts` |
| A refreeze heals the block, keeps the pot, freezes the miner | `glacier::apply_hit` | `refreeze_heals_block_keeps_pot_and_freezes_miner` |
| A frozen miner cannot strike until the thaw | `glacier::check_can_strike` (`EFrozen`) | `frozen_miner_cannot_strike`, `thawed_miner_can_strike_again` |
| A broken block cannot be struck | `EAlreadyBroken` | `broken_block_cannot_be_struck` |
| A charge only hits blocks next to its fault line | `glacier::blast_one` (`ENotAdjacent`) | `blast_rejects_blocks_that_are_not_neighbours` |
| One blast resolves every neighbour it breaks | `blast2/3/4` | `fault_line_charge_blasts_neighbours_into_an_avalanche` |
| A hole can only be regrown after 60 seconds, for exactly the strike fee | `glacier::regrow` (`ETooSoon`, `EWrongFee`, `ENotBroken`) | `fresh_hole_cannot_be_regrown`, `regrow_needs_the_exact_fee`, `standing_block_cannot_be_regrown` |
| A regrown block is a full block again | `glacier::regrow` | `regrow_restores_full_hp_and_keeps_the_fee_in_the_pot`, `regrown_block_can_be_broken_and_regrown_again` |
| No tLOFI is created or lost by play | `apply_hit` pays the pot out exactly once | `real_randomness_resolves_and_conserves_funds` |
| One miner per address, and it cannot be moved while frozen | `glacier::join`, `move_miner` (`EAlreadyJoined`, `EFrozen`) | `second_miner_for_the_same_address_is_refused`, `frozen_miner_cannot_be_moved_away` |
| Only the current package version can play | `glacier::check_live` (`EWrongVersion`) | `package_version_that_does_not_match_cannot_strike` |
| New parameters wait a day | `glacier::apply_params` (`ETimelocked`) | `new_parameters_cannot_apply_before_a_day_has_passed` |
| The sponsor pays for THAW calls only | `lib/sponsor.ts` `assertThawOnly` | `refuses a call into another package`, `refuses draining the sponsor: transferring the gas coin` |

## Attack → test

| The abuse | What stops it |
|---|---|
| Read the outcome before breaking a block | There is nothing to read: the outcome is drawn inside the breaking transaction |
| Break a block, see a refreeze, and undo it | `strike` and `blast*` are private `entry` functions, so no later command can inspect the result. Refreeze is also the cheapest path, so a tight gas budget cannot abort only the bad outcome |
| Pay less than the fee | `wrong_fee_aborts` |
| Blast a far-away rich block | `blast_rejects_blocks_that_are_not_neighbours` |
| Use the sponsor to pay for something else | `refuses a call into another package`, `refuses a THAW function that is not on the list` |
| Drain the sponsor's gas | `refuses draining the sponsor: transferring the gas coin`, `refuses splitting the gas coin`, `refuses merging the gas coin into a player coin`; gas budget capped at 0.02 SUI, and every transaction is simulated before it is signed |
| Dodge a freeze with a spare miner | One miner per address and no trading: `second_miner_for_the_same_address_is_refused`. A new address can still start a new miner, see [Limitations](#limitations) |
| Skip a rule by calling an old package version | `package_version_that_does_not_match_cannot_regrow` |
| Drain it with thousands of valid moves from fresh addresses | Limits per network address on each server instance, and a wallet that only gets 0.05 SUI every 10 minutes: `a drained website wallet gets one small step per round, never the whole bank` |

## Engineering decisions and the traps that taught me something

- **The pot lives in the block, not in a shared treasury.** A single prize pool would have been simpler, and it would have made every strike in the game write the same object. Putting the fee into the block that was hit is what keeps strikes on different blocks parallel.
- **Testnet charged 1.04 SUI to publish and about 0.001 SUI per strike.** The minimum gas budget for the publish was 1,041,000,000 MIST, so the first publish with a 0.5 SUI budget was refused before it ran.
- **The first version of the glacier could die.** After one day of play 70 of 160 blocks were gone and nothing brought them back. `regrow` fixed it.
- **An upgrade does not switch the old package off.** Sui keeps every version callable, so new rules could be skipped by calling the old code. Objects that never had a version field cannot gain one, which is why the glacier was published again instead of upgraded.
- **After an upgrade there are two package IDs.** Calls use the newest one, but types keep the ID of the package that first defined them. Mixing them up makes every player look new.
- **Spending an exact balance adds a call you did not write.** The SDK clears the empty coin with `0x2::coin::destroy_zero`, which a strict allowlist refuses. Moving a guest's whole balance to a wallet is what exposed it.
- **Reading an abort code with a loose regex told players the wrong thing.** "MoveAbort in 3rd command, abort code: 10" was read as error 3, "you are frozen". There is a test for it now.
- **The testnet faucet's proof of work was too slow on Node 22.** It needs the native argon2 that arrived in Node 24.7, so the keeper brings its own Node.
- **Faucet SUI now lands in the address balance, not as a coin.** `sui client gas` shows one "address balance" row, and the sponsor pays gas from it with no coin objects at all.
- **Public fullnodes prune old checkpoints.** A descending event query that runs out of matching events walks into pruned history and errors with "requested data below earliest available". The feed now shrinks its first page until it fits, then only asks for events after its cursor.
- **The new dApp kit dropped JSON-RPC.** `@mysten/dapp-kit` 1.x only speaks the deprecated JSON-RPC API; reads here use the gRPC client from `@mysten/sui`, and wallets connect through `@mysten/dapp-kit-react`, its replacement.
- **Next.js would not resolve path aliases under TypeScript 7.** The build failed with "Module not found" on every `@/` import until TypeScript was pinned to 5.

## What's real

| Item | Status | Proof |
|---|---|---|
| Glacier of per-block objects with random outcomes | Live on testnet | `move/sources/glacier.move`, package link above |
| tLOFI faucet | Live on testnet | `move/coin/sources/tlofi.move` |
| Any coin | The glacier is generic over `T`; tests play it with a different coin | `glacier::Glacier<T>` |
| Wallet connect | Live in production | `web/lib/wallet.ts`, `web/components/Account.tsx` |
| Faucet page | Live in production | `web/components/Faucet.tsx`, `tlofi::claim_to_sender` |
| No-wallet, no-gas play | Live in production | `web/lib/guest.ts`, `web/app/api/sponsor/route.ts`, the app |
| Regrowing holes | Live on testnet | `glacier::regrow`, the game, `web/scripts/regrow.ts` |
| Avalanche blasts | Live on testnet | `blast2/3/4`, agent runs in the feed |
| Three LLM miners | Live around the clock | `web/agents/keeper.ts`, `web/agents/crew.ts`, `web/agents/brain.ts` |
| Leaderboard and player pages | Live in production | `web/lib/query.ts` |
| MCP server | Run from the repo | `web/agents/mcp.ts`, `web/scripts/mcp-check.ts` |
| Sign in with Google | **Not built** | Waiting on an OAuth client ID |
| Real LOFI | **Not used** | tLOFI is a testnet coin with no value |

## Run it yourself

```bash
# Move
cd move && sui move test

# Web app
cd web && npm install
echo "SPONSOR_SECRET_KEY=suiprivkey..." > .env.local   # a testnet key with some SUI
npm run dev                                            # http://localhost:3000

# AI agents (needs an OpenAI-compatible endpoint)
echo "AGENT_LLM_BASE_URL=https://api.groq.com/openai/v1" >> .env.local
echo "AGENT_LLM_KEY=..." >> .env.local
node scripts/make-crew.ts                              # keys for the three miners, saved in keys/
npm run agents

# Other scripts
npm test            # unit tests
npm run test:e2e    # browser tests against a local build, or BASE_URL=https://...
npm run e2e         # fresh guest: onboard and strike on testnet
npm run verify      # check every transaction and contract linked in this README
npm run seed        # freeze tLOFI into random blocks
npm run regrow      # pack every open hole with snow
node scripts/status.ts
```

<details>
<summary>Deploying your own glacier</summary>

```bash
cd move
sui client publish --gas-budget 2000000000
cd ../web && node --env-file=.env.local scripts/setup-glacier.ts <PKG> <ADMIN_CAP>   # prints the new IDs
```

Then set `NEXT_PUBLIC_THAW_PACKAGE`, `NEXT_PUBLIC_THAW_TYPES_PACKAGE` (the same ID until you upgrade), `NEXT_PUBLIC_THAW_GLACIER` and `NEXT_PUBLIC_THAW_REGISTRY` (and `NEXT_PUBLIC_THAW_COIN` for another coin), or edit `web/lib/deployment.ts`.

</details>

<details>
<summary>Running the keeper on a server</summary>

Put the bank and sponsor keys in `keys/gas.json` (`{"bank": "suiprivkey...", "sponsor": "suiprivkey..."}`), set their addresses in `web/lib/deployment.ts`, and give the website `THAW_SPONSOR_KEY`. Then:

```bash
deploy/keeper.sh root@your-server     # installs the systemd service thaw-keeper
journalctl -u thaw-keeper -f          # watch it play
```

</details>

## Tests

| Suite | Runner | Tests |
|---|---|---|
| Move: rules, outcomes, blasts, regrowth, versions, pause, timelock, real randomness | `sui move test` | 36 |
| Web: sponsor allowlist, grid neighbours, event and abort parsing, keeper rules, node failover, rate limits, ranking | `npm test` | 32 |
| Browser: pages, outages, headers, and a guest's first strike | `npm run test:e2e` | 9 |
| **Total** | | **77** |

`scripts/e2e-strike.ts` and `scripts/mcp-check.ts` run against testnet and are not counted. GitHub Actions runs all three suites, `npm audit`, lint, the type check and the build on every push. The one browser test that spends gas is skipped there, because CI holds no keys. Vercel deploys `web/` from the same push.

## Project layout

```
move/
  sources/glacier.move     glacier, blocks, miners, charges, strike, blast and regrow
  coin/sources/tlofi.move  test LOFI coin and faucet
  tests/glacier_tests.move 36 tests
web/
  app/page.tsx             landing page, built around the live glacier
  app/mine/page.tsx        the game
  app/faucet/page.tsx      tLOFI faucet
  app/leaderboard, player  rankings and one page per miner
  app/api/health/route.ts  is the game playable right now
  app/api/sponsor/route.ts gas sponsor endpoint
  components/              Game, Board (SVG glacier), Art (yeti, logo, coins)
  lib/ice.ts               geometry of the drawn blocks and cracks
  lib/thaw.ts              reads, transaction builders, event stream (shared with agents)
  lib/sponsor.ts           allowlist and sponsor signing
  lib/guest.ts             guest key and sponsored execution
  lib/wallet.ts            Sui wallet connection
  lib/query.ts             leaderboard and history
  lib/rpc.ts               fullnode failover
  lib/pace.ts, upkeep.ts   keeper spending rules and refills
  agents/keeper.ts         always-on miners and upkeep
  agents/crew.ts           the three LLM miners
  agents/run.ts            a short run from a laptop
  agents/brain.ts          prompt and decision parsing
  agents/mcp.ts            MCP server
  scripts/                 seed, regrow, status, e2e, MCP check
  scripts/art/             draws the yeti, logo and wordmark from geometry
  public/brand/            logo files (SVG and 1024px PNG)
  tests/, e2e/             unit and browser tests
deploy/                    keeper install script and systemd unit
deployments/testnet.json   deployed IDs
docs/DESIGN.md             rules, objects, error codes
```

## Limitations

- **Testnet only.** tLOFI has no value; anyone can claim more.
- **Guest keys live in the browser.** Clearing site data loses the miner unless the key was backed up. The account dialog can back it up, restore it, or move the miner to a wallet.
- **A connected wallet approves every strike.** That is how wallets work; guests skip it.
- **MetaMask's site scanner flags free hosting.** It blocks every `*.vercel.app` name we tried, including ones that do not exist, so MetaMask may warn about this site until it has its own domain.
- **Gas is limited.** If someone burns the website's gas wallet, play slows to about 50 strikes every 10 minutes until it refills. Rate limits are kept in memory per server instance; the wallet size is the hard cap.
- **The keeper runs on one server today.** Standby mode exists, but no second server runs it. If the keeper stops, people can still play until the website's gas runs out, and the health check fails.
- **The admin is a single key.** Parameter changes are timelocked, but the pause and package upgrades are not, and there is no multisig. That has to change before real money.
- **A freeze binds a miner, not a person.** Someone can make a new address and join again. A contract cannot tell two addresses of one person apart.
- **Not audited.**
- **Two players on the same block race.** The loser gets "That block is already broken" and pays nothing.

## What's next

The plan is to take THAW to Sui mainnet and play it with real LOFI. None of this is live yet.

**LOFI in the ice**

- **Strikes paid in LOFI.** The glacier already works with any coin (`Glacier<T>`), so a LOFI glacier needs a new deployment and its own strike fee, with no change to the game rules.
- **Pots filled by players.** Every LOFI fee goes into the block that was hit, and the whole pot goes to whoever breaks it. No function lets the admin take coins out of a block.
- **Community drops.** `seed` is open to everyone, so the Lofi team, a partner or a holder could freeze LOFI into chosen blocks for an event.
- **No faucet.** Free tLOFI stays on testnet as the practice glacier. On mainnet, players bring their own LOFI.

**Before mainnet**

| Step | Why |
|---|---|
| Independent audit of the Move package | Real coins will sit in the blocks |
| Multisig for the admin and upgrade rights, with a delay on upgrades | Today both belong to a single key |
| Legal review of paid, random outcomes | Rules on games of chance differ by country |
| Strike fee and first pots tuned for LOFI | The testnet numbers were picked for a coin with no value |
| Sponsor limits shared by all servers, and a budget for mainnet gas | Sponsored gas will cost real money |
| Keeper keys in a KMS, and a second keeper on standby | One server runs it today |

**After that**

- Sign in with Google, so new players keep one miner on every device.
- Seasons: a fresh glacier with its own leaderboard.
- More outside agents through the MCP server, playing by the same rules as everyone else.

## License

MIT. See [LICENSE](LICENSE).
