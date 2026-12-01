// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

// The original plate registry returned five fields. Read that stable prefix only.
interface IPreviousRegistry {
    function admin() external view returns (address);
    function authorizedGarages(address garage) external view returns (bool);
    function getVehicleInfo(bytes32 id) external view returns (bool,uint256,uint256,bytes32);
    function getMaintenanceRecord(bytes32 id,uint256 index) external view returns (uint256,uint256,address,uint8,bytes32);
}

interface IOwnedRegistry {
    function ownershipInfo(bytes32 id) external view returns(address,address,bool,uint256,uint256);
}

contract VehicleRegistry is EIP712 {
    struct MaintenanceDecision {
        bytes32 vehicleId;
        uint256 recordIndex;
        uint256 mileage;
        address garage;
        uint8 maintenanceType;
        bytes32 detailsHash;
        uint8 decision;
        bytes32 reasonHash;
        uint256 nonce;
        uint256 deadline;
    }
    bytes32 private constant DECISION_TYPEHASH = keccak256(
        "MaintenanceDecision(bytes32 vehicleId,uint256 recordIndex,uint256 mileage,address garage,uint8 maintenanceType,bytes32 detailsHash,uint8 decision,bytes32 reasonHash,uint256 nonce,uint256 deadline)"
    );
    mapping(address => bool) public authorizedRelayers;
    mapping(bytes32 => mapping(uint256 => uint256)) public decisionNonces;
    event RelayerUpdated(address indexed relayer, bool authorized);

    enum MaintenanceType { OilChange, PeriodicInspection, BrakeRepair, TireChange, EngineRepair, Other, MileageReading }
    enum MaintenanceStatus { Pending, Approved, Rejected, Expired, Historical }
    uint256 public constant REVIEW_PERIOD = 7 days;
    uint256 public constant registryVersion = 7;
    address public immutable admin;
    IPreviousRegistry public immutable sourceRegistry;
    mapping(address => bool) public authorizedGarages;
    mapping(bytes32 => uint256) public inheritedRecordCount;
    mapping(bytes32 => bool) private usedPlateCommitments;

    struct Vehicle {
        bool exists;
        uint256 lastMileage;
        uint256 recordCount;
        bytes32 plateCommitment;
        address owner;
        uint256 approvedCount;
        uint256 pendingIndexPlusOne;
    }
    struct MaintenanceRecord {
        uint256 mileage;
        uint256 timestamp;
        address garage;
        MaintenanceType maintenanceType;
        bytes32 detailsHash;
        MaintenanceStatus status;
        uint256 decisionTimestamp;
        bytes32 decisionReasonHash;
        address decisionBy;
    }
    mapping(bytes32 => Vehicle) private vehicles;
    mapping(bytes32 => MaintenanceRecord[]) private records;

    event VehicleRegistered(bytes32 indexed vehicleId, bytes32 indexed plateCommitment,address indexed registeredBy,uint256 timestamp);
    event GarageAuthorized(address indexed garage);
    event GarageRevoked(address indexed garage);
    event OwnershipAssigned(bytes32 indexed vehicleId,address indexed owner,uint256 timestamp);
    event MaintenanceSubmitted(bytes32 indexed vehicleId,uint256 indexed recordIndex,address indexed garage,
        uint256 mileage,MaintenanceType maintenanceType,bytes32 detailsHash,address owner,uint256 timestamp,uint256 lastMileage);
    event MaintenanceApproved(bytes32 indexed vehicleId,uint256 indexed recordIndex,address indexed owner,uint256 timestamp);
    event MaintenanceRejected(bytes32 indexed vehicleId,uint256 indexed recordIndex,address indexed owner,bytes32 reasonHash,uint256 timestamp);
    event MaintenanceExpired(bytes32 indexed vehicleId,uint256 indexed recordIndex,address indexed caller,uint256 timestamp);

    modifier onlyAdmin() { require(msg.sender == admin,"Only admin can execute this function"); _; }
    constructor(address previousRegistry,address[] memory migratingGarages) EIP712("AutoTrust", "1") {
        admin = msg.sender;
        sourceRegistry = IPreviousRegistry(previousRegistry);
        if (previousRegistry != address(0)) require(sourceRegistry.admin() == msg.sender,"Different registry admin");
        for (uint256 i; i < migratingGarages.length; ++i) {
            address garage = migratingGarages[i];
            require(sourceRegistry.authorizedGarages(garage) && !authorizedGarages[garage],"Invalid migrating garage");
            authorizedGarages[garage] = true;
            emit GarageAuthorized(garage);
        }
    }
    function setRelayer(address relayer, bool authorized) external onlyAdmin {
        require(relayer != address(0) && relayer != admin, "Invalid relayer");
        authorizedRelayers[relayer] = authorized;
        emit RelayerUpdated(relayer, authorized);
    }
    function authorizeGarage(address garage) external onlyAdmin {
        require(garage != address(0) && !authorizedGarages[garage],"Invalid garage authorization");
        authorizedGarages[garage] = true;
        emit GarageAuthorized(garage);
    }
    function revokeGarage(address garage) external onlyAdmin {
        require(authorizedGarages[garage],"Garage not authorized");
        authorizedGarages[garage] = false;
        emit GarageRevoked(garage);
    }
    function registerVehicle(bytes32 vehicleId,bytes32 plateCommitment,address owner) external onlyAdmin {
        require(vehicleId != bytes32(0) && !vehicles[vehicleId].exists,"Invalid or existing vehicle");
        require(plateCommitment != bytes32(0) && !usedPlateCommitments[plateCommitment],"Invalid or used commitment");
        Vehicle storage v = vehicles[vehicleId];
        usedPlateCommitments[plateCommitment] = true;
        v.exists = true;
        v.plateCommitment = plateCommitment;
        emit VehicleRegistered(vehicleId,plateCommitment,msg.sender,block.timestamp);
        _assignOwner(vehicleId,owner);
    }
    // Adopt a passport from the preceding plate registry, preserving its historical baseline.
    function assignVehicleOwner(bytes32 vehicleId,address owner) external onlyAdmin {
        Vehicle storage v = vehicles[vehicleId];
        require(!v.exists && address(sourceRegistry) != address(0),"Existing vehicle or no source");
        (bool exists,uint256 mileage,uint256 count,bytes32 commitment) = sourceRegistry.getVehicleInfo(vehicleId);
        require(exists && commitment != bytes32(0) && !usedPlateCommitments[commitment],"Invalid source passport");
        usedPlateCommitments[commitment] = true;
        v.exists = true;
        v.plateCommitment = commitment;
        v.lastMileage = mileage;
        v.recordCount = count;
        inheritedRecordCount[vehicleId] = count;
        (bool versioned, bytes memory version) = address(sourceRegistry).staticcall(abi.encodeWithSignature("registryVersion()"));
        if (versioned && version.length == 32 && abi.decode(version,(uint256)) >= 4) {
            (address oldOwner,address candidate,,uint256 approved,uint256 pending) = IOwnedRegistry(address(sourceRegistry)).ownershipInfo(vehicleId);
            require(pending == 0, "Unresolved source workflow");
            require((oldOwner == address(0) ? candidate : oldOwner) == owner, "Source owner mismatch");
            v.approvedCount = approved;
        }
        _assignOwner(vehicleId,owner);
    }
    function _assignOwner(bytes32 vehicleId,address owner) private {
        require(owner != address(0),"Invalid owner");
        vehicles[vehicleId].owner = owner;
        emit OwnershipAssigned(vehicleId,owner,block.timestamp);
    }
    function vehicleOwners(bytes32 id) external view returns(address) { return vehicles[id].owner; }
    function ownershipInfo(bytes32 id) external view returns(address owner,address pendingOwner,bool ownershipAccepted,uint256 approvedCount,uint256 pendingIndexPlusOne) {
        Vehicle storage v = vehicles[id];
        uint256 pending = v.pendingIndexPlusOne;
        if (pending != 0 && _expired(id,pending-1)) pending = 0;
        return (v.owner,address(0),v.owner != address(0),v.approvedCount,pending);
    }
    function submitMaintenance(bytes32 vehicleId,uint256 mileage,MaintenanceType maintenanceType,bytes32 detailsHash) external {
        Vehicle storage v = vehicles[vehicleId];
        require(authorizedGarages[msg.sender],"Garage not authorized");
        require(v.owner != address(0) && v.owner != msg.sender,"Invalid reviewing parties");
        if (v.pendingIndexPlusOne != 0) {
            uint256 previous = v.pendingIndexPlusOne - 1;
            require(_expired(vehicleId,previous),"Open maintenance");
            expireMaintenance(vehicleId,previous);
        }
        require(mileage >= v.lastMileage && mileage > 0,"Invalid mileage");
        require(detailsHash != bytes32(0),"Invalid document hash");
        uint256 index = v.recordCount++;
        v.pendingIndexPlusOne = index + 1;
        records[vehicleId].push(MaintenanceRecord(mileage,block.timestamp,msg.sender,maintenanceType,detailsHash,
            MaintenanceStatus.Pending,0,bytes32(0),address(0)));
        emit MaintenanceSubmitted(vehicleId,index,msg.sender,mileage,maintenanceType,detailsHash,v.owner,block.timestamp,v.lastMileage);
    }
    function _pending(bytes32 id,uint256 index) private view returns(MaintenanceRecord storage r) {
        require(vehicles[id].pendingIndexPlusOne == index + 1,"No matching pending maintenance");
        return records[id][index - inheritedRecordCount[id]];
    }
    function _finish(bytes32 id,uint256 index,MaintenanceStatus status,address actor) private {
        MaintenanceRecord storage r = _pending(id,index);
        r.status = status;
        r.decisionTimestamp = block.timestamp;
        r.decisionBy = actor;
        vehicles[id].pendingIndexPlusOne = 0;
    }
    function _verifyDecision(MaintenanceDecision calldata d, bytes calldata signature, uint8 expected) private returns(address) {
        require(authorizedRelayers[msg.sender],"Unauthorized relayer");
        MaintenanceRecord storage r = _pending(d.vehicleId,d.recordIndex);
        require(d.decision == expected && (expected == 1 ? d.reasonHash == bytes32(0) : d.reasonHash != bytes32(0)), "Invalid decision");
        require(r.status == MaintenanceStatus.Pending && block.timestamp < r.timestamp + REVIEW_PERIOD,"Review period ended");
        require(block.timestamp <= d.deadline,"Signature expired");
        require(d.nonce == decisionNonces[d.vehicleId][d.recordIndex],"Invalid nonce");
        require(d.mileage == r.mileage && d.garage == r.garage && d.maintenanceType == uint8(r.maintenanceType)
            && d.detailsHash == r.detailsHash,"Declaration mismatch");
        address owner = ECDSA.recover(_hashTypedDataV4(keccak256(abi.encode(DECISION_TYPEHASH,d))),signature);
        require(owner == vehicles[d.vehicleId].owner && owner != r.garage,"Invalid owner signature");
        ++decisionNonces[d.vehicleId][d.recordIndex];
        return owner;
    }
    function approveMaintenanceBySig(MaintenanceDecision calldata d, bytes calldata signature) external {
        address owner = _verifyDecision(d,signature,1);
        Vehicle storage v = vehicles[d.vehicleId];
        require(d.mileage >= v.lastMileage,"Invalid mileage");
        v.lastMileage = d.mileage;
        ++v.approvedCount;
        _finish(d.vehicleId,d.recordIndex,MaintenanceStatus.Approved,owner);
        emit MaintenanceApproved(d.vehicleId,d.recordIndex,owner,block.timestamp);
    }
    function rejectMaintenanceBySig(MaintenanceDecision calldata d, bytes calldata signature) external {
        address owner = _verifyDecision(d,signature,2);
        _pending(d.vehicleId,d.recordIndex).decisionReasonHash = d.reasonHash;
        _finish(d.vehicleId,d.recordIndex,MaintenanceStatus.Rejected,owner);
        emit MaintenanceRejected(d.vehicleId,d.recordIndex,owner,d.reasonHash,block.timestamp);
    }
    function _expired(bytes32 id,uint256 index) private view returns(bool) {
        return block.timestamp >= _pending(id,index).timestamp + REVIEW_PERIOD;
    }
    function expireMaintenance(bytes32 vehicleId,uint256 recordIndex) public {
        require(_expired(vehicleId,recordIndex),"Review period active");
        _finish(vehicleId,recordIndex,MaintenanceStatus.Expired,msg.sender);
        emit MaintenanceExpired(vehicleId,recordIndex,msg.sender,block.timestamp);
    }
    function getVehicleInfo(bytes32 id) external view returns(bool exists,uint256 lastMileage,uint256 recordCount,bytes32 plateCommitment) {
        Vehicle storage v = vehicles[id];
        require(v.exists,"Vehicle does not exist");
        return (v.exists,v.lastMileage,v.recordCount,v.plateCommitment);
    }
    function getMaintenanceCount(bytes32 id) external view returns(uint256) {
        require(vehicles[id].exists,"Vehicle does not exist");
        return vehicles[id].recordCount;
    }
    function getMaintenanceRecord(bytes32 id,uint256 index) external view returns(MaintenanceRecord memory) {
        require(index < vehicles[id].recordCount,"Invalid record index");
        uint256 inherited = inheritedRecordCount[id];
        if (index < inherited) {
            (bool ok,bytes memory data) = address(sourceRegistry).staticcall(abi.encodeCall(IPreviousRegistry.getMaintenanceRecord,(id,index)));
            require(ok,"Source record unavailable");
            if (data.length == 9 * 32) return abi.decode(data,(MaintenanceRecord));
            require(data.length == 5 * 32,"Unknown source record");
            (uint256 km,uint256 stamp,address garage,uint8 kind,bytes32 hash) = abi.decode(data,(uint256,uint256,address,uint8,bytes32));
            return MaintenanceRecord(km,stamp,garage,MaintenanceType(kind),hash,MaintenanceStatus.Historical,0,bytes32(0),address(0));
        }
        MaintenanceRecord memory record = records[id][index - inherited];
        if (record.status == MaintenanceStatus.Pending && block.timestamp >= record.timestamp + REVIEW_PERIOD)
            record.status = MaintenanceStatus.Expired;
        return record;
    }
}
