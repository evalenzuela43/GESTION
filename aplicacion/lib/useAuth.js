'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from './supabase'
export function useAuth() {
  const [perfil, setPerfil] = useState(null)
  const router = useRouter()
  useEffect(() => { (async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return router.replace('/login')
    const { data } = await supabase.from('usuarios').select('*').eq('id', session.user.id).single()
    if (!data || !data.activo) { await supabase.auth.signOut(); return router.replace('/login') }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    setPerfil({ ...data, aal: aal?.currentLevel, aalSiguiente: aal?.nextLevel })
  })() }, [router])
  return perfil
}
