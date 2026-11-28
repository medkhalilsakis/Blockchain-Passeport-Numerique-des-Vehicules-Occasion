
import { expect } from "chai";
import hre from "hardhat";

// Connexion au réseau de test Hardhat
const { ethers, networkHelpers } = await hre.network.create();

describe("VehicleRegistry", function () {

    const commitment = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
        ["string", "bytes32"], ["230TUN2384", ethers.randomBytes(32)]
    ));

    it("rejects empty and reused commitments and non-admin registrations", async function () {
        const {registry, garageA} = await networkHelpers.loadFixture(deployFixture);
        const second = ethers.id("second");
        await expect(registry.registerVehicle(second, ethers.ZeroHash)).to.be.revertedWith("Invalid plate commitment");
        await expect(registry.registerVehicle(second, commitment)).to.be.revertedWith("Plate commitment already used");
        await expect(registry.connect(garageA).registerVehicle(second, ethers.id("other"))).to.be.revertedWith("Only admin can execute this function");
    });

    // Préparation des comptes et du contrat
    async function deployFixture() {

        const [admin, garageA, garageB] =
            await ethers.getSigners();

        const registry =
            await ethers.deployContract("VehicleRegistry", [ethers.ZeroAddress, []]);

        // Identifiant fictif du véhicule
        const vehicleId = ethers.id("VEH-001");

        // Empreinte fictive d'un justificatif
        const detailsHash = ethers.id("INVOICE-001");

        // Enregistrement du véhicule par l'administrateur
        await registry.registerVehicle(vehicleId, commitment);

        // Autorisation du Garage A
        await registry.authorizeGarage(garageA.address);

        return {
            registry,
            admin,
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
            registry.registerVehicle(vehicleId, commitment)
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
