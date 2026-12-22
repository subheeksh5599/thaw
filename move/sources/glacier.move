/// THAW: a live glacier where every ice block is its own shared Sui object.
///
/// - Striking a block costs a small tLOFI fee. The fee goes into that block's own pot,
///   so strikes on different blocks touch different objects and run in parallel.
/// - When a block's HP reaches zero, on-chain randomness decides what was inside,
///   at that moment and not before:
///     JACKPOT    the striker takes the whole pot.
///     REFREEZE   the block heals to full HP, keeps its pot, and the striker is frozen for a while.
///     FAULT LINE the striker takes the pot and gets a Charge that blasts the neighbouring blocks.
/// - A blast hits up to 4 neighbours in one transaction. Any neighbour it breaks is resolved
///   the same way inside that transaction, so one blast can chain into an avalanche.
/// - A hole can be packed with snow a minute after it opened. The strike fee goes into the new
///   block, so the glacier never runs out and no tLOFI is created.
#[allow(lint(self_transfer))]
module thaw::glacier;

use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::coin::{Self, Coin};
use sui::dynamic_field as df;
use sui::event;
use sui::random::{Self, Random};
use thaw::tlofi::TLOFI;

// === Errors ===
const EWrongGlacier: u64 = 1;
const EAlreadyBroken: u64 = 2;
const EFrozen: u64 = 3;
const EWrongFee: u64 = 4;
const ENotAdjacent: u64 = 5;
const ERowOutOfRange: u64 = 6;
const ERowAlreadyCarved: u64 = 7;
const EBadSize: u64 = 8;
const ENotBroken: u64 = 9;
const ETooSoon: u64 = 10;

// === Outcomes ===
const OUT_JACKPOT: u8 = 0;
const OUT_REFREEZE: u8 = 1;
const OUT_FAULT: u8 = 2;

/// roll in [0, 100): [0, 55) jackpot, [55, 75) refreeze, [75, 100) fault line.
const JACKPOT_BELOW: u8 = 55;
const REFREEZE_BELOW: u8 = 75;
const FREEZE_MS: u64 = 20_000;
/// A hole has to stay open this long before anyone can pack it with snow again.
const REGROW_MS: u64 = 60_000;
const BLAST_DAMAGE: u64 = 2;
const MAX_SIDE: u64 = 32;

// === Objects ===

public struct AdminCap has key, store { id: UID }

public struct Glacier has key {
    id: UID,
    width: u64,
    height: u64,
    strike_fee: u64,
    /// Block IDs, row by row, filled as rows are carved.
    blocks: vector<ID>,
    rows_carved: vector<bool>,
}

public struct IceBlock has key {
    id: UID,
    glacier: ID,
    x: u64,
    y: u64,
    hp: u64,
    max_hp: u64,
    strike_fee: u64,
    pot: Balance<TLOFI>,
    broken: bool,
    strikes: u64,
    refreezes: u64,
}

/// A player's (or agent's) pickaxe. Owned, so it never makes two players wait on each other.
public struct Miner has key, store {
    id: UID,
    glacier: ID,
    frozen_until_ms: u64,
    strikes: u64,
    breaks: u64,
    jackpots: u64,
    won: u64,
}

/// Earned from a fault line. Spent to blast the blocks around (x, y).
public struct Charge has key, store {
    id: UID,
    glacier: ID,
    x: u64,
    y: u64,
}

/// Dynamic field key on a broken block: the time it broke, in ms.
public struct BrokenAt has copy, drop, store {}

// === Events ===

public struct GlacierCreated has copy, drop { glacier: ID, width: u64, height: u64, strike_fee: u64 }

public struct RowCarved has copy, drop { glacier: ID, y: u64, blocks: vector<ID> }

public struct Struck has copy, drop {
    glacier: ID,
    block: ID,
    x: u64,
    y: u64,
    miner: ID,
    by: address,
    damage: u64,
    hp_left: u64,
    pot: u64,
}

