/// THAW: a live glacier where every ice block is its own shared Sui object.
///
/// - `T` is the coin the glacier is played with, so the same code runs on tLOFI or on a real coin.
/// - Striking a block costs a small fee in `T`. The fee goes into that block's own pot,
///   so strikes on different blocks touch different objects and run in parallel.
/// - When a block's HP reaches zero, on-chain randomness decides what was inside,
///   at that moment and not before:
///     JACKPOT    the striker takes the whole pot.
///     REFREEZE   the block heals to full HP, keeps its pot, and the striker is frozen for a while.
///     FAULT LINE the striker takes the pot and gets a Charge that blasts the neighbouring blocks.
/// - A blast hits up to 4 neighbours in one transaction. Any neighbour it breaks is resolved
///   the same way inside that transaction, so one blast can chain into an avalanche.
/// - A hole can be packed with snow a minute after it opened. The strike fee goes into the new
///   block, so the glacier never runs out and no coins are created.
/// - One address has one `Miner`, and a `Miner` cannot be traded, so a freeze cannot be dodged with a spare.
/// - Every call names the `Glacier` and checks its version and pause switch. After an upgrade and
///   `migrate`, older versions of this package can no longer touch the glacier.
#[allow(lint(self_transfer))]
module thaw::glacier;

use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::coin::{Self, Coin};
use sui::event;
use sui::random::{Self, Random};
use sui::table::{Self, Table};

// === Errors ===
const EWrongGlacier: u64 = 1;
const EAlreadyBroken: u64 = 2;
const EFrozen: u64 = 3;
const EWrongFee: u64 = 4;
const ENotAdjacent: u64 = 5;
const ERowOutOfRange: u64 = 6;
const ERowOutOfOrder: u64 = 7;
const EBadSize: u64 = 8;
const ENotBroken: u64 = 9;
const ETooSoon: u64 = 10;
const EWrongVersion: u64 = 11;
const EPaused: u64 = 12;
const EAlreadyJoined: u64 = 13;
const ENotJoined: u64 = 14;
const EBadParams: u64 = 15;
const ENoPendingChange: u64 = 16;
const ETimelocked: u64 = 17;
const ESeedTooSmall: u64 = 18;

/// Bump on every upgrade that changes rules, then call `migrate`.
const VERSION: u64 = 1;
/// New parameters are public for this long before they can apply.
const CHANGE_DELAY_MS: u64 = 86_400_000;

// === Outcomes ===
const OUT_JACKPOT: u8 = 0;
const OUT_REFREEZE: u8 = 1;
const OUT_FAULT: u8 = 2;

/// roll in [0, 100): [0, 55) jackpot, [55, 75) refreeze, [75, 100) fault line.
const JACKPOT_BELOW: u8 = 55;
const REFREEZE_BELOW: u8 = 75;
const DEFAULT_FREEZE_MS: u64 = 20_000;
/// A hole has to stay open this long before anyone can pack it with snow again.
const DEFAULT_REGROW_MS: u64 = 60_000;
const MAX_FREEZE_MS: u64 = 600_000;
const MAX_REGROW_MS: u64 = 86_400_000;
const BLAST_DAMAGE: u64 = 2;
const MAX_SIDE: u64 = 32;

// === Objects ===

public struct AdminCap has key, store { id: UID }

public struct Params has copy, drop, store { strike_fee: u64, freeze_ms: u64, regrow_ms: u64 }

public struct Pending has copy, drop, store { params: Params, ready_at_ms: u64 }

/// Read by every play call and written only by the admin, so it never makes players wait on each other.
public struct Glacier<phantom T> has key {
    id: UID,
    version: u64,
    paused: bool,
    width: u64,
    height: u64,
    params: Params,
    pending: Option<Pending>,
    /// Block IDs, row by row.
    blocks: vector<ID>,
}

/// Which address holds which miner. Written only when someone joins or moves, never by a strike.
public struct Registry has key {
    id: UID,
    glacier: ID,
    miners: Table<address, ID>,
}

public struct IceBlock<phantom T> has key {
    id: UID,
    glacier: ID,
    x: u64,
    y: u64,
    hp: u64,
    max_hp: u64,
    pot: Balance<T>,
    broken: bool,
    broken_at_ms: u64,
    strikes: u64,
    refreezes: u64,
}

