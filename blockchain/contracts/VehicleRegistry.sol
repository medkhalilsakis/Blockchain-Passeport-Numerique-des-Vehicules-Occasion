
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

contract VehicleRegistry {

    // ==========================================
    // 1. ADMINISTRATOR AND GARAGE AUTHORIZATION
    // ==========================================

    address public immutable admin;

    mapping(address => bool) public authorizedGarages;

    // ==========================================
    // 2. DATA STRUCTURES
    // ==========================================

    enum MaintenanceType {
        OilChange,
        PeriodicInspection,
        BrakeRepair,
        TireChange,
        EngineRepair,
        Other
    }

    struct Vehicle {
        bool exists;
        uint256 lastMileage;
        uint256 recordCount;
        bytes32 plateCommitment;
    }

    struct MaintenanceRecord {
        uint256 mileage;
        uint256 timestamp;
        address garage;
        MaintenanceType maintenanceType;
        bytes32 detailsHash;
    }

    // ==========================================
    // 3. MAPPINGS
    // ==========================================

    mapping(bytes32 => Vehicle) private vehicles;
    mapping(bytes32 => bool) private usedPlateCommitments;

    mapping(
        bytes32 => MaintenanceRecord[]
    ) private maintenanceRecords;

    // ==========================================
    // 4. EVENTS
    // ==========================================

    event VehicleRegistered(
        bytes32 indexed vehicleId,
        bytes32 indexed plateCommitment,
        address indexed registeredBy,
        uint256 timestamp
    );

    event GarageAuthorized(
        address indexed garage
    );

    event GarageRevoked(
        address indexed garage
    );

    event MaintenanceAdded(
        bytes32 indexed vehicleId,
        uint256 mileage,
        address indexed garage,
        uint256 timestamp,
        MaintenanceType maintenanceType,
        bytes32 detailsHash
    );

    // ==========================================
    // 5. CONSTRUCTOR
    // ==========================================

    constructor(address previousRegistry, address[] memory migratingGarages) {
        admin = msg.sender;
        if (migratingGarages.length > 0) {
            VehicleRegistry previous = VehicleRegistry(previousRegistry);
            require(previous.admin() == msg.sender, "Different registry admin");
            for (uint256 i = 0; i < migratingGarages.length; i++) {
                address garage = migratingGarages[i];
                require(previous.authorizedGarages(garage), "Garage not authorized");
                require(!authorizedGarages[garage], "Duplicate garage");
                authorizedGarages[garage] = true;
                emit GarageAuthorized(garage);
            }
        }
    }

    // ==========================================
    // 6. ACCESS CONTROL
    // ==========================================

    modifier onlyAdmin() {
        require(
            msg.sender == admin,
            "Only admin can execute this function"
        );
        _;
    }

    modifier onlyAuthorizedGarage() {
        require(
            authorizedGarages[msg.sender],
            "Garage not authorized"
        );
        _;
    }

    // ==========================================
    // 7. REGISTER A VEHICLE
    // ==========================================

    function registerVehicle(
        bytes32 vehicleId,
        bytes32 plateCommitment
    ) external onlyAdmin {

        require(
            vehicleId != bytes32(0),
            "Invalid vehicle ID"
        );

        require(
            !vehicles[vehicleId].exists,
            "Vehicle already exists"
        );

        require(plateCommitment != bytes32(0), "Invalid plate commitment");
        require(!usedPlateCommitments[plateCommitment], "Plate commitment already used");
        usedPlateCommitments[plateCommitment] = true;

        vehicles[vehicleId] = Vehicle({
            exists: true,
            lastMileage: 0,
            recordCount: 0,
            plateCommitment: plateCommitment
        });

        emit VehicleRegistered(
            vehicleId,
            plateCommitment,
            msg.sender,
            block.timestamp
        );
    }

    // ==========================================
    // 8. AUTHORIZE A GARAGE
    // ==========================================

    function authorizeGarage(
        address garage
    ) external onlyAdmin {

        require(
            garage != address(0),
            "Invalid garage address"
        );

        require(
            !authorizedGarages[garage],
            "Garage already authorized"
        );

        authorizedGarages[garage] = true;

        emit GarageAuthorized(garage);
    }

    // ==========================================
    // 9. REVOKE A GARAGE
    // ==========================================

    function revokeGarage(
        address garage
    ) external onlyAdmin {

        require(
            authorizedGarages[garage],
            "Garage not authorized"
        );

        authorizedGarages[garage] = false;

        emit GarageRevoked(garage);
    }

    // ==========================================
    // 10. ADD MAINTENANCE
    // ==========================================

    function addMaintenance(
        bytes32 vehicleId,
        uint256 mileage,
        MaintenanceType maintenanceType,
        bytes32 detailsHash
    ) external onlyAuthorizedGarage {

        Vehicle storage vehicle = vehicles[vehicleId];

        require(
            vehicle.exists,
            "Vehicle does not exist"
        );

        require(
            mileage > 0,
            "Invalid mileage"
        );

        require(
            mileage >= vehicle.lastMileage,
            "Mileage cannot decrease"
        );

        require(
            detailsHash != bytes32(0),
            "Invalid document hash"
        );

        MaintenanceRecord memory newRecord =
            MaintenanceRecord({
                mileage: mileage,
                timestamp: block.timestamp,
                garage: msg.sender,
                maintenanceType: maintenanceType,
                detailsHash: detailsHash
            });

        maintenanceRecords[vehicleId].push(newRecord);

        vehicle.lastMileage = mileage;

        vehicle.recordCount++;

        emit MaintenanceAdded(
            vehicleId,
            mileage,
            msg.sender,
            block.timestamp,
            maintenanceType,
            detailsHash
        );
    }

    // ==========================================
    // 11. GET VEHICLE INFORMATION
    // ==========================================

    function getVehicleInfo(
        bytes32 vehicleId
    )
        external
        view
        returns (
            bool exists,
            uint256 lastMileage,
            uint256 recordCount,
            bytes32 plateCommitment
        )
    {
        Vehicle storage vehicle = vehicles[vehicleId];

        require(
            vehicle.exists,
            "Vehicle does not exist"
        );

        return (
            vehicle.exists,
            vehicle.lastMileage,
            vehicle.recordCount,
            vehicle.plateCommitment
        );
    }

    // ==========================================
    // 12. GET MAINTENANCE COUNT
    // ==========================================

    function getMaintenanceCount(
        bytes32 vehicleId
    ) external view returns (uint256) {

        require(
            vehicles[vehicleId].exists,
            "Vehicle does not exist"
        );

        return maintenanceRecords[vehicleId].length;
    }

    // ==========================================
    // 13. GET A MAINTENANCE RECORD
    // ==========================================

    function getMaintenanceRecord(
        bytes32 vehicleId,
        uint256 index
    )
        external
        view
        returns (MaintenanceRecord memory)
    {
        require(
            vehicles[vehicleId].exists,
            "Vehicle does not exist"
        );

        require(
            index < maintenanceRecords[vehicleId].length,
            "Invalid record index"
        );

        return maintenanceRecords[vehicleId][index];
    }
}
