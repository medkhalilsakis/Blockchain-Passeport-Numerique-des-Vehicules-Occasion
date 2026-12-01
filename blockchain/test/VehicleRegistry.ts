
import { expect } from "chai";
import hre from "hardhat";

// Connexion au réseau de test Hardhat
const { ethers, networkHelpers } = await hre.network.create();

describe("VehicleRegistry", function () {

    const commitment = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
        ["string", "bytes32"], ["230TUN2384", ethers.randomBytes(32)]
    ));

    it("rejects empty and reused commitments and non-admin registrations", async function () {
        const {registry, garageA, owner} = await networkHelpers.loadFixture(deployFixture);
        const second = ethers.id("second");
        await expect(registry.registerVehicle(second, ethers.ZeroHash, owner.address)).to.be.revertedWith("Invalid plate commitment");
        await expect(registry.registerVehicle(second, commitment, owner.address)).to.be.revertedWith("Plate commitment already used");
        await expect(registry.connect(garageA).registerVehicle(second, ethers.id("other"), owner.address)).to.be.revertedWith("Only admin can execute this function");
    });

    // Préparation des comptes et du contrat
    async function deployFixture() {

        const [admin, garageA, garageB, owner, otherOwner, buyer] =
            await ethers.getSigners();

        const registry =
            await ethers.deployContract("VehicleRegistry", [ethers.ZeroAddress, []]);

        // Identifiant fictif du véhicule
        const vehicleId = ethers.id("VEH-001");

        // Empreinte fictive d'un justificatif
        const detailsHash = ethers.id("INVOICE-001");

        // Enregistrement du véhicule par l'administrateur
        await registry.registerVehicle(vehicleId, commitment, owner.address);

        // Autorisation du Garage A
        await registry.authorizeGarage(garageA.address);
        await registry.connect(owner).authorizeGarageForVehicle(vehicleId, garageA.address);

        return {
            registry,
            admin, owner, otherOwner, buyer,
            garageA,
            garageB,
            vehicleId,
            detailsHash
        };
    }

    it("imports current garage authorizations and preserves the previous registry", async function () {
        const { registry, garageA, garageB, vehicleId, detailsHash } = await networkHelpers.loadFixture(deployFixture);
        await registry.connect(garageA).addMaintenance(vehicleId, 42000, 0, detailsHash);
        const previous = await registry.getAddress();
        const next = await ethers.deployContract("VehicleRegistry", [previous, [garageA.address]]);
        expect(await next.authorizedGarages(garageA.address)).to.equal(true);
        expect(await next.authorizedGarages(garageB.address)).to.equal(false);
        expect((await registry.getMaintenanceRecord(vehicleId, 0)).mileage).to.equal(42000n);
        await expect(ethers.deployContract("VehicleRegistry", [previous, [garageB.address]]))
            .to.be.revertedWith("Garage not authorized");
    });

    // ===================================
    it("binds vehicles to valid owners and separates owner, buyer and garage rights", async function () {
        const { registry, owner, buyer, otherOwner, vehicleId, garageA, garageB, detailsHash } = await networkHelpers.loadFixture(deployFixture);
        const second = ethers.id("B");
        await expect(registry.registerVehicle(second, second, ethers.ZeroAddress)).to.be.revertedWith("Invalid owner");
        await registry.registerVehicle(second, second, otherOwner.address);
        expect(await registry.getVehicleOwner(vehicleId)).to.equal(owner.address);
        expect(await registry.getOwnedVehicles(owner.address)).to.deep.equal([vehicleId]);
        for (const outsider of [buyer, otherOwner]) {
            await expect(registry.connect(outsider).authorizeGarageForVehicle(vehicleId, garageA.address)).to.be.revertedWith("Only vehicle owner");
        }
        await expect(registry.connect(owner).authorizeGarageForVehicle(vehicleId, garageB.address)).to.be.revertedWith("Garage not authorized");
        await expect(registry.connect(owner).addMaintenance(vehicleId, 1, 0, detailsHash)).to.be.revertedWith("Garage not authorized");
        await expect(registry.connect(garageA).addMaintenance(second, 1, 0, detailsHash)).to.be.revertedWith("Garage lacks vehicle permission");
    });

    it("isolates individual revocations and invalidates all permissions across reapproval", async function () {
        const { registry, owner, vehicleId, garageA, detailsHash } = await networkHelpers.loadFixture(deployFixture);
        const second = ethers.id("B");
        const garage = garageA.address;
        await registry.registerVehicle(second, second, owner.address);
        const permissions = registry.connect(owner);
        await expect(permissions.authorizeGarageForVehicle(second, garage)).to.emit(registry, "VehicleGarageAuthorized").withArgs(second, garage);
        const worker = registry.connect(garageA);
        await worker.addMaintenance(vehicleId, 5, 0, detailsHash);
        await expect(permissions.revokeGarageForVehicle(vehicleId, garage)).to.emit(registry, "VehicleGarageRevoked").withArgs(vehicleId, garage);
        await expect(worker.addMaintenance(vehicleId, 6, 0, detailsHash)).to.be.revertedWith("Garage lacks vehicle permission");
        await worker.addMaintenance(second, 6, 0, detailsHash);
        await permissions.authorizeGarageForVehicle(vehicleId, garage);
        await registry.revokeGarage(garage);
        for (const id of [vehicleId, second]) {
            await expect(worker.addMaintenance(id, 7, 0, detailsHash)).to.be.revertedWith("Garage not authorized");
        }
        await registry.authorizeGarage(garage);
        for (const id of [vehicleId, second]) {
            expect(await registry.isGarageAuthorizedForVehicle(id, garage)).to.equal(false);
            await expect(worker.addMaintenance(id, 7, 0, detailsHash)).to.be.revertedWith("Garage lacks vehicle permission");
        }
        expect((await registry.getMaintenanceRecord(vehicleId, 0)).mileage).to.equal(5n);
        await permissions.authorizeGarageForVehicle(second, garage);
        await worker.addMaintenance(second, 7, 0, detailsHash);
    });

    // TEST 1 : ADMINISTRATEUR
    // ===================================

    it("Should set the deployer as admin", async function () {

        const { registry, admin } =
            await networkHelpers.loadFixture(deployFixture);

        expect(await registry.admin())
            .to.equal(admin.address);
    });

    // ===================================
    // TEST 2 : ENREGISTRER UN VEHICULE
    // ===================================

    it("Should register a vehicle", async function () {

        const { registry, vehicleId } =
            await networkHelpers.loadFixture(deployFixture);

        const info = await registry.getVehicleInfo(vehicleId);

        expect(info.exists).to.equal(true);
        expect(info.plateCommitment).to.equal(commitment);
        expect(info.lastMileage).to.equal(0n);
        expect(info.recordCount).to.equal(0n);
    });

    // ===================================
    // TEST 3 : VEHICULE DEJA ENREGISTRE
    // ===================================

    it("Should reject duplicate vehicle registration", async function () {

        const { registry, vehicleId } =
            await networkHelpers.loadFixture(deployFixture);

        await expect(
            registry.registerVehicle(vehicleId, commitment, await registry.admin())
        ).to.be.revertedWith("Vehicle already exists");
    });

    // ===================================
    // TEST 4 : GARAGE AUTORISE
    // ===================================

    it("Should authorize a garage", async function () {

        const { registry, garageA } =
            await networkHelpers.loadFixture(deployFixture);

        expect(
            await registry.authorizedGarages(garageA.address)
        ).to.equal(true);
    });

    // ===================================
    // TEST 5 : AJOUTER UNE MAINTENANCE
    // ===================================

    it("Should allow an authorized garage to add maintenance", async function () {

        const {
            registry,
            garageA,
            vehicleId,
            detailsHash
        } = await networkHelpers.loadFixture(deployFixture);

        await expect(
            registry.connect(garageA).addMaintenance(
                vehicleId,
                35000,
                0,
                detailsHash
            )
        ).to.emit(registry, "MaintenanceAdded");

        const info = await registry.getVehicleInfo(vehicleId);

        expect(info.lastMileage).to.equal(35000n);
        expect(info.recordCount).to.equal(1n);
    });

    // ===================================
    // TEST 6 : KILOMETRAGE CROISSANT
    // ===================================

    it("Should accept increasing mileage", async function () {

        const {
            registry,
            garageA,
            vehicleId,
            detailsHash
        } = await networkHelpers.loadFixture(deployFixture);

        await registry.connect(garageA).addMaintenance(
            vehicleId,
            35000,
            0,
            detailsHash
        );

        await registry.connect(garageA).addMaintenance(
            vehicleId,
            48000,
            1,
            detailsHash
        );

        const info = await registry.getVehicleInfo(vehicleId);

        expect(info.lastMileage).to.equal(48000n);
        expect(info.recordCount).to.equal(2n);
    });

    // ===================================
    // TEST 7 : FRAUDE AU KILOMETRAGE
    // ===================================

    it("Should reject decreasing mileage", async function () {

        const {
            registry,
            garageA,
            vehicleId,
            detailsHash
        } = await networkHelpers.loadFixture(deployFixture);

        // Premier relevé
        await registry.connect(garageA).addMaintenance(
            vehicleId,
            48000,
            0,
            detailsHash
        );

        // Tentative de fraude
        await expect(
            registry.connect(garageA).addMaintenance(
                vehicleId,
                30000,
                0,
                detailsHash
            )
        ).to.be.revertedWith("Mileage cannot decrease");

        // Vérifier que l'ancien kilométrage est conservé
        const info = await registry.getVehicleInfo(vehicleId);

        expect(info.lastMileage).to.equal(48000n);
        expect(info.recordCount).to.equal(1n);
    });

    // ===================================
    // TEST 8 : GARAGE NON AUTORISE
    // ===================================

    it("Should reject an unauthorized garage", async function () {

        const {
            registry,
            garageB,
            vehicleId,
            detailsHash
        } = await networkHelpers.loadFixture(deployFixture);

        await expect(
            registry.connect(garageB).addMaintenance(
                vehicleId,
                35000,
                0,
                detailsHash
            )
        ).to.be.revertedWith("Garage not authorized");
    });

    // ===================================
    // TEST 9 : GARAGE DESACTIVE
    // ===================================

    it("Should block a revoked garage", async function () {

        const {
            registry,
            garageA,
            vehicleId,
            detailsHash
        } = await networkHelpers.loadFixture(deployFixture);

        // Désactivation du garage
        await registry.revokeGarage(garageA.address);

        // Tentative d'ajout d'une intervention
        await expect(
            registry.connect(garageA).addMaintenance(
                vehicleId,
                35000,
                0,
                detailsHash
            )
        ).to.be.revertedWith("Garage not authorized");

    });

});
