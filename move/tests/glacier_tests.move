#[test_only]
#[allow(deprecated_usage)]
module thaw::glacier_tests;

use sui::clock::{Self, Clock};
use sui::coin;
use sui::random::{Self, Random};
use sui::test_scenario::{Self as ts, Scenario};
use thaw::glacier::{Self, AdminCap, Glacier, IceBlock, Miner, Charge, Registry};

/// The glacier is generic: tests play it with a coin the package has never heard of.
public struct ICE has drop {}
public struct GOLD has drop {}

const ADMIN: address = @0xA;
const PLAYER: address = @0xB;
const WALLET: address = @0xC;
const FEE: u64 = 1_000;
const DAY: u64 = 86_400_000;

fun setup(): (Scenario, vector<ID>) {
    let mut sc = ts::begin(ADMIN);
    glacier::init_for_testing(sc.ctx());
    sc.next_tx(ADMIN);
    {
        let cap = sc.take_from_sender<AdminCap>();
        glacier::create_glacier<ICE>(&cap, 4, 3, FEE, sc.ctx());
        sc.return_to_sender(cap);
    };
    sc.next_tx(ADMIN);
    let ids;
    {
        let cap = sc.take_from_sender<AdminCap>();
        let mut g = sc.take_shared<Glacier<ICE>>();
        glacier::carve_row(&cap, &mut g, 0, sc.ctx());
        glacier::carve_row(&cap, &mut g, 1, sc.ctx());
        glacier::carve_row(&cap, &mut g, 2, sc.ctx());
        ids = *glacier::blocks(&g);
        ts::return_shared(g);
        sc.return_to_sender(cap);
    };
    join(&mut sc, PLAYER);
    (sc, ids)
}

fun join(sc: &mut Scenario, who: address) {
    sc.next_tx(who);
    let g = sc.take_shared<Glacier<ICE>>();
    let mut reg = sc.take_shared<Registry>();
    glacier::join(&g, &mut reg, sc.ctx());
    ts::return_shared(g);
    ts::return_shared(reg);
    sc.next_tx(who);
}

fun fee(sc: &mut Scenario): coin::Coin<ICE> { coin::mint_for_testing<ICE>(FEE, sc.ctx()) }

// The glacier is only read during play, so these take it from the scenario for one call at a time.
// Each call is its own transaction by the same sender, as it is on chain.

fun strike_with_roll(b: &mut IceBlock<ICE>, m: &mut Miner, f: coin::Coin<ICE>, roll: u8, now: u64, sc: &mut Scenario) {
    let who = sc.sender();
    sc.next_tx(who);
    let g = sc.take_shared<Glacier<ICE>>();
    glacier::strike_with_roll(&g, b, m, f, roll, now, sc.ctx());
    ts::return_shared(g);
}

fun strike_random(b: &mut IceBlock<ICE>, m: &mut Miner, f: coin::Coin<ICE>, r: &Random, clk: &Clock, sc: &mut Scenario) {
    let who = sc.sender();
    sc.next_tx(who);
    let g = sc.take_shared<Glacier<ICE>>();
    glacier::strike(&g, b, m, f, r, clk, sc.ctx());
    ts::return_shared(g);
}

fun blast2_with_rolls(c: Charge, a: &mut IceBlock<ICE>, b: &mut IceBlock<ICE>, m: &mut Miner, ra: u8, rb: u8, now: u64, sc: &mut Scenario) {
    let who = sc.sender();
    sc.next_tx(who);
    let g = sc.take_shared<Glacier<ICE>>();
    glacier::blast2_with_rolls(&g, c, a, b, m, ra, rb, now, sc.ctx());
    ts::return_shared(g);
}

fun seed(b: &mut IceBlock<ICE>, amount: u64, sc: &mut Scenario) {
    let who = sc.sender();
    sc.next_tx(who);
    let g = sc.take_shared<Glacier<ICE>>();
    glacier::seed(&g, b, coin::mint_for_testing<ICE>(amount, sc.ctx()));
    ts::return_shared(g);
}

fun regrow(b: &mut IceBlock<ICE>, f: coin::Coin<ICE>, clk: &Clock, sc: &mut Scenario) {
    let who = sc.sender();
    sc.next_tx(who);
    let g = sc.take_shared<Glacier<ICE>>();
    glacier::regrow(&g, b, f, clk, sc.ctx());
    ts::return_shared(g);
}

