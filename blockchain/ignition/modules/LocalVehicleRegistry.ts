import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { getAddress, isAddress, ZeroAddress } from "ethers";
import { buildOwnerReview } from "./OwnerReview.js";
import VehicleRegistry from "./VehicleRegistry.js";

const backendEnv = new URL("../../../backend/.env", import.meta.url);
const relayer = (process.env.RELAYER_ADDRESS ?? (existsSync(backendEnv)
  ? parseEnv(readFileSync(backendEnv, "utf8")).RELAYER_ADDRESS
  : undefined))?.trim();

if (relayer && (!isAddress(relayer) || relayer === ZeroAddress)) {
  throw new Error("RELAYER_ADDRESS doit désigner un portefeuille Ethereum valide.");
}

export default relayer ? buildOwnerReview(getAddress(relayer)) : VehicleRegistry;
