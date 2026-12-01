
import { buildModule } from
    "@nomicfoundation/hardhat-ignition/modules";

export default buildModule(
    "VehicleRegistryOwnersModule",
    (m) => {

        const registry = m.contract("VehicleRegistry", [
            m.getParameter("previousRegistry", "0x0000000000000000000000000000000000000000"),
            m.getParameter("migratingGarages", []),
        ]);

        return {
            registry
        };

    }
);