#[test]
fun carve_makes_every_block_with_depth_hp() {
    let (mut sc, ids) = setup();
    assert!(ids.length() == 12);
    sc.next_tx(PLAYER);
    let top = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let deep = sc.take_shared_by_id<IceBlock<ICE>>(ids[11]);
    assert!(glacier::hp(&top) == 2);
    assert!(glacier::max_hp(&deep) == 2);
    let (x, y) = glacier::block_xy(&deep);
    assert!(x == 3 && y == 2);
    ts::return_shared(top);
    ts::return_shared(deep);
    sc.end();
}

#[test]
fun jackpot_pays_the_whole_pot_to_the_breaker() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    {
        let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
        seed(&mut b, 50_000, &mut sc);
        let mut m = sc.take_from_sender<Miner>();
        let f1 = fee(&mut sc);
        strike_with_roll(&mut b, &mut m, f1, 99, 1, &mut sc);
        assert!(glacier::hp(&b) == 1);
        assert!(glacier::pot(&b) == 50_000 + FEE);
        let f2 = fee(&mut sc);
        strike_with_roll(&mut b, &mut m, f2, 10, 2, &mut sc);
        assert!(glacier::is_broken(&b));
        assert!(glacier::pot(&b) == 0);
        let (strikes, breaks, jackpots, won) = glacier::miner_stats(&m);
        assert!(strikes == 2 && breaks == 1 && jackpots == 1 && won == (50_000 + 2 * FEE as u128));
        sc.return_to_sender(m);
        ts::return_shared(b);
    };
    sc.next_tx(PLAYER);
    {
        let won = sc.take_from_sender<coin::Coin<ICE>>();
        assert!(won.value() == 50_000 + 2 * FEE);
        sc.return_to_sender(won);
    };
    sc.end();
}

#[test]
fun refreeze_heals_block_keeps_pot_and_freezes_miner() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[1]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f1, 0, 1_000, &mut sc);
    let f2 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f2, 60, 1_000, &mut sc);
    assert!(!glacier::is_broken(&b));
    assert!(glacier::hp(&b) == glacier::max_hp(&b));
    assert!(glacier::pot(&b) == 2 * FEE);
    assert!(glacier::refreezes(&b) == 1);
    assert!(glacier::frozen_until_ms(&m) == 21_000);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test, expected_failure(abort_code = thaw::glacier::EFrozen)]
fun frozen_miner_cannot_strike() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[1]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f1, 0, 1_000, &mut sc);
    let f2 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f2, 60, 1_000, &mut sc);
    let f3 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f3, 0, 20_999, &mut sc);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test]
fun thawed_miner_can_strike_again() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[1]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f1, 0, 1_000, &mut sc);
    let f2 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f2, 60, 1_000, &mut sc);
    let f3 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f3, 0, 21_000, &mut sc);
    assert!(glacier::hp(&b) == 1);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test, expected_failure(abort_code = thaw::glacier::EWrongFee)]
fun wrong_fee_aborts() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let cheap = coin::mint_for_testing<ICE>(FEE - 1, sc.ctx());
    strike_with_roll(&mut b, &mut m, cheap, 0, 1, &mut sc);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test, expected_failure(abort_code = thaw::glacier::EAlreadyBroken)]
fun broken_block_cannot_be_struck() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f1, 0, 1, &mut sc);
    let f2 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f2, 0, 1, &mut sc);
    let f3 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f3, 0, 1, &mut sc);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

