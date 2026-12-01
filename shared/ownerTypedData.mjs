function fields(entries) {
  return entries.map(([name,type]) => ({name,type}))
}

export const ownershipTypes = { OwnershipAcceptance: fields([
  ['vehicleId','bytes32'], ['proposedOwner','address'], ['nonce','uint256'], ['deadline','uint256'],
]) }

export const maintenanceDecisionTypes = { MaintenanceDecision: fields([
  ['vehicleId','bytes32'], ['recordIndex','uint256'], ['mileage','uint256'], ['garage','address'],
  ['maintenanceType','uint8'], ['detailsHash','bytes32'], ['decision','uint8'], ['reasonHash','bytes32'],
  ['nonce','uint256'], ['deadline','uint256'],
]) }
