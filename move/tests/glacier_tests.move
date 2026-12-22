#[test_only]
#[allow(deprecated_usage)]
module thaw::glacier_tests;

use sui::clock::{Self, Clock};
use sui::coin;
use sui::random::{Self, Random};
use sui::test_scenario::{Self as ts, Scenario};
use thaw::glacier::{Self, AdminCap, Glacier, IceBlock, Miner, Charge};
use thaw::tlofi::TLOFI;

const ADMIN: address = @0xA;
const PLAYER: address = @0xB;
const FEE: u64 = 1_000;

fun setup(): (Scenario, vector<ID>) {
    let mut sc = ts::begin(ADMIN);
    glacier::init_for_testing(sc.ctx());
    sc.next_tx(ADMIN);
    {
        let cap = sc.take_from_sender<AdminCap>();
        glacier::create_glacier(&cap, 4, 3, FEE, sc.ctx());
        sc.return_to_sender(cap);
    };
    sc.next_tx(ADMIN);
    let ids;
    {
        let cap = sc.take_from_sender<AdminCap>();
        let mut g = sc.take_shared<Glacier>();
        glacier::carve_row(&cap, &mut g, 0, sc.ctx());
        glacier::carve_row(&cap, &mut g, 1, sc.ctx());
        glacier::carve_row(&cap, &mut g, 2, sc.ctx());
        ids = *glacier::blocks(&g);
        ts::return_shared(g);
        sc.return_to_sender(cap);
    };
    sc.next_tx(PLAYER);
    {
        let g = sc.take_shared<Glacier>();
        let m = glacier::new_miner(&g, sc.ctx());
        transfer::public_transfer(m, PLAYER);
        ts::return_shared(g);
    };
    (sc, ids)
}

fun fee(sc: &mut Scenario): coin::Coin<TLOFI> { coin::mint_for_testing<TLOFI>(FEE, sc.ctx()) }

#[test]
fun carve_makes_every_block_with_depth_hp() {
    let (mut sc, ids) = setup();
    assert!(ids.length() == 12);
    sc.next_tx(PLAYER);
    let top = sc.take_shared_by_id<IceBlock>(ids[0]);
    let deep = sc.take_shared_by_id<IceBlock>(ids[11]);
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
        let mut b = sc.take_shared_by_id<IceBlock>(ids[0]);
        glacier::seed(&mut b, coin::mint_for_testing<TLOFI>(50_000, sc.ctx()));
        let mut m = sc.take_from_sender<Miner>();
        let f1 = fee(&mut sc);
        glacier::strike_with_roll(&mut b, &mut m, f1, 99, 1, sc.ctx());
        assert!(glacier::hp(&b) == 1);
        assert!(glacier::pot(&b) == 50_000 + FEE);
        let f2 = fee(&mut sc);
        glacier::strike_with_roll(&mut b, &mut m, f2, 10, 2, sc.ctx());
        assert!(glacier::is_broken(&b));
        assert!(glacier::pot(&b) == 0);
        let (strikes, breaks, jackpots, won) = glacier::miner_stats(&m);
        assert!(strikes == 2 && breaks == 1 && jackpots == 1 && won == 50_000 + 2 * FEE);
        sc.return_to_sender(m);
        ts::return_shared(b);
    };
    sc.next_tx(PLAYER);
    {
        let won = sc.take_from_sender<coin::Coin<TLOFI>>();
        assert!(won.value() == 50_000 + 2 * FEE);
        sc.return_to_sender(won);
    };
    sc.end();
}

#[test]
fun refreeze_heals_block_keeps_pot_and_freezes_miner() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock>(ids[1]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f1, 0, 1_000, sc.ctx());
    let f2 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f2, 60, 1_000, sc.ctx());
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
    let mut b = sc.take_shared_by_id<IceBlock>(ids[1]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f1, 0, 1_000, sc.ctx());
    let f2 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f2, 60, 1_000, sc.ctx());
    let f3 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f3, 0, 20_999, sc.ctx());
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test]
fun thawed_miner_can_strike_again() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock>(ids[1]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f1, 0, 1_000, sc.ctx());
    let f2 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f2, 60, 1_000, sc.ctx());
    let f3 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f3, 0, 21_000, sc.ctx());
    assert!(glacier::hp(&b) == 1);
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test, expected_failure(abort_code = thaw::glacier::EWrongFee)]
fun wrong_fee_aborts() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let cheap = coin::mint_for_testing<TLOFI>(FEE - 1, sc.ctx());
    glacier::strike_with_roll(&mut b, &mut m, cheap, 0, 1, sc.ctx());
    sc.return_to_sender(m);
    ts::return_shared(b);
    sc.end();
}