/// Fault line at (1,0) -> Charge -> blast neighbours (0,0) and (2,0) in one call.
/// Both have 2 HP, blast damage is 2, so both shatter inside the same transaction.
#[test]
fun fault_line_charge_blasts_neighbours_into_an_avalanche() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    {
        let mut center = sc.take_shared_by_id<IceBlock<ICE>>(ids[1]);
        let mut left = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
        let mut right = sc.take_shared_by_id<IceBlock<ICE>>(ids[2]);
        seed(&mut left, 7_000, &mut sc);
        seed(&mut right, 9_000, &mut sc);
        let mut m = sc.take_from_sender<Miner>();
        let f1 = fee(&mut sc);
        strike_with_roll(&mut center, &mut m, f1, 0, 1, &mut sc);
        let f2 = fee(&mut sc);
        strike_with_roll(&mut center, &mut m, f2, 90, 1, &mut sc);
        assert!(glacier::is_broken(&center));
        sc.return_to_sender(m);
        ts::return_shared(center);
        ts::return_shared(left);
        ts::return_shared(right);
    };
    sc.next_tx(PLAYER);
    {
        let charge = sc.take_from_sender<Charge>();
        let (cx, cy) = glacier::charge_xy(&charge);
        assert!(cx == 1 && cy == 0);
        let mut left = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
        let mut right = sc.take_shared_by_id<IceBlock<ICE>>(ids[2]);
        let mut m = sc.take_from_sender<Miner>();
        blast2_with_rolls(charge, &mut left, &mut right, &mut m, 10, 20, 2, &mut sc);
        assert!(glacier::is_broken(&left) && glacier::is_broken(&right));
        let (_, breaks, jackpots, won) = glacier::miner_stats(&m);
        assert!(breaks == 3 && jackpots == 2 && won == (2 * FEE + 7_000 + 9_000 as u128));
        sc.return_to_sender(m);
        ts::return_shared(left);
        ts::return_shared(right);
    };
    sc.end();
}

#[test, expected_failure(abort_code = thaw::glacier::ENotAdjacent)]
fun blast_rejects_blocks_that_are_not_neighbours() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    {
        let mut center = sc.take_shared_by_id<IceBlock<ICE>>(ids[1]);
        let mut m = sc.take_from_sender<Miner>();
        let f1 = fee(&mut sc);
        strike_with_roll(&mut center, &mut m, f1, 0, 1, &mut sc);
        let f2 = fee(&mut sc);
        strike_with_roll(&mut center, &mut m, f2, 90, 1, &mut sc);
        sc.return_to_sender(m);
        ts::return_shared(center);
    };
    sc.next_tx(PLAYER);
    let charge = sc.take_from_sender<Charge>();
    let mut near = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut far = sc.take_shared_by_id<IceBlock<ICE>>(ids[3]);
    let mut m = sc.take_from_sender<Miner>();
    blast2_with_rolls(charge, &mut near, &mut far, &mut m, 10, 10, 2, &mut sc);
    sc.return_to_sender(m);
    ts::return_shared(near);
    ts::return_shared(far);
    sc.end();
}

/// End to end with the real on-chain randomness object: strike until the block resolves,
/// and check that no tLOFI is created or lost.
#[test]
fun real_randomness_resolves_and_conserves_funds() {
    let (mut sc, ids) = setup();
    sc.next_tx(@0x0);
    random::create_for_testing(sc.ctx());
    sc.next_tx(@0x0);
    {
        let mut rs = sc.take_shared<Random>();
        random::update_randomness_state_for_testing(
            &mut rs,
            0,
            x"1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F",
            sc.ctx(),
        );
        ts::return_shared(rs);
    };
    sc.next_tx(PLAYER);
    {
        let rs = sc.take_shared<Random>();
        let mut clk = clock::create_for_testing(sc.ctx());
        let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[4]);
        seed(&mut b, 5_000, &mut sc);
        let mut m = sc.take_from_sender<Miner>();
        let mut paid = 0;
        let mut t = 0u64;
        while (!glacier::is_broken(&b) && t < 40) {
            clk.increment_for_testing(30_000);
            let f = fee(&mut sc);
            strike_random(&mut b, &mut m, f, &rs, &clk, &mut sc);
            paid = paid + FEE;
            t = t + 1;
        };
        assert!(glacier::is_broken(&b));
        let (_, _, _, won) = glacier::miner_stats(&m);
        assert!(won == (5_000 + paid as u128));
        clock::destroy_for_testing(clk);
        sc.return_to_sender(m);
        ts::return_shared(b);
        ts::return_shared(rs);
    };
    sc.end();
}

/// Break block 0 with a jackpot at `base + broke_at`, then try to regrow it at `base + regrow_at`
/// paying `pay`. `base` is wherever the test clock starts. Returns the clock and base for more play.
fun break_then_regrow(broke_at: u64, regrow_at: u64, pay: u64): (Scenario, IceBlock<ICE>, Clock, u64) {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut clk = clock::create_for_testing(sc.ctx());
    let base = clk.timestamp_ms();
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    strike_twice(&mut sc, &mut b, &mut m, base + broke_at);
    assert!(glacier::is_broken(&b) && glacier::pot(&b) == 0);
    sc.return_to_sender(m);
    clk.set_for_testing(base + regrow_at);
    let snow = coin::mint_for_testing<ICE>(pay, sc.ctx());
    regrow(&mut b, snow, &clk, &mut sc);
    (sc, b, clk, base)
}

