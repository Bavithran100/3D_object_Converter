import axios from 'axios'

// Strictly stored in JavaScript memory (never localStorage or sessionStorage)
let inMemoryAccessToken = null
let refreshPromise = null
let authSyncHandlers = {
  onSessionUpdate: null,
  onSessionCleared: null,
}

export function setAccessToken(token) {
  inMemoryAccessToken = token || null
}

export function getAccessToken() {
  return inMemoryAccessToken
}

export function registerAuthHandlers({ onSessionUpdate, onSessionCleared }) {
  authSyncHandlers = { onSessionUpdate, onSessionCleared }
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  timeout: 60000,
})

api.interceptors.request.use((config) => {
  if (inMemoryAccessToken) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`
  }
  return config
})

const AUTH_BYPASS_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    const status = error.response?.status
    const requestUrl = originalRequest?.url || ''

    const shouldSkipRefresh =
      !originalRequest ||
      originalRequest._retry ||
      AUTH_BYPASS_PATHS.some((path) => requestUrl.includes(path))

    if (status === 401 && !shouldSkipRefresh) {
      originalRequest._retry = true

      try {
        if (!refreshPromise) {
          refreshPromise = api
            .post('/auth/refresh')
            .then((res) => {
              const { access_token, user } = res.data
              setAccessToken(access_token)
              authSyncHandlers.onSessionUpdate?.({ accessToken: access_token, user })
              return access_token
            })
            .finally(() => {
              refreshPromise = null
            })
        }

        const freshToken = await refreshPromise
        originalRequest.headers.Authorization = `Bearer ${freshToken}`
        return api(originalRequest)
      } catch (refreshError) {
        setAccessToken(null)
        authSyncHandlers.onSessionCleared?.()
        return Promise.reject(refreshError)
      }
    }

    return Promise.reject(error)
  }
)