#[test, expected_failure(abort_code = thaw::glacier::EAlreadyBroken)]
fun broken_block_cannot_be_struck() {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut b = sc.take_shared_by_id<IceBlock>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    let f1 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f1, 0, 1, sc.ctx());
    let f2 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f2, 0, 1, sc.ctx());
    let f3 = fee(&mut sc);
    glacier::strike_with_roll(&mut b, &mut m, f3, 0, 1, sc.ctx());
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
        let mut center = sc.take_shared_by_id<IceBlock>(ids[1]);
        let mut left = sc.take_shared_by_id<IceBlock>(ids[0]);
        let mut right = sc.take_shared_by_id<IceBlock>(ids[2]);
        glacier::seed(&mut left, coin::mint_for_testing<TLOFI>(7_000, sc.ctx()));
        glacier::seed(&mut right, coin::mint_for_testing<TLOFI>(9_000, sc.ctx()));
        let mut m = sc.take_from_sender<Miner>();
        let f1 = fee(&mut sc);
        glacier::strike_with_roll(&mut center, &mut m, f1, 0, 1, sc.ctx());
        let f2 = fee(&mut sc);
        glacier::strike_with_roll(&mut center, &mut m, f2, 90, 1, sc.ctx());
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
        let mut left = sc.take_shared_by_id<IceBlock>(ids[0]);
        let mut right = sc.take_shared_by_id<IceBlock>(ids[2]);
        let mut m = sc.take_from_sender<Miner>();
        glacier::blast2_with_rolls(charge, &mut left, &mut right, &mut m, 10, 20, 2, sc.ctx());
        assert!(glacier::is_broken(&left) && glacier::is_broken(&right));
        let (_, breaks, jackpots, won) = glacier::miner_stats(&m);
        assert!(breaks == 3 && jackpots == 2 && won == 2 * FEE + 7_000 + 9_000);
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
        let mut center = sc.take_shared_by_id<IceBlock>(ids[1]);
        let mut m = sc.take_from_sender<Miner>();
        let f1 = fee(&mut sc);
        glacier::strike_with_roll(&mut center, &mut m, f1, 0, 1, sc.ctx());
        let f2 = fee(&mut sc);
        glacier::strike_with_roll(&mut center, &mut m, f2, 90, 1, sc.ctx());
        sc.return_to_sender(m);
        ts::return_shared(center);
    };
    sc.next_tx(PLAYER);
    let charge = sc.take_from_sender<Charge>();
    let mut near = sc.take_shared_by_id<IceBlock>(ids[0]);
    let mut far = sc.take_shared_by_id<IceBlock>(ids[3]);
    let mut m = sc.take_from_sender<Miner>();
    glacier::blast2_with_rolls(charge, &mut near, &mut far, &mut m, 10, 10, 2, sc.ctx());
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
        let mut b = sc.take_shared_by_id<IceBlock>(ids[4]);
        glacier::seed(&mut b, coin::mint_for_testing<TLOFI>(5_000, sc.ctx()));
        let mut m = sc.take_from_sender<Miner>();
        let mut paid = 0;
        let mut t = 0u64;
        while (!glacier::is_broken(&b) && t < 40) {
            clk.increment_for_testing(30_000);
            let f = fee(&mut sc);
            glacier::strike_random_for_testing(&mut b, &mut m, f, &rs, &clk, sc.ctx());
            paid = paid + FEE;
            t = t + 1;
        };
        assert!(glacier::is_broken(&b));
        let (_, _, _, won) = glacier::miner_stats(&m);
        assert!(won == 5_000 + paid);
        clock::destroy_for_testing(clk);
        sc.return_to_sender(m);
        ts::return_shared(b);
        ts::return_shared(rs);
    };
    sc.end();
}

/// Break block 0 with a jackpot at `base + broke_at`, then try to regrow it at `base + regrow_at`
/// paying `pay`. `base` is wherever the test clock starts. Returns the clock and base for more play.
fun break_then_regrow(broke_at: u64, regrow_at: u64, pay: u64): (Scenario, IceBlock, Clock, u64) {
    let (mut sc, ids) = setup();
    sc.next_tx(PLAYER);
    let mut clk = clock::create_for_testing(sc.ctx());
    let base = clk.timestamp_ms();
    let mut b = sc.take_shared_by_id<IceBlock>(ids[0]);
    let mut m = sc.take_from_sender<Miner>();
    strike_twice(&mut sc, &mut b, &mut m, base + broke_at);
    assert!(glacier::is_broken(&b) && glacier::pot(&b) == 0);
    sc.return_to_sender(m);
    clk.increment_for_testing(regrow_at);
    let snow = coin::mint_for_testing<TLOFI>(pay, sc.ctx());
    glacier::regrow_for_testing(&mut b, snow, &clk, sc.ctx());
    (sc, b, clk, base)
}

/// Two jackpot-roll strikes: enough to break a top-row block.
fun strike_twice(sc: &mut Scenario, b: &mut IceBlock, m: &mut Miner, now: u64) {
    let f1 = fee(sc);
    glacier::strike_with_roll(b, m, f1, 0, now, sc.ctx());
    let f2 = fee(sc);
    glacier::strike_with_roll(b, m, f2, 0, now, sc.ctx());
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
    let mut b = sc.take_shared_by_id<IceBlock>(id);
    let mut m = sc.take_from_sender<Miner>();
    strike_twice(&mut sc, &mut b, &mut m, base + 70_000);
    let (_, breaks, _, won) = glacier::miner_stats(&m);
    // two fees from the first life, then the snow fee plus two more strikes from the second
    assert!(breaks == 2 && won == 5 * FEE);
    sc.return_to_sender(m);
    clk.increment_for_testing(70_000);
    let snow = fee(&mut sc);
    glacier::regrow_for_testing(&mut b, snow, &clk, sc.ctx());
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
    let mut b = sc.take_shared_by_id<IceBlock>(ids[0]);
    let clk = clock::create_for_testing(sc.ctx());
    let snow = fee(&mut sc);
    glacier::regrow_for_testing(&mut b, snow, &clk, sc.ctx());
    abort 0
}
