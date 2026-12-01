import { existsSync } from "node:fs";
import { resolve } from "node:path";
import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig, overrideTask } from "hardhat/config";

export default defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],
  tasks: [
    overrideTask(["ignition", "deploy"])
      .setInlineAction(async (args, hre, runSuper) => {
        const ignition = hre.config.paths.ignition;
        const modules = resolve(ignition, "modules");
        if (hre.globalOptions.network !== "localhost" || typeof args.modulePath !== "string" ||
            resolve(args.modulePath) !== resolve(modules, "VehicleRegistry.ts")) {
          return runSuper(args);
        }
        const defaults = resolve(ignition, "VehicleRegistryModule.config.json");
        return runSuper({
          ...args,
          modulePath: resolve(modules, "LocalVehicleRegistry.ts"),
          parameters: args.parameters ?? (existsSync(defaults) ? defaults : "{}"),
        });
      })
      .build(),
  ],
  solidity: {
    profiles: {
      default: {
        version: "0.8.39",
      },
      production: {
        version: "0.8.39",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
    ownershipNode: { type: "edr-simulated", chainType: "l1", chainId: 31338 },
    ownershipLocal: { type: "http", chainType: "l1", chainId: 31338, url: "http://127.0.0.1:8547", accounts: "remote" },
    reviewLocal: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8546",
      chainId: 31337,
      accounts: "remote",
    },
    localhost: {
        type: "http",
        chainType: "l1",
        url: "http://127.0.0.1:8545",
        chainId: 31337,
        accounts: "remote"
    }
  },
});