/// Two jackpot-roll strikes: enough to break a top-row block.
fun strike_twice(sc: &mut Scenario, b: &mut IceBlock<ICE>, m: &mut Miner, now: u64) {
    let f1 = fee(sc);
    strike_with_roll(b, m, f1, 0, now, sc);
    let f2 = fee(sc);
    strike_with_roll(b, m, f2, 0, now, sc);
}

#[test]
fun regrow_restores_full_hp_and_keeps_the_fee_in_the_pot() {
    let (sc, b, clk, _) = break_then_regrow(1_000, 61_000, FEE);
    assert!(!glacier::is_broken(&b));
    assert!(glacier::hp(&b) == glacier::max_hp(&b));
    assert!(glacier::pot(&b) == FEE);
    clk.destroy_for_testing();
    ts::return_shared(b);
    sc.end();
}

#[test]
fun regrown_block_can_be_broken_and_regrown_again() {
    let (mut sc, b, mut clk, base) = break_then_regrow(0, 60_000, FEE);
    let id = object::id(&b);
    ts::return_shared(b);
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(id);
    let mut m = sc.take_from_sender<Miner>();
    strike_twice(&mut sc, &mut b, &mut m, base + 70_000);
    let (_, breaks, _, won) = glacier::miner_stats(&m);
    // two fees from the first life, then the snow fee plus two more strikes from the second
    assert!(breaks == 2 && won == (5 * FEE as u128));
    sc.return_to_sender(m);
    clk.set_for_testing(base + 130_000);
    let snow = fee(&mut sc);
    regrow(&mut b, snow, &clk, &mut sc);
    assert!(!glacier::is_broken(&b));
    clk.destroy_for_testing();
    ts::return_shared(b);
    sc.end();
}

#[test, expected_failure(abort_code = glacier::ETooSoon)]
fun fresh_hole_cannot_be_regrown() {
    let (_sc, _b, _clk, _) = break_then_regrow(1_000, 60_999, FEE);
    abort 0
}

#[test, expected_failure(abort_code = glacier::EWrongFee)]
fun regrow_needs_the_exact_fee() {
    let (_sc, _b, _clk, _) = break_then_regrow(1_000, 61_000, FEE - 1);
    abort 0
}

#[test, expected_failure(abort_code = glacier::ENotBroken)]
fun standing_block_cannot_be_regrown() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let clk = clock::create_for_testing(sc.ctx());
    let snow = fee(&mut sc);
    regrow(&mut b, snow, &clk, &mut sc);
    abort 0
}

// === One miner per address ===

#[test, expected_failure(abort_code = glacier::EAlreadyJoined)]
fun second_miner_for_the_same_address_is_refused() {
    let (mut sc, _) = setup();
    join(&mut sc, PLAYER);
    abort 0
}

fun move_to(sc: &mut Scenario, to: address, at: u64) {
    let g = sc.take_shared<Glacier<ICE>>();
    let mut reg = sc.take_shared<Registry>();
    let m = sc.take_from_sender<Miner>();
    let mut clk = clock::create_for_testing(sc.ctx());
    clk.set_for_testing(at);
    glacier::move_miner(&g, &mut reg, m, to, &clk, sc.ctx());
    clk.destroy_for_testing();
    ts::return_shared(g);
    ts::return_shared(reg);
}

#[test]
fun miner_moves_to_a_wallet_with_its_stats() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let f = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f, 0, 1, &mut sc);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.next_tx(PLAYER);
    move_to(&mut sc, WALLET, 1_000_000);
    sc.next_tx(WALLET);
    let m = sc.take_from_sender<Miner>();
    let (strikes, _, _, _) = glacier::miner_stats(&m);
    assert!(strikes == 1);
    let reg = sc.take_shared<Registry>();
    assert!(glacier::miner_of(&reg, WALLET) == option::some(object::id(&m)));
    assert!(glacier::miner_of(&reg, PLAYER).is_none());
    ts::return_shared(reg);
    sc.return_to_sender(m);
    sc.end();
}

