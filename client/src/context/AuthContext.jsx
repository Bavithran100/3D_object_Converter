import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, registerAuthHandlers, setAccessToken } from '../lib/api'
import { AuthContext } from './useAuth'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(null)
  const [initializing, setInitializing] = useState(true)

  const applySession = useCallback(({ accessToken, user: userData }) => {
    setAccessToken(accessToken)
    setToken(accessToken)
    setUser(userData)
  }, [])

  const clearSession = useCallback(() => {
    setAccessToken(null)
    setToken(null)
    setUser(null)
  }, [])

  useEffect(() => {
    registerAuthHandlers({
      onSessionUpdate: applySession,
      onSessionCleared: clearSession,
    })
  }, [applySession, clearSession])

  // On page load/reload, silently restore session via HttpOnly refresh cookie
  useEffect(() => {
    let active = true
    async function restoreSession() {
      try {
        const res = await api.post('/auth/refresh')
        if (active) {
          applySession({
            accessToken: res.data.access_token,
            user: res.data.user,
          })
        }
      } catch {
        if (active) {
          clearSession()
        }
      } finally {
        if (active) {
          setInitializing(false)
        }
      }
    }
    restoreSession()
    return () => {
      active = false
    }
  }, [applySession, clearSession])

  const login = useCallback(
    async (email, password) => {
      const res = await api.post('/auth/login', { email, password })
      applySession({
        accessToken: res.data.access_token,
        user: res.data.user,
      })
      return res.data.user
    },
    [applySession]
  )

  const register = useCallback(
    async (name, email, password) => {
      const res = await api.post('/auth/register', { name, email, password })
      applySession({
        accessToken: res.data.access_token,
        user: res.data.user,
      })
      return res.data.user
    },
    [applySession]
  )

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout')
    } finally {
      clearSession()
    }
  }, [clearSession])

  const value = useMemo(
    () => ({
      user,
      accessToken: token,
      isAuthenticated: Boolean(user && token),
      isAdmin: user?.role === 'admin',
      initializing,
      login,
      register,
      logout,
    }),
    [user, token, initializing, login, register, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
