'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/lib/useAuth'
import { supabase } from '@/lib/supabase'
import { MENU, requiereMfa } from '@/lib/roles'
export default function Shell({ children, exentoMfa = false }) {
  const perfil = useAuth(); const router = useRouter()
  if (!perfil) return <p className="muted pad">Cargando…</p>
  const bloqueado = !exentoMfa && requiereMfa(perfil.rol) && perfil.aal !== 'aal2'
  return (<>
    <header className="top">
      <strong>Inventario clínico</strong>
      <nav>{MENU[perfil.rol].map(([h, t]) => <Link key={h} href={h}>{t}</Link>)}</nav>
      <span className="muted">{perfil.nombre} ({perfil.rol})</span>
      <button className="ghost" onClick={async () => { await supabase.auth.signOut(); router.replace('/login') }}>Cerrar sesión</button>
    </header>
    <main>{bloqueado
      ? <section><h2>Verificación en dos pasos requerida</h2>
          <p>Tu rol exige un segundo factor. {perfil.aalSiguiente === 'aal2' ? 'Cierra sesión e ingresa con tu código.' : <>Actívalo en <Link href="/seguridad">Seguridad</Link>.</>}</p></section>
      : children(perfil)}</main>
  </>)
}
