// Deployed THAW objects on Sui testnet. Values can be overridden with NEXT_PUBLIC_* env vars.
const env = (k: string) => (typeof process !== 'undefined' ? process.env[k] : undefined);

export const NETWORK = 'testnet' as const;
export const GRPC_URL = env('NEXT_PUBLIC_SUI_GRPC') ?? 'https://fullnode.testnet.sui.io:443';

/** Latest version of the package. Every call targets this one. */
export const PACKAGE_ID =
  env('NEXT_PUBLIC_THAW_PACKAGE') ?? '0xf3dc728da7ea150deb0a5d9bb8c037d27b2a8e2985395530ce8d14ed8e376ef5';
/** First version. Sui keeps a type's identity on the package that defined it, across upgrades. */
export const TYPES_PACKAGE_ID =
  env('NEXT_PUBLIC_THAW_TYPES_PACKAGE') ?? '0xdd75842892058bb2a1820634e8c4ceaf9342f13a3490a7b564f9ed65a61f07f1';
export const GLACIER_ID =
  env('NEXT_PUBLIC_THAW_GLACIER') ?? '0x359cb38c32ff1a04ee427fbf61581d485729c0f11502b940519d96744c402731';
export const FAUCET_ID =
  env('NEXT_PUBLIC_THAW_FAUCET') ?? '0xbc3054f006ce29941243d8f88682b50cfd95539375e2e6b464c44f51f4d1ced5';

export const COIN_TYPE = `${TYPES_PACKAGE_ID}::tlofi::TLOFI`;
export const MINER_TYPE = `${TYPES_PACKAGE_ID}::glacier::Miner`;
export const CHARGE_TYPE = `${TYPES_PACKAGE_ID}::glacier::Charge`;
export const DECIMALS = 9;
export const EXPLORER = 'https://suiscan.xyz/testnet';
