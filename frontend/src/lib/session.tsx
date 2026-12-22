import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, use, useMemo, useState, type ReactNode } from 'react'
import { api, ApiError } from './api'
import type { Building, Settings, User } from './types'

export function useUser() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () =>
      api<User>('/auth/me').catch((e: ApiError) => {
        if (e.status === 401) return null
        throw e
      }),
    staleTime: 5 * 60_000,
  })
}

export function useSignIn() {
  const qc = useQueryClient()
  return (user: User) => {
    qc.clear() // never show one account's cached data to another
    qc.setQueryData(['me'], user)
  }
}

export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('/settings') })

type BuildingState = { buildings: Building[]; building: Building | null; select: (id: number) => void; loading: boolean; error: Error | null }
const Ctx = createContext<BuildingState | null>(null)

export function BuildingProvider({ children }: { children: ReactNode }) {
  const { data, isPending, error } = useQuery({ queryKey: ['buildings'], queryFn: () => api<Building[]>('/buildings') })
  const settings = useSettings()
  const [picked, select] = useState<number | null>(null)
  const value = useMemo(() => {
    const buildings = data ?? []
    const wanted = picked ?? settings.data?.default_building_id
    return { buildings, building: buildings.find((b) => b.id === wanted) ?? buildings[0] ?? null, select, loading: isPending, error }
  }, [data, picked, settings.data, isPending, error])
  return <Ctx value={value}>{children}</Ctx>
}

export function useBuildings() {
  const v = use(Ctx)
  if (!v) throw new Error('useBuildings needs BuildingProvider')
  return v
}
