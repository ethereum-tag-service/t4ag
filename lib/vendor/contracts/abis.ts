/**
 * Vendored from https://github.com/ethereum-tag-service/ets
 *   source: packages/contracts/src/abis.ts
 *   commit: 286be695f2866fb59feb3b0e9156c0a1f0b5e1f4
 * Changes: trimmed to the contracts t4.ag reads or writes (ETSAccessControls,
 * ETSToken, ETSChannel); removed `getContractABI`. The JSON files in
 * ./abi-data/ are unmodified copies of packages/contracts/src/abi-data/ at the
 * same commit.
 */

import ETSAccessControlsABI_JSON from "./abi-data/ETSAccessControls.abi.json";
import ETSChannelABI_JSON from "./abi-data/ETSChannel.abi.json";
import ETSTokenABI_JSON from "./abi-data/ETSToken.abi.json";

export const ETSAccessControlsABI = ETSAccessControlsABI_JSON;
export const ETSTokenABI = ETSTokenABI_JSON;
export const ETSChannelABI = ETSChannelABI_JSON;