/// A player's (or agent's) pickaxe. Owned, so it never makes two players wait on each other.
/// No `store`: it can only change hands through `move_miner`.
public struct Miner has key {
    id: UID,
    glacier: ID,
    frozen_until_ms: u64,
    strikes: u64,
    breaks: u64,
    jackpots: u64,
    /// u128, so a lifetime of winnings can never overflow and brick the miner.
    won: u128,
}

/// Earned from a fault line. Spent to blast the blocks around (x, y).
public struct Charge has key {
    id: UID,
    glacier: ID,
    x: u64,
    y: u64,
}

// === Events ===

public struct GlacierCreated has copy, drop { glacier: ID, registry: ID, width: u64, height: u64, strike_fee: u64 }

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

public struct Joined has copy, drop { glacier: ID, miner: ID, by: address }

public struct MinerMoved has copy, drop { glacier: ID, miner: ID, from: address, to: address }

public struct PauseSet has copy, drop { glacier: ID, paused: bool }

public struct ChangeProposed has copy, drop { glacier: ID, params: Params, ready_at_ms: u64 }

public struct ChangeApplied has copy, drop { glacier: ID, params: Params }

public struct Migrated has copy, drop { glacier: ID, from: u64, to: u64 }

public struct Seeded has copy, drop { block: ID, amount: u64, pot: u64 }

public struct Regrown has copy, drop { glacier: ID, block: ID, x: u64, y: u64, by: address, pot: u64 }

// === Setup ===

fun init(ctx: &mut TxContext) {
    transfer::public_transfer(AdminCap { id: object::new(ctx) }, ctx.sender());
}

public fun create_glacier<T>(
    _: &AdminCap,
    width: u64,
    height: u64,
    strike_fee: u64,
    ctx: &mut TxContext,
) {
    assert!(width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE, EBadSize);
    let g = Glacier<T> {
        id: object::new(ctx),
        version: VERSION,
        paused: false,
        width,
        height,
        params: checked_params(strike_fee, DEFAULT_FREEZE_MS, DEFAULT_REGROW_MS),
        pending: option::none(),
        blocks: vector[],
    };
    let reg = Registry { id: object::new(ctx), glacier: object::id(&g), miners: table::new(ctx) };
    event::emit(GlacierCreated {
        glacier: object::id(&g),
        registry: object::id(&reg),
        width,
        height,
        strike_fee,
    });
    transfer::share_object(g);
    transfer::share_object(reg);
}

