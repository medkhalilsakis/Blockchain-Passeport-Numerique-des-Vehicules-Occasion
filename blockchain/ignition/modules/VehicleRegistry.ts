
import { buildModule } from
    "@nomicfoundation/hardhat-ignition/modules";

export default buildModule(
    "VehicleRegistryModule",
    (m) => {

        const registry = m.contract("VehicleRegistry");

        return {
            registry
        };

    }
);
