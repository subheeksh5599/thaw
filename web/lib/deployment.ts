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

/** Pays players' gas on the website. Kept nearly empty on purpose: the keeper tops it up a little at a time. */
export const SPONSOR_ADDRESS = env('NEXT_PUBLIC_THAW_SPONSOR') ?? '0xd35efa6ba3ab644db9f3481d8215799e706e5caabf49cd995285caae33aa0282';
/** The keeper's wallet: AI miners' gas, pot refills and sponsor top-ups. It owns no contract rights. */
export const BANK_ADDRESS = env('NEXT_PUBLIC_THAW_BANK') ?? '0x572ffde472307ddb82e9babccace33b0b5fd74074192dedfe02688ca6f938ead';

export const COIN_TYPE = `${TYPES_PACKAGE_ID}::tlofi::TLOFI`;
export const MINER_TYPE = `${TYPES_PACKAGE_ID}::glacier::Miner`;
export const CHARGE_TYPE = `${TYPES_PACKAGE_ID}::glacier::Charge`;
export const GRAPHQL_URL = env('NEXT_PUBLIC_SUI_GRAPHQL') ?? 'https://graphql.testnet.sui.io/graphql';
export const DECIMALS = 9;
export const EXPLORER = 'https://suiscan.xyz/testnet';