/// Carve one row of blocks. Rows go top to bottom, so a block's place in `blocks` is always y * width + x.
/// Deeper rows are harder.
public fun carve_row<T>(_: &AdminCap, g: &mut Glacier<T>, y: u64, ctx: &mut TxContext) {
    assert!(g.version == VERSION, EWrongVersion);
    assert!(y < g.height, ERowOutOfRange);
    assert!(g.blocks.length() == y * g.width, ERowOutOfOrder);
    let gid = object::id(g);
    let max_hp = 2 + y / 3;
    let mut ids = vector[];
    let mut x = 0;
    while (x < g.width) {
        let b = IceBlock<T> {
            id: object::new(ctx),
            glacier: gid,
            x,
            y,
            hp: max_hp,
            max_hp,
            pot: balance::zero(),
            broken: false,
            broken_at_ms: 0,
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

// === Admin ===
// The admin can stop play at once, but can only change the rules after a day's public notice,
// and has no function that takes coins out of a block.

public fun set_paused<T>(_: &AdminCap, g: &mut Glacier<T>, paused: bool) {
    assert!(g.version == VERSION, EWrongVersion);
    g.paused = paused;
    event::emit(PauseSet { glacier: object::id(g), paused });
}

/// Announce new parameters. Replaces an earlier proposal and starts the wait again.
public fun propose_params<T>(
    _: &AdminCap,
    g: &mut Glacier<T>,
    strike_fee: u64,
    freeze_ms: u64,
    regrow_ms: u64,
    clock: &Clock,
) {
    assert!(g.version == VERSION, EWrongVersion);
    let params = checked_params(strike_fee, freeze_ms, regrow_ms);
    let ready_at_ms = clock.timestamp_ms() + CHANGE_DELAY_MS;
    g.pending = option::some(Pending { params, ready_at_ms });
    event::emit(ChangeProposed { glacier: object::id(g), params, ready_at_ms });
}

public fun cancel_params<T>(_: &AdminCap, g: &mut Glacier<T>) {
    assert!(g.version == VERSION, EWrongVersion);
    g.pending = option::none();
}

public fun apply_params<T>(_: &AdminCap, g: &mut Glacier<T>, clock: &Clock) {
    assert!(g.version == VERSION, EWrongVersion);
    assert!(g.pending.is_some(), ENoPendingChange);
    let Pending { params, ready_at_ms } = g.pending.extract();
    assert!(clock.timestamp_ms() >= ready_at_ms, ETimelocked);
    g.params = params;
    event::emit(ChangeApplied { glacier: object::id(g), params });
}

/// Run once after an upgrade. From then on only the new package version can touch this glacier.
public fun migrate<T>(_: &AdminCap, g: &mut Glacier<T>) {
    assert!(g.version < VERSION, EWrongVersion);
    event::emit(Migrated { glacier: object::id(g), from: g.version, to: VERSION });
    g.version = VERSION;
}

fun checked_params(strike_fee: u64, freeze_ms: u64, regrow_ms: u64): Params {
    assert!(strike_fee > 0 && freeze_ms <= MAX_FREEZE_MS && regrow_ms <= MAX_REGROW_MS, EBadParams);
    Params { strike_fee, freeze_ms, regrow_ms }
}

// === Players ===

/// Anyone can freeze coins into an unbroken block. At least one strike fee, so events cannot be spammed for free.
public fun seed<T>(g: &Glacier<T>, block: &mut IceBlock<T>, coin: Coin<T>) {
    check_live(g, block.glacier);
    assert!(!block.broken, EAlreadyBroken);
    let amount = coin.value();
    assert!(amount >= g.params.strike_fee, ESeedTooSmall);
    block.pot.join(coin.into_balance());
    event::emit(Seeded { block: object::id(block), amount, pot: block.pot.value() });
}

/// One miner per address.
entry fun join<T>(g: &Glacier<T>, reg: &mut Registry, ctx: &mut TxContext) {
    check_live(g, reg.glacier);
    let by = ctx.sender();
    assert!(!reg.miners.contains(by), EAlreadyJoined);
    let m = Miner {
        id: object::new(ctx),
        glacier: reg.glacier,
        frozen_until_ms: 0,
        strikes: 0,
        breaks: 0,
        jackpots: 0,
        won: 0,
    };
    let miner = object::id(&m);
    reg.miners.add(by, miner);
    event::emit(Joined { glacier: reg.glacier, miner, by });
    transfer::transfer(m, by);
}

/// Move a miner to another address of yours, for example from a guest key to a wallet. Not while frozen,
/// or moving away and joining again would be a way out of a freeze.
entry fun move_miner<T>(
    g: &Glacier<T>,
    reg: &mut Registry,
    miner: Miner,
    to: address,
    clock: &Clock,
    ctx: &TxContext,
) {
    check_live(g, reg.glacier);
    assert!(miner.glacier == reg.glacier, EWrongGlacier);
    assert!(miner.frozen_until_ms <= clock.timestamp_ms(), EFrozen);
    let from = ctx.sender();
    assert!(reg.miners.contains(from), ENotJoined);
    assert!(!reg.miners.contains(to), EAlreadyJoined);
    let id = reg.miners.remove(from);
    reg.miners.add(to, id);
    event::emit(MinerMoved { glacier: reg.glacier, miner: id, from, to });
    transfer::transfer(miner, to);
}

entry fun move_charge<T>(g: &Glacier<T>, charge: Charge, to: address) {
    check_live(g, charge.glacier);
    transfer::transfer(charge, to);
}

entry fun move_coins<T>(g: &Glacier<T>, coin: Coin<T>, to: address) {
    check_live(g, object::id(g));
    transfer::public_transfer(coin, to);
}

// === Play ===
// Functions that read randomness are private `entry` functions, so no transaction can
// inspect the result and continue. The cheapest path (refreeze) is the bad one, so a
// player cannot use a tight gas budget to abort only the outcomes they dislike.

entry fun strike<T>(
    g: &Glacier<T>,
    block: &mut IceBlock<T>,
    miner: &mut Miner,
    fee: Coin<T>,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    check_can_strike(g, block, miner, now);
    assert!(fee.value() == g.params.strike_fee, EWrongFee);
    block.pot.join(fee.into_balance());
    let mut gen = random::new_generator(r, ctx);
    let roll = gen.generate_u8_in_range(0, 99);
    apply_hit(g, block, miner, 1, roll, now, ctx);
}

entry fun blast2<T>(
    g: &Glacier<T>,
    charge: Charge,
    a: &mut IceBlock<T>,
    b: &mut IceBlock<T>,
    miner: &mut Miner,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    let (cx, cy) = spend_charge(g, charge, miner, now, 2, ctx);
    let mut gen = random::new_generator(r, ctx);
    blast_one(g, a, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(g, b, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
}

entry fun blast3<T>(
    g: &Glacier<T>,
    charge: Charge,
    a: &mut IceBlock<T>,
    b: &mut IceBlock<T>,
    c: &mut IceBlock<T>,
    miner: &mut Miner,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    let (cx, cy) = spend_charge(g, charge, miner, now, 3, ctx);
    let mut gen = random::new_generator(r, ctx);
    blast_one(g, a, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(g, b, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(g, c, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
}

entry fun blast4<T>(
    g: &Glacier<T>,
    charge: Charge,
    a: &mut IceBlock<T>,
    b: &mut IceBlock<T>,
    c: &mut IceBlock<T>,
    d: &mut IceBlock<T>,
    miner: &mut Miner,
    r: &Random,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let now = clock.timestamp_ms();
    let (cx, cy) = spend_charge(g, charge, miner, now, 4, ctx);
    let mut gen = random::new_generator(r, ctx);
    blast_one(g, a, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(g, b, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(g, c, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
    blast_one(g, d, miner, cx, cy, gen.generate_u8_in_range(0, 99), now, ctx);
}

/// Pack a hole with snow. It comes back as a full-HP block with the fee as its first pot.
/// No `Miner` is needed, so a frozen player can still do this while they wait.
entry fun regrow<T>(g: &Glacier<T>, block: &mut IceBlock<T>, fee: Coin<T>, clock: &Clock, ctx: &TxContext) {
    check_live(g, block.glacier);
    assert!(block.broken, ENotBroken);
    assert!(fee.value() == g.params.strike_fee, EWrongFee);
    assert!(clock.timestamp_ms() >= block.broken_at_ms + g.params.regrow_ms, ETooSoon);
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

/// The object belongs to this glacier, this is the current package version, and play is not paused.
fun check_live<T>(g: &Glacier<T>, belongs_to: ID) {
    assert!(g.version == VERSION, EWrongVersion);
    assert!(!g.paused, EPaused);
    assert!(object::id(g) == belongs_to, EWrongGlacier);
}

fun check_can_strike<T>(g: &Glacier<T>, block: &IceBlock<T>, miner: &Miner, now: u64) {
    check_live(g, block.glacier);
    assert!(block.glacier == miner.glacier, EWrongGlacier);
    assert!(!block.broken, EAlreadyBroken);
    assert!(miner.frozen_until_ms <= now, EFrozen);
}

fun spend_charge<T>(
    g: &Glacier<T>,
    charge: Charge,
    miner: &Miner,
    now: u64,
    targets: u64,
    ctx: &TxContext,
): (u64, u64) {
    check_live(g, charge.glacier);
    assert!(charge.glacier == miner.glacier, EWrongGlacier);
    assert!(miner.frozen_until_ms <= now, EFrozen);
    let Charge { id, glacier, x, y } = charge;
    id.delete();
    event::emit(Blasted { glacier, x, y, by: ctx.sender(), targets });
    (x, y)
}

fun blast_one<T>(
    g: &Glacier<T>,
    block: &mut IceBlock<T>,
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
    apply_hit(g, block, miner, BLAST_DAMAGE, roll, now, ctx);
}

fun is_adjacent(ax: u64, ay: u64, bx: u64, by: u64): bool {
    let dx = if (ax > bx) { ax - bx } else { bx - ax };
    let dy = if (ay > by) { ay - by } else { by - ay };
    dx + dy == 1
}

fun apply_hit<T>(
    g: &Glacier<T>,
    block: &mut IceBlock<T>,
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
        miner.frozen_until_ms = now + g.params.freeze_ms;
    } else {
        block.broken = true;
        block.broken_at_ms = now;
        miner.breaks = miner.breaks + 1;
        payout = block.pot.value();
        if (payout > 0) {
            let won = coin::from_balance(block.pot.withdraw_all(), ctx);
            transfer::public_transfer(won, ctx.sender());
        };
        miner.won = miner.won + (payout as u128);
        if (outcome == OUT_JACKPOT) {
            miner.jackpots = miner.jackpots + 1;
        } else {
            let charge = Charge { id: object::new(ctx), glacier: block.glacier, x: block.x, y: block.y };
            transfer::transfer(charge, ctx.sender());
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

public fun width<T>(g: &Glacier<T>): u64 { g.width }
public fun height<T>(g: &Glacier<T>): u64 { g.height }
public fun version<T>(g: &Glacier<T>): u64 { g.version }
public fun is_paused<T>(g: &Glacier<T>): bool { g.paused }
public fun params<T>(g: &Glacier<T>): (u64, u64, u64) { (g.params.strike_fee, g.params.freeze_ms, g.params.regrow_ms) }
public fun blocks<T>(g: &Glacier<T>): &vector<ID> { &g.blocks }
public fun miner_of(reg: &Registry, owner: address): Option<ID> {
    if (reg.miners.contains(owner)) option::some(reg.miners[owner]) else option::none()
}
public fun block_xy<T>(b: &IceBlock<T>): (u64, u64) { (b.x, b.y) }
public fun hp<T>(b: &IceBlock<T>): u64 { b.hp }
public fun max_hp<T>(b: &IceBlock<T>): u64 { b.max_hp }
public fun pot<T>(b: &IceBlock<T>): u64 { b.pot.value() }
public fun is_broken<T>(b: &IceBlock<T>): bool { b.broken }
public fun refreezes<T>(b: &IceBlock<T>): u64 { b.refreezes }
public fun frozen_until_ms(m: &Miner): u64 { m.frozen_until_ms }
public fun miner_stats(m: &Miner): (u64, u64, u64, u128) { (m.strikes, m.breaks, m.jackpots, m.won) }
public fun charge_xy(c: &Charge): (u64, u64) { (c.x, c.y) }

// === Test hooks ===

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(ctx) }

#[test_only]
public fun set_version_for_testing<T>(g: &mut Glacier<T>, v: u64) { g.version = v }

#[test_only]
public fun set_won_for_testing(m: &mut Miner, won: u128) { m.won = won }

#[test_only]
public fun new_charge_for_testing<T>(g: &Glacier<T>, x: u64, y: u64, ctx: &mut TxContext): Charge {
    Charge { id: object::new(ctx), glacier: object::id(g), x, y }
}

/// Same as `strike`, with the roll supplied, so tests can drive each outcome.
#[test_only]
public fun strike_with_roll<T>(
    g: &Glacier<T>,
    block: &mut IceBlock<T>,
    miner: &mut Miner,
    fee: Coin<T>,
    roll: u8,
    now: u64,
    ctx: &mut TxContext,
) {
    check_can_strike(g, block, miner, now);
    assert!(fee.value() == g.params.strike_fee, EWrongFee);
    block.pot.join(fee.into_balance());
    apply_hit(g, block, miner, 1, roll, now, ctx);
}

#[test_only]
public fun blast2_with_rolls<T>(
    g: &Glacier<T>,
    charge: Charge,
    a: &mut IceBlock<T>,
    b: &mut IceBlock<T>,
    miner: &mut Miner,
    ra: u8,
    rb: u8,
    now: u64,
    ctx: &mut TxContext,
) {
    let (cx, cy) = spend_charge(g, charge, miner, now, 2, ctx);
    blast_one(g, a, miner, cx, cy, ra, now, ctx);
    blast_one(g, b, miner, cx, cy, rb, now, ctx);
}
