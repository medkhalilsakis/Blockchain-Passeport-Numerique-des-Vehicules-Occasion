// L’UUID privé distingue deux demandes portant le même texte.
export function reviewText(requestId, description) {
  return JSON.stringify(['AutoTrust/maintenance/1', requestId, description])
}
