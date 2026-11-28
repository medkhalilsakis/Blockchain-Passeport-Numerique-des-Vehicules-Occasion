// Les séparateurs acceptés sont les espaces et le tiret ASCII.
export function normalizeRegistrationNumber(value) {
  if (typeof value !== 'string' || value.length > 64 || !/^[a-zA-Z0-9\s-]+$/.test(value)) {
    throw new RangeError('Utilisez des lettres, des chiffres, des espaces ou des tirets pour la matricule.')
  }
  const normalized = value.replace(/[\s-]/g, '').toUpperCase()
  if (normalized.length < 2 || normalized.length > 16) throw new RangeError('La matricule doit comporter entre 2 et 16 lettres ou chiffres.')
  return normalized
}