#[test, expected_failure(abort_code = glacier::EFrozen)]
fun frozen_miner_cannot_be_moved_away() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f1, 0, 1_000_000, &mut sc);
    let f2 = fee(&mut sc);
    strike_with_roll(&mut b, &mut m, f2, 60, 1_000_000, &mut sc);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.next_tx(PLAYER);
    move_to(&mut sc, WALLET, 1_019_999);
    abort 0
}

#[test, expected_failure(abort_code = glacier::EAlreadyJoined)]
fun miner_cannot_move_onto_an_address_that_has_one() {
    let (mut sc, _) = setup();
    join(&mut sc, WALLET);
    sc.next_tx(PLAYER);
    move_to(&mut sc, WALLET, 1_000_000);
    abort 0
}

// === Version, pause, parameters ===

/// Run `f` as the admin on the shared glacier.
macro fun as_admin($sc: &mut Scenario, $f: |&AdminCap, &mut Glacier<ICE>|) {
    let sc = $sc;
    sc.next_tx(ADMIN);
    let cap = sc.take_from_sender<AdminCap>();
    let mut g = sc.take_shared<Glacier<ICE>>();
    $f(&cap, &mut g);
    ts::return_shared(g);
    sc.return_to_sender(cap);
}

fun one_strike(sc: &mut Scenario, id: ID) {
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(id);
    let mut m = sc.take_from_sender<Miner>();
    let f = fee(sc);
    strike_with_roll(&mut b, &mut m, f, 0, 1, sc);
    sc.return_to_sender(m);
    ts::return_shared(b);
}

#[test, expected_failure(abort_code = glacier::EWrongVersion)]
fun package_version_that_does_not_match_cannot_strike() {
    let (mut sc, ids) = setup();
    as_admin!(&mut sc, |_, g| glacier::set_version_for_testing(g, 2));
    one_strike(&mut sc, ids[0]);
    abort 0
}

#[test, expected_failure(abort_code = glacier::EWrongVersion)]
fun package_version_that_does_not_match_cannot_regrow() {
    let (mut sc, b, clk, _) = break_then_regrow(0, 60_000, FEE);
    ts::return_shared(b);
    as_admin!(&mut sc, |_, g| glacier::set_version_for_testing(g, 2));
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared<IceBlock<ICE>>();
    let f = fee(&mut sc);
    regrow(&mut b, f, &clk, &mut sc);
    abort 0
}

#[test]
fun migrate_brings_an_older_glacier_up_to_date() {
    let (mut sc, ids) = setup();
    as_admin!(&mut sc, |cap, g| {
        glacier::set_version_for_testing(g, 0);
        glacier::migrate(cap, g);
        assert!(glacier::version(g) == 1);
    });
    one_strike(&mut sc, ids[0]);
    sc.end();
}

#[test, expected_failure(abort_code = glacier::EWrongVersion)]
fun migrate_cannot_run_twice() {
    let (mut sc, _) = setup();
    as_admin!(&mut sc, |cap, g| glacier::migrate(cap, g));
    abort 0
}

#[test, expected_failure(abort_code = glacier::EPaused)]
fun paused_glacier_cannot_be_struck() {
    let (mut sc, ids) = setup();
    as_admin!(&mut sc, |cap, g| glacier::set_paused(cap, g, true));
    one_strike(&mut sc, ids[0]);
    abort 0
}

#[test]
fun play_goes_on_after_the_pause() {
    let (mut sc, ids) = setup();
    as_admin!(&mut sc, |cap, g| glacier::set_paused(cap, g, true));
    as_admin!(&mut sc, |cap, g| glacier::set_paused(cap, g, false));
    one_strike(&mut sc, ids[0]);
    sc.end();
}

#[test, expected_failure(abort_code = glacier::ETimelocked)]
fun new_parameters_cannot_apply_before_a_day_has_passed() {
    let (mut sc, _) = setup();
    let mut clk = clock::create_for_testing(sc.ctx());
    let start = clk.timestamp_ms();
    as_admin!(&mut sc, |cap, g| glacier::propose_params(cap, g, 5, 1, 1, &clk));
    clk.set_for_testing(start + DAY - 1);
    as_admin!(&mut sc, |cap, g| glacier::apply_params(cap, g, &clk));
    abort 0
}

