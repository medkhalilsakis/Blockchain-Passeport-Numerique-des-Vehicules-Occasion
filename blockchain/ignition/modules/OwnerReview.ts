import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import VehicleRegistry from "./VehicleRegistry.js";

export function buildOwnerReview(relayerAddress?: string) {
  return buildModule("OwnerReview", (m) => {
    const { registry } = m.useModule(VehicleRegistry);
    m.call(registry, "setRelayer", [relayerAddress ?? m.getParameter("relayer"), true]);
    return { registry };
  });
}

export default buildOwnerReview();
