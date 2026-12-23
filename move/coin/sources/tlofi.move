/// tLOFI: the testnet stand-in for $LOFI that THAW is played with.
/// The live tLOFI was published inside the first THAW package and is still the coin in use.
/// The glacier takes any coin type, so this module is only needed to start a fresh deployment.
/// Anyone can claim a fixed amount from the shared faucet. It has no value.
#[allow(lint(self_transfer))]
module thaw_coin::tlofi;

use sui::coin::{Self, Coin, TreasuryCap};

public struct TLOFI has drop {}

/// Shared faucet that owns the mint cap.
public struct Faucet has key {
    id: UID,
    cap: TreasuryCap<TLOFI>,
    per_claim: u64,
}

/// 9 decimals, like LOFI. One claim = 100,000 tLOFI.
const PER_CLAIM: u64 = 100_000_000_000_000;

#[allow(deprecated_usage)]
fun init(witness: TLOFI, ctx: &mut TxContext) {
    let (cap, meta) = coin::create_currency(
        witness,
        9,
        b"tLOFI",
        b"Test LOFI",
        b"Testnet stand-in for LOFI, used to play THAW. No value.",
        option::none(),
        ctx,
    );
    transfer::public_freeze_object(meta);
    transfer::share_object(Faucet { id: object::new(ctx), cap, per_claim: PER_CLAIM });
}

/// Mint one claim of tLOFI to the caller.
public fun claim(faucet: &mut Faucet, ctx: &mut TxContext): Coin<TLOFI> {
    coin::mint(&mut faucet.cap, faucet.per_claim, ctx)
}

entry fun claim_to_sender(faucet: &mut Faucet, ctx: &mut TxContext) {
    let c = claim(faucet, ctx);
    transfer::public_transfer(c, ctx.sender());
}

public fun per_claim(faucet: &Faucet): u64 { faucet.per_claim }

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) {
    init(TLOFI {}, ctx)
}
