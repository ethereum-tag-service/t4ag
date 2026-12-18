/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/abis.ts
 *   commit: 5b8fb91a4d62d3946df9e6866904ecbbb3a5fd7b
 * Changes: trimmed to the contracts t4.ag reads or writes (ETSAccessControls,
 * ETSToken, ETSChannel) and the ones ./tag-coin-mint/ imports (ETSCore,
 * ClankerV5Launcher, IClankerV5Factory); removed the module comment and
 * `getContractABI`. The JSON files in ./abi-data/ are unmodified copies of
 * packages/contracts/src/abi-data/ at the same commit.
 */

import ClankerV5LauncherABI_JSON from "./abi-data/ClankerV5Launcher.abi.json";
import ETSCoreABI_JSON from "./abi-data/ETS.abi.json";
import ETSAccessControlsABI_JSON from "./abi-data/ETSAccessControls.abi.json";
import ETSChannelABI_JSON from "./abi-data/ETSChannel.abi.json";
import ETSTokenABI_JSON from "./abi-data/ETSToken.abi.json";
import IClankerV5FactoryABI_JSON from "./abi-data/IClankerV5Factory.abi.json";

export const ETSAccessControlsABI = ETSAccessControlsABI_JSON;
export const ETSTokenABI = ETSTokenABI_JSON;
export const ETSCoreABI = ETSCoreABI_JSON;
export const ETSChannelABI = ETSChannelABI_JSON;
export const ClankerV5LauncherABI = ClankerV5LauncherABI_JSON;
export const IClankerV5FactoryABI = IClankerV5FactoryABI_JSON;