#[test]
fun new_parameters_apply_after_a_day() {
    let (mut sc, _) = setup();
    let mut clk = clock::create_for_testing(sc.ctx());
    let start = clk.timestamp_ms();
    as_admin!(&mut sc, |cap, g| glacier::propose_params(cap, g, 5, 6, 7, &clk));
    as_admin!(&mut sc, |_, g| {
        let (fee, _, _) = glacier::params(g);
        assert!(fee == FEE);
    });
    clk.set_for_testing(start + DAY);
    as_admin!(&mut sc, |cap, g| glacier::apply_params(cap, g, &clk));
    as_admin!(&mut sc, |_, g| {
        let (fee, freeze, regrow) = glacier::params(g);
        assert!(fee == 5 && freeze == 6 && regrow == 7);
    });
    clk.destroy_for_testing();
    sc.end();
}

#[test, expected_failure(abort_code = glacier::ENoPendingChange)]
fun cancelled_change_cannot_apply() {
    let (mut sc, _) = setup();
    let mut clk = clock::create_for_testing(sc.ctx());
    let start = clk.timestamp_ms();
    as_admin!(&mut sc, |cap, g| glacier::propose_params(cap, g, 5, 6, 7, &clk));
    as_admin!(&mut sc, |cap, g| glacier::cancel_params(cap, g));
    clk.set_for_testing(start + DAY);
    as_admin!(&mut sc, |cap, g| glacier::apply_params(cap, g, &clk));
    abort 0
}

#[test, expected_failure(abort_code = glacier::EBadParams)]
fun freeze_longer_than_ten_minutes_is_refused() {
    let (mut sc, _) = setup();
    let clk = clock::create_for_testing(sc.ctx());
    as_admin!(&mut sc, |cap, g| glacier::propose_params(cap, g, 5, 600_001, 7, &clk));
    abort 0
}

// === Limits ===

#[test]
fun lifetime_winnings_past_u64_do_not_brick_the_miner() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let max = 18_446_744_073_709_551_615u128;
    glacier::set_won_for_testing(&mut m, max);
    strike_twice(&mut sc, &mut b, &mut m, 1);
    let (_, _, _, won) = glacier::miner_stats(&m);
    assert!(won == max + (2 * FEE as u128));
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test, expected_failure(abort_code = glacier::ESeedTooSmall)]
fun empty_seed_is_refused() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    seed(&mut b, 0, &mut sc);
    abort 0
}

#[test, expected_failure(abort_code = glacier::ERowOutOfOrder)]
fun rows_must_be_carved_top_to_bottom() {
    let mut sc = ts::begin(ADMIN);
    glacier::init_for_testing(sc.ctx());
    sc.next_tx(ADMIN);
    let cap = sc.take_from_sender<AdminCap>();
    glacier::create_glacier<GOLD>(&cap, 4, 3, FEE, sc.ctx());
    sc.next_tx(ADMIN);
    let mut g = sc.take_shared<Glacier<GOLD>>();
    glacier::carve_row(&cap, &mut g, 1, sc.ctx());
    abort 0
}

#[test, expected_failure(abort_code = glacier::ERowOutOfOrder)]
fun row_cannot_be_carved_twice() {
    let (mut sc, _) = setup();
    as_admin!(&mut sc, |cap, g| {
        let mut ctx = tx_context::dummy();
        glacier::carve_row(cap, g, 0, &mut ctx);
    });
    abort 0
}

#[test, expected_failure(abort_code = glacier::EWrongGlacier)]
fun block_from_another_glacier_is_refused() {
    let (mut sc, ids) = setup();
    sc.next_tx(ADMIN);
    let cap = sc.take_from_sender<AdminCap>();
    glacier::create_glacier<ICE>(&cap, 1, 1, 1, sc.ctx());
    sc.return_to_sender(cap);
    sc.next_tx(PLAYER);
    // the most recent glacier is the new one, with a fee of 1
    let other = sc.take_shared<Glacier<ICE>>();
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let cheap = coin::mint_for_testing<ICE>(1, sc.ctx());
    glacier::strike_with_roll(&other, &mut b, &mut m, cheap, 0, 1, sc.ctx());
    abort 0
}

// === Bigger blasts, through the real entry functions and real randomness ===

fun make_random(sc: &mut Scenario) {
    sc.next_tx(@0x0);
    random::create_for_testing(sc.ctx());
    sc.next_tx(@0x0);
    let mut rs = sc.take_shared<Random>();
    random::update_randomness_state_for_testing(
        &mut rs,
        0,
        x"1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F",
        sc.ctx(),
    );
    ts::return_shared(rs);
}

