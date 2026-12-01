import { readFileSync } from 'node:fs';
import { expect } from 'chai';
import hre from 'hardhat';
const { ethers, networkHelpers } = await hre.network.create();

describe('VehicleRegistry', function () {
  const id = ethers.id('vehicle'),
    plate = ethers.id('salted plate'),
    proof = ethers.id('invoice');
  async function fixture() {
    const [admin, garage, owner, other] = await ethers.getSigners();
    const registry = await ethers.deployContract('VehicleRegistry', [ethers.ZeroAddress, []]);
    await registry.registerVehicle(id, plate, owner.address);
    await registry.authorizeGarage(garage.address);
    return { registry, admin, garage, owner, other };
  }
  const types = {
    MaintenanceDecision: [
      ['vehicleId', 'bytes32'],
      ['recordIndex', 'uint256'],
      ['mileage', 'uint256'],
      ['garage', 'address'],
      ['maintenanceType', 'uint8'],
      ['detailsHash', 'bytes32'],
      ['decision', 'uint8'],
      ['reasonHash', 'bytes32'],
      ['nonce', 'uint256'],
      ['deadline', 'uint256'],
    ].map(([name, type]) => ({ name, type })),
  };
  it('assigns the owner during admin registration and lets a garage immediately submit a declaration', async function () {
    const { registry, garage, owner } = await networkHelpers.loadFixture(fixture);
    const nextId = ethers.id('next vehicle');
    const nextPlate = ethers.id('another plate');
    await expect(registry.connect(garage).registerVehicle(nextId, nextPlate, owner.address)).to.revert(ethers);
    await expect(registry.registerVehicle(nextId, nextPlate, ethers.ZeroAddress)).to.be.revertedWith('Invalid owner');
    await expect(registry.registerVehicle(nextId, nextPlate, owner.address)).to.emit(registry, 'OwnershipAssigned');
    const state = await registry.ownershipInfo(nextId);
    expect(state.owner).to.equal(owner.address);
    expect(state.pendingOwner).to.equal(ethers.ZeroAddress);
    expect(state.ownershipAccepted).to.equal(true);
    await expect(registry.connect(garage).submitMaintenance(nextId, 100, 1, proof)).to.emit(registry, 'MaintenanceSubmitted');
    await registry.revokeGarage(garage.address);
    await expect(registry.connect(garage).submitMaintenance(id, 100, 1, proof)).to.be.revertedWith('Garage not authorized');
  });
  async function pending() {
    const f = await fixture();
    await f.registry.setRelayer(f.other.address, true);
    await f.registry.connect(f.garage).submitMaintenance(id, 100, 1, proof);
    const domain = {
      name: 'AutoTrust',
      version: '1',
      chainId: 31337,
      verifyingContract: await f.registry.getAddress(),
    };
    const value = {
      vehicleId: id,
      recordIndex: 0,
      mileage: 100,
      garage: f.garage.address,
      maintenanceType: 1,
      detailsHash: proof,
      decision: 1,
      reasonHash: ethers.ZeroHash,
      nonce: 0,
      deadline: (await networkHelpers.time.latest()) + 900,
    };
    return { ...f, domain, value, relay: f.registry.connect(f.other) };
  }
  it('verifies the assigned owner’s decision signature without charging that owner gas', async function () {
    const { registry, owner, domain, value, relay, other, garage } = await networkHelpers.loadFixture(pending);
    expect(await registry.vehicleOwners(id)).to.equal(owner.address);
    const balance = await ethers.provider.getBalance(owner.address);
    const signature = await owner.signTypedData(domain, types, value);
    await expect(relay.approveMaintenanceBySig(value, signature)).to.emit(registry, 'MaintenanceApproved');
    expect((await registry.getMaintenanceRecord(id, 0)).decisionBy).to.equal(owner.address);
    expect(await ethers.provider.getBalance(owner.address)).to.equal(balance);
    expect(await registry.decisionNonces(id, 0)).to.equal(1);
    await expect(relay.approveMaintenanceBySig(value, signature)).to.revert(ethers);
    expect((await registry.getVehicleInfo(id)).lastMileage).to.equal(100);
    await expect(registry.connect(garage).submitMaintenance(id, 99, 1, proof)).to.revert(ethers);
    await registry.connect(garage).submitMaintenance(id, 120, 1, proof);
    const rejected = { ...value, recordIndex: 1, mileage: 120, decision: 2, reasonHash: ethers.id('reason') };
    await expect(
      relay.rejectMaintenanceBySig(rejected, await owner.signTypedData(domain, types, rejected)),
    ).to.emit(registry, 'MaintenanceRejected');
    expect((await registry.getVehicleInfo(id)).lastMileage).to.equal(100);
    expect((await registry.getMaintenanceRecord(id, 1)).decisionReasonHash).to.equal(rejected.reasonHash);

  });
  it('binds the owner, domain, declaration, decision, nonce, relayer and deadlines', async function () {
    const { registry, owner, garage, admin, other, domain, value, relay } =
      await networkHelpers.loadFixture(pending);
    const sig = await owner.signTypedData(domain, types, value);
    await expect(registry.connect(owner).approveMaintenanceBySig(value, sig)).to.revert(ethers);
    await expect(registry.connect(garage).setRelayer(garage.address, true)).to.revert(ethers);
    for (const signer of [garage, admin, other])
      await expect(
        relay.approveMaintenanceBySig(value, await signer.signTypedData(domain, types, value)),
      ).to.revert(ethers);
    for (const change of [
      { name: 'Other' },
      { version: '2' },
      { chainId: 1 },
      { verifyingContract: other.address },
    ])
      await expect(
        relay.approveMaintenanceBySig(value, await owner.signTypedData({ ...domain, ...change }, types, value)),
      ).to.revert(ethers);
    for (const change of [
      { vehicleId: proof },
      { recordIndex: 1 },
      { mileage: 110 },
      { garage: other.address },
      { maintenanceType: 2 },
      { detailsHash: id },
      { decision: 2 },
      { reasonHash: proof },
      { nonce: 1 },
      { deadline: 1 },
    ]) {
      const altered = { ...value, ...change };
      await expect(
        relay.approveMaintenanceBySig(altered, await owner.signTypedData(domain, types, altered)),
      ).to.revert(ethers);
    }
    await expect(relay.approveMaintenanceBySig({ ...value, deadline: value.deadline + 1 }, sig)).to.revert(
      ethers,
    );
    await expect(relay.rejectMaintenanceBySig(value, sig)).to.revert(ethers);
    await expect(registry.connect(other).expireMaintenance(id, 0)).to.revert(ethers);
    const late = { ...value, deadline: value.deadline + 10 * 86400 };
    await networkHelpers.time.increase(7 * 86400);
    await expect(relay.approveMaintenanceBySig(late, await owner.signTypedData(domain, types, late))).to.revert(
      ethers,
    );
    await registry.expireMaintenance(id, 0);
    expect((await registry.getMaintenanceRecord(id, 0)).status).to.equal(3);
    expect((await registry.getVehicleInfo(id)).lastMileage).to.equal(0);
  });
  it('retains final owner decisions on adoption and blocks adoption while a declaration is open', async function () {
    const { registry, owner, domain, value, relay, garage, other } = await networkHelpers.loadFixture(pending);
    const next = await ethers.deployContract('VehicleRegistry', [
      await registry.getAddress(),
      [garage.address],
    ]);
    await expect(next.assignVehicleOwner(id, owner.address)).to.be.revertedWith('Unresolved source workflow');
    const signed = await owner.signTypedData(domain, types, value);
    await relay.approveMaintenanceBySig(value, signed);
    await expect(next.assignVehicleOwner(id, other.address)).to.be.revertedWith('Source owner mismatch');
    await next.assignVehicleOwner(id, owner.address);
    expect(await next.getMaintenanceRecord(id, 0)).to.deep.equal(await registry.getMaintenanceRecord(id, 0));
    expect((await next.ownershipInfo(id)).approvedCount).to.equal(1);
  });
  it('preserves the v2 mileage and history without claiming an owner approved it', async function () {
    const [admin, garage, owner] = await ethers.getSigners();
    const journal = readFileSync(
      new URL('../ignition/deployments/plates-31337-v2/journal.jsonl', import.meta.url),
      'utf8',
    )
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const init = journal.find((row) => row.type === 'DEPLOYMENT_EXECUTION_STATE_INITIALIZE');
    const creation = journal.find((row) => row.type === 'NETWORK_INTERACTION_REQUEST').networkInteraction.data;
    const constructor = ethers.AbiCoder.defaultAbiCoder()
      .encode(['address', 'address[]'], init.constructorArgs)
      .slice(2);
    expect(creation.endsWith(constructor)).to.equal(true);
    const previous = await new ethers.ContractFactory(
      [
        'constructor(address,address[])',
        'function registerVehicle(bytes32,bytes32)',
        'function authorizeGarage(address)',
        'function addMaintenance(bytes32,uint256,uint8,bytes32)',
      ],
      creation.slice(0, -constructor.length),
      admin,
    ).deploy(ethers.ZeroAddress, []);
    await previous.waitForDeployment();
    await previous.getFunction('registerVehicle')(id, plate);
    await previous.getFunction('authorizeGarage')(garage.address);
    await previous.connect(garage).getFunction('addMaintenance')(id, 12500, 1, proof);
    const next = await ethers.deployContract('VehicleRegistry', [
      await previous.getAddress(),
      [garage.address],
    ]);
    await next.assignVehicleOwner(id, owner.address);
    const record = await next.getMaintenanceRecord(id, 0);
    expect([record.mileage, record.garage, record.status, record.decisionBy]).to.deep.equal([
      12500n,
      garage.address,
      4n,
      ethers.ZeroAddress,
    ]);
    expect((await next.ownershipInfo(id)).approvedCount).to.equal(0);
    expect((await next.getVehicleInfo(id)).lastMileage).to.equal(12500);
    await previous.connect(garage).getFunction('addMaintenance')(id, 13000, 1, proof);
    expect(await next.getMaintenanceCount(id)).to.equal(1);
    expect(await next.vehicleOwners(id)).to.equal(owner.address);
    await next.connect(garage).submitMaintenance(id, 13500, 1, proof);
    expect((await next.getMaintenanceRecord(id, 1)).status).to.equal(0);
  });
});
