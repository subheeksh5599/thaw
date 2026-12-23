// Deployed THAW objects on Sui testnet. Values can be overridden with NEXT_PUBLIC_* env vars.
const env = (k: string) => (typeof process !== 'undefined' ? process.env[k] : undefined);

export const NETWORK = 'testnet' as const;
export const SITE_URL = env('NEXT_PUBLIC_SITE_URL') ?? 'https://thaw-tan.vercel.app';
/** Fullnodes in order of preference. When one fails, lib/rpc.ts moves on to the next. */
export const GRPC_URLS = (env('NEXT_PUBLIC_SUI_GRPC') ?? 'https://fullnode.testnet.sui.io:443,https://rpc-testnet.suiscan.xyz').split(',');
export const GRAPHQL_URL = env('NEXT_PUBLIC_SUI_GRAPHQL') ?? 'https://graphql.testnet.sui.io/graphql';

/** Latest version of the glacier package. Every play call targets this one. */
export const PACKAGE_ID = env('NEXT_PUBLIC_THAW_PACKAGE') ?? '0x0b2896de042d268253185fdbfdd7326d7df48477ee7330ae66fabf5fa848c9b6';
/** First version of the package. Sui keeps a type's identity on the package that defined it, across upgrades. */
export const TYPES_PACKAGE_ID = env('NEXT_PUBLIC_THAW_TYPES_PACKAGE') ?? '0x0b2896de042d268253185fdbfdd7326d7df48477ee7330ae66fabf5fa848c9b6';
export const GLACIER_ID = env('NEXT_PUBLIC_THAW_GLACIER') ?? '0x83d71f0b9c92f0b255077fe18f73225e27aa61166834965de6dd883506ecf594';
/** Which address holds which miner. */
export const REGISTRY_ID = env('NEXT_PUBLIC_THAW_REGISTRY') ?? '0xb48f139d1356e6a4d16bc6c4a1f4e8207ab3dcf82a4bf2fdaf349ecd801e1042';

// tLOFI is its own package: the glacier is generic over the coin it is played with.
export const COIN_PACKAGE_ID = env('NEXT_PUBLIC_THAW_COIN_PACKAGE') ?? '0xf3dc728da7ea150deb0a5d9bb8c037d27b2a8e2985395530ce8d14ed8e376ef5';
export const FAUCET_ID = env('NEXT_PUBLIC_THAW_FAUCET') ?? '0xbc3054f006ce29941243d8f88682b50cfd95539375e2e6b464c44f51f4d1ced5';
export const COIN_TYPE = env('NEXT_PUBLIC_THAW_COIN') ?? '0xdd75842892058bb2a1820634e8c4ceaf9342f13a3490a7b564f9ed65a61f07f1::tlofi::TLOFI';
export const DECIMALS = 9;

/** Pays players' gas on the website. Kept nearly empty on purpose: the keeper tops it up a little at a time. */
export const SPONSOR_ADDRESS = env('NEXT_PUBLIC_THAW_SPONSOR') ?? '0xd35efa6ba3ab644db9f3481d8215799e706e5caabf49cd995285caae33aa0282';
/** The keeper's wallet: AI miners' gas, pot refills and sponsor top-ups. It owns no contract rights. */
export const BANK_ADDRESS = env('NEXT_PUBLIC_THAW_BANK') ?? '0x572ffde472307ddb82e9babccace33b0b5fd74074192dedfe02688ca6f938ead';

export const MINER_TYPE = `${TYPES_PACKAGE_ID}::glacier::Miner`;
export const CHARGE_TYPE = `${TYPES_PACKAGE_ID}::glacier::Charge`;
export const EXPLORER = 'https://suiscan.xyz/testnet';