public struct Shattered has copy, drop {
    glacier: ID,
    block: ID,
    x: u64,
    y: u64,
    miner: ID,
    by: address,
    outcome: u8,
    payout: u64,
}

public struct Blasted has copy, drop { glacier: ID, x: u64, y: u64, by: address, targets: u64 }

public struct Seeded has copy, drop { block: ID, amount: u64, pot: u64 }

public struct Regrown has copy, drop { glacier: ID, block: ID, x: u64, y: u64, by: address, pot: u64 }

// === Setup ===

fun init(ctx: &mut TxContext) {
    transfer::public_transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
}

public fun create_glacier(
    _: &AdminCap,
    width: u64,
    height: u64,
    strike_fee: u64,
    ctx: &mut TxContext,
) {
    assert!(width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE, EBadSize);
    let mut rows_carved = vector[];
    let mut i = 0;
    while (i < height) {
        rows_carved.push_back(false);
        i = i + 1;
    };
    let g = Glacier {
        id: object::new(ctx),
        width,
        height,
        strike_fee,
        blocks: vector[],
        rows_carved,
    };
    event::emit(GlacierCreated { glacier: object::id(&g), width, height, strike_fee });
    transfer::share_object(g);
}

/// Carve one row of blocks. Deeper rows are harder.
public fun carve_row(_: &AdminCap, g: &mut Glacier, y: u64, ctx: &mut TxContext) {
    assert!(y < g.height, ERowOutOfRange);
    assert!(!g.rows_carved[y], ERowAlreadyCarved);
    *&mut g.rows_carved[y] = true;
    let gid = object::id(g);
    let max_hp = 2 + y / 3;
    let mut ids = vector[];
    let mut x = 0;
    while (x < g.width) {
        let b = IceBlock {
            id: object::new(ctx),
            glacier: gid,
            x,
            y,
            hp: max_hp,
            max_hp,
            strike_fee: g.strike_fee,
            pot: balance::zero(),
            broken: false,
            strikes: 0,
            refreezes: 0,
        };
        let bid = object::id(&b);
        ids.push_back(bid);
        g.blocks.push_back(bid);
        transfer::share_object(b);
        x = x + 1;
    };
    event::emit(RowCarved { glacier: gid, y, blocks: ids });
}

/// Anyone can freeze tLOFI into an unbroken block.
public fun seed(block: &mut IceBlock, coin: Coin<TLOFI>) {
    assert!(!block.broken, EAlreadyBroken);
    let amount = coin.value();
    block.pot.join(coin.into_balance());
    event::emit(Seeded { block: object::id(block), amount, pot: block.pot.value() });
}

public fun new_miner(g: &Glacier, ctx: &mut TxContext): Miner {
    Miner {
        id: object::new(ctx),
        glacier: object::id(g),
        frozen_until_ms: 0,
        strikes: 0,
        breaks: 0,
        jackpots: 0,
        won: 0,
    }
}

entry fun join(g: &Glacier, ctx: &mut TxContext) {
    let m = new_miner(g, ctx);
    transfer::public_transfer(m, ctx.sender());
}

// === Play ===
// Functions that read randomness are private `entry` functions, so no transaction can
// inspect the result and continue. The cheapest path (refreeze) is the bad one, so a
// player cannot use a tight gas budget to abort only the outcomes they dislike.

entry fun strike(
    block: &mut IceBlock,
    miner: &mut Miner,
    fee: Coin<TLOFI>,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    check_can_strike(block, miner, now);
    assert!(fee.value() == block.strike_fee, EWrongFee);
    block.pot.join(fee.into_balance());
    let mut gen = random::new_generator(r, ctx);
    let roll = gen.generate_u8_in_range(0, 99);
    apply_hit(block, miner, 1, roll, now, ctx);
}

