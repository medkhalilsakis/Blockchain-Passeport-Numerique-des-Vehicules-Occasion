import axios from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL
const tokenKey = 'autotrust.jwt'
const sessionEvents = new EventTarget()

export const getToken = () => sessionStorage.getItem(tokenKey)
export function clearToken(reason) {
  sessionStorage.removeItem(tokenKey)
  sessionEvents.dispatchEvent(new CustomEvent('clear', { detail: reason }))
}

export function onTokenCleared(listener) {
  sessionEvents.addEventListener('clear', listener)
  return () => sessionEvents.removeEventListener('clear', listener)
}

export const saveToken = token => sessionStorage.setItem(tokenKey, token)

export const api = axios.create({ baseURL, timeout: 15000 })

api.interceptors.request.use(config => {
  if (!baseURL) throw new Error('VITE_API_BASE_URL doit désigner l’API AutoTrust.')
  const origin = new URL(baseURL, window.location.href).origin
  if (new URL(api.getUri(config), window.location.href).origin !== origin) {
    throw new Error('La requête doit cibler l’API AutoTrust.')
  }
  const token = getToken()
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

api.interceptors.response.use(response => response, error => {
  if (!axios.isAxiosError(error) || axios.isCancel(error)) return Promise.reject(error)
  const status = error.response?.status
  const token = getToken()
  if (status === 401 && token && error.config?.headers.get('Authorization') === `Bearer ${token}`) {
    clearToken()
  }
  const data = error.response?.data
  if (typeof data?.error === 'string') {
    const fields = Array.isArray(data.fields) ? data.fields.join(', ') : ''
    error.message = fields ? `${data.error} (${fields})` : data.error
  } else if (status) {
    error.message = `La requête AutoTrust a échoué (HTTP ${status}).`
  } else {
    error.message = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'
      ? 'Le délai de réponse de l’API AutoTrust est dépassé.'
      : 'Connexion à l’API AutoTrust impossible.'
  }
  return Promise.reject(error)
})

export default api