/// Every neighbour has 2 HP, so each one resolves: broken with its pot paid out, or refrozen with its pot kept.
fun check_resolved(b: &IceBlock<ICE>, pot: u64): u64 {
    if (glacier::is_broken(b)) { assert!(glacier::pot(b) == 0); pot } else {
        assert!(glacier::refreezes(b) == 1 && glacier::pot(b) == pot);
        0
    }
}

#[test]
fun blast3_resolves_three_neighbours_of_an_edge() {
    let (mut sc, ids) = setup();
    make_random(&mut sc);
    sc.next_tx(PLAYER);
    let g = sc.take_shared<Glacier<ICE>>();
    let rs = sc.take_shared<Random>();
    let clk = clock::create_for_testing(sc.ctx());
    let mut m = sc.take_from_sender<Miner>();
    // (1, 0) on the top edge touches (0, 0), (2, 0) and (1, 1)
    let charge = glacier::new_charge_for_testing(&g, 1, 0, sc.ctx());
    let mut a = sc.take_shared_by_id<IceBlock<ICE>>(ids[0]);
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[2]);
    let mut c = sc.take_shared_by_id<IceBlock<ICE>>(ids[5]);
    glacier::seed(&g, &mut a, coin::mint_for_testing(1_000, sc.ctx()));
    glacier::seed(&g, &mut b, coin::mint_for_testing(2_000, sc.ctx()));
    glacier::seed(&g, &mut c, coin::mint_for_testing(3_000, sc.ctx()));
    glacier::blast3(&g, charge, &mut a, &mut b, &mut c, &mut m, &rs, &clk, sc.ctx());
    let paid = check_resolved(&a, 1_000) + check_resolved(&b, 2_000) + check_resolved(&c, 3_000);
    let (strikes, _, _, won) = glacier::miner_stats(&m);
    assert!(strikes == 3 && won == (paid as u128));
    clk.destroy_for_testing();
    sc.return_to_sender(m);
    ts::return_shared(a);
    ts::return_shared(b);
    ts::return_shared(c);
    ts::return_shared(rs);
    ts::return_shared(g);
    sc.end();
}

#[test]
fun blast4_resolves_every_side_and_skips_a_hole() {
    let (mut sc, ids) = setup();
    make_random(&mut sc);
    sc.next_tx(PLAYER);
    let mut a = sc.take_shared_by_id<IceBlock<ICE>>(ids[1]);
    let mut m = sc.take_from_sender<Miner>();
    strike_twice(&mut sc, &mut a, &mut m, 1);
    assert!(glacier::is_broken(&a));
    sc.next_tx(PLAYER);
    let g = sc.take_shared<Glacier<ICE>>();
    let rs = sc.take_shared<Random>();
    let clk = clock::create_for_testing(sc.ctx());
    // (1, 1) touches (1, 0), (2, 1), (1, 2) and (0, 1); (1, 0) is already a hole
    let charge = glacier::new_charge_for_testing(&g, 1, 1, sc.ctx());
    let mut b = sc.take_shared_by_id<IceBlock<ICE>>(ids[6]);
    let mut c = sc.take_shared_by_id<IceBlock<ICE>>(ids[9]);
    let mut d = sc.take_shared_by_id<IceBlock<ICE>>(ids[4]);
    glacier::seed(&g, &mut b, coin::mint_for_testing(1_000, sc.ctx()));
    glacier::seed(&g, &mut c, coin::mint_for_testing(2_000, sc.ctx()));
    glacier::seed(&g, &mut d, coin::mint_for_testing(4_000, sc.ctx()));
    glacier::blast4(&g, charge, &mut a, &mut b, &mut c, &mut d, &mut m, &rs, &clk, sc.ctx());
    let paid = check_resolved(&b, 1_000) + check_resolved(&c, 2_000) + check_resolved(&d, 4_000);
    let (strikes, _, _, won) = glacier::miner_stats(&m);
    assert!(strikes == 2 + 3 && won == (2 * FEE + paid as u128));
    clk.destroy_for_testing();
    sc.return_to_sender(m);
    ts::return_shared(a);
    ts::return_shared(b);
    ts::return_shared(c);
    ts::return_shared(d);
    ts::return_shared(rs);
    ts::return_shared(g);
    sc.end();
}