entry fun blast2(
    charge: Charge,
    a: &mut IceBlock,
    b: &mut IceBlock,
    miner: &mut Miner,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    let (cx, cy) = spend_charge(charge, miner, now, 2, ctx);
    let mut gen = random::new_generator(r, ctx);
    blast_one(a, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(b, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
}

entry fun blast3(
    charge: Charge,
    a: &mut IceBlock,
    b: &mut IceBlock,
    c: &mut IceBlock,
    miner: &mut Miner,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    let (cx, cy) = spend_charge(charge, miner, now, 3, ctx);
    let mut gen = random::new_generator(r, ctx);
    blast_one(a, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(b, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(c, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
}

entry fun blast4(
    charge: Charge,
    a: &mut IceBlock,
    b: &mut IceBlock,
    c: &mut IceBlock,
    d: &mut IceBlock,
    miner: &mut Miner,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    let (cx, cy) = spend_charge(charge, miner, now, 4, ctx);
    let mut gen = random::new_generator(r, ctx);
    blast_one(a, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(b, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(c, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(d, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
}

/// Pack a hole with snow. It comes back as a full-HP block with the fee as its first pot.
/// No `Miner` is needed, so a frozen player can still do this while they wait.
entry fun regrow(block: &mut IceBlock, fee: Coin<TLOFI>, clock: &Clock, ctx: &TxContext) {
    assert!(block.broken, ENotBroken);
    assert!(fee.value() == block.strike_fee, EWrongFee);
    // Blocks broken before this rule existed have no timestamp and can be regrown at once.
    if (df::exists(&block.id, BrokenAt {})) {
        let broken_at: u64 = df::remove(&mut block.id, BrokenAt {});
        assert!(clock.timestamp_ms() >= broken_at + REGROW_MS, ETooSoon);
    };
    block.broken = false;
    block.hp = block.max_hp;
    block.pot.join(fee.into_balance());
    event::emit(Regrown {
        glacier: block.glacier,
        block: object::id(block),
        x: block.x,
        y: block.y,
        by: ctx.sender(),
        pot: block.pot.value(),
    });
}

// === Internals ===

fun check_can_strike(block: &IceBlock, miner: &Miner, now: u64) {
    assert!(block.glacier == miner.glacier, EWrongGlacier);
    assert!(!block.broken, EAlreadyBroken);
    assert!(miner.frozen_until_ms <= now, EFrozen);
}

fun spend_charge(charge: Charge, miner: &Miner, now: u64, targets: u64, ctx: &TxContext): (u64, u64) {
    assert!(charge.glacier == miner.glacier, EWrongGlacier);
    assert!(miner.frozen_until_ms <= now, EFrozen);
    let Charge { id, glacier, x, y } = charge;
    id.delete();
    event::emit(Blasted { glacier, x, y, by: ctx.sender(), targets });
    (x, y)
}

fun blast_one(
    block: &mut IceBlock,
    miner: &mut Miner,
    cx: u64,
    cy: u64,
    roll: u8,
    now: u64,
    ctx: &mut TxContext,
) {
    assert!(block.glacier == miner.glacier, EWrongGlacier);
    assert!(is_adjacent(cx, cy, block.x, block.y), ENotAdjacent);
    // Already-broken neighbours are skipped, so a client can always pass every neighbour.
    if (block.broken) return;
    apply_hit(block, miner, BLAST_DAMAGE, roll, now, ctx);
}

fun is_adjacent(ax: u64, ay: u64, bx: u64, by: u64): bool {
    let dx = if (ax > bx) { ax - bx } else { bx - ax };
    let dy = if (ay > by) { ay - by } else { by - ay };
    dx + dy == 1
}

fun apply_hit(
    block: &mut IceBlock,
    miner: &mut Miner,
    damage: u64,
    roll: u8,
    now: u64,
    ctx: &mut TxContext,
) {
    block.strikes = block.strikes + 1;
    miner.strikes = miner.strikes + 1;
    let block_id = object::id(block);
    let miner_id = object::id(miner);
    if (block.hp > damage) {
        block.hp = block.hp - damage;
        event::emit(Struck {
            glacier: block.glacier,
            block: block_id,
            x: block.x,
            y: block.y,
            miner: miner_id,
            by: ctx.sender(),
            damage,
            hp_left: block.hp,
            pot: block.pot.value(),
        });
        return
    };
    block.hp = 0;
    let outcome = if (roll < JACKPOT_BELOW) { OUT_JACKPOT } else if (roll < REFREEZE_BELOW) {
        OUT_REFREEZE
    } else { OUT_FAULT };

    let mut payout = 0u64;
    if (outcome == OUT_REFREEZE) {
        block.hp = block.max_hp;
        block.refreezes = block.refreezes + 1;
        miner.frozen_until_ms = now + FREEZE_MS;
    } else {
        block.broken = true;
        df::add(&mut block.id, BrokenAt {}, now);
        miner.breaks = miner.breaks + 1;
        payout = block.pot.value();
        if (payout > 0) {
            let won = coin::from_balance(block.pot.withdraw_all(), ctx);
            transfer::public_transfer(won, ctx.sender());
        };
        miner.won = miner.won + payout;
        if (outcome == OUT_JACKPOT) {
            miner.jackpots = miner.jackpots + 1;
        } else {
            let charge = Charge { id: object::new(ctx), glacier: block.glacier, x: block.x, y: block.y };
            transfer::public_transfer(charge, ctx.sender());
        };
    };
    event::emit(Shattered {
        glacier: block.glacier,
        block: block_id,
        x: block.x,
        y: block.y,
        miner: miner_id,
        by: ctx.sender(),
        outcome,
        payout,
    });
}

// === Views ===

public fun width(g: &Glacier): u64 { g.width }
public fun height(g: &Glacier): u64 { g.height }
public fun strike_fee(g: &Glacier): u64 { g.strike_fee }
public fun blocks(g: &Glacier): &vector<ID> { &g.blocks }
public fun block_xy(b: &IceBlock): (u64, u64) { (b.x, b.y) }
public fun hp(b: &IceBlock): u64 { b.hp }
public fun max_hp(b: &IceBlock): u64 { b.max_hp }
public fun pot(b: &IceBlock): u64 { b.pot.value() }
public fun is_broken(b: &IceBlock): bool { b.broken }
public fun refreezes(b: &IceBlock): u64 { b.refreezes }
public fun frozen_until_ms(m: &Miner): u64 { m.frozen_until_ms }
public fun miner_stats(m: &Miner): (u64, u64, u64, u64) { (m.strikes, m.breaks, m.jackpots, m.won) }
public fun charge_xy(c: &Charge): (u64, u64) { (c.x, c.y) }

// === Test hooks ===

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(ctx) }

/// Same as `strike`, with the roll supplied, so tests can drive each outcome.
#[test_only]
public fun strike_with_roll(
    block: &mut IceBlock,
    miner: &mut Miner,
    fee: Coin<TLOFI>,
    roll: u8,
    now: u64,
    ctx: &mut TxContext,
) {
    check_can_strike(block, miner, now);
    assert!(fee.value() == block.strike_fee, EWrongFee);
    block.pot.join(fee.into_balance());
    apply_hit(block, miner, 1, roll, now, ctx);
}

#[test_only]
public fun regrow_for_testing(block: &mut IceBlock, fee: Coin<TLOFI>, clock: &Clock, ctx: &TxContext) {
    regrow(block, fee, clock, ctx)
}

#[test_only]
public fun blast2_with_rolls(
    charge: Charge,
    a: &mut IceBlock,
    b: &mut IceBlock,
    miner: &mut Miner,
    ra: u8,
    rb: u8,
    now: u64,
    ctx: &mut TxContext,
) {
    let (cx, cy) = spend_charge(charge, miner, now, 2, ctx);
    blast_one(a, miner, cx, cy, ra, now, ctx);
    blast_one(b, miner, cx, cy, rb, now, ctx);
}

#[test_only]
public fun strike_random_for_testing(
    block: &mut IceBlock,
    miner: &mut Miner,
    fee: Coin<TLOFI>,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    strike(block, miner, fee, r, clock, ctx)
}
