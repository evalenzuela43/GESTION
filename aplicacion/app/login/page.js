'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
export default function Login() {
  const [err, setErr] = useState(''); const [factor, setFactor] = useState(null); const [modo, setModo] = useState('in'); const router = useRouter()
  async function enviar(e) {
    e.preventDefault(); setErr('')
    const f = new FormData(e.target); const cred = { email: f.get('email'), password: f.get('password') }
    const { error } = modo === 'in' ? await supabase.auth.signInWithPassword(cred) : await supabase.auth.signUp(cred)
    if (error) return setErr(error.message)
    const { data: a } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    if (a?.nextLevel === 'aal2' && a.currentLevel === 'aal1') {
      const { data: l } = await supabase.auth.mfa.listFactors(); return setFactor(l.totp.find(x => x.status === 'verified')?.id)
    }
    router.replace('/')
  }
  async function codigo(e) {
    e.preventDefault(); setErr('')
    const { data: ch, error } = await supabase.auth.mfa.challenge({ factorId: factor }); if (error) return setErr(error.message)
    const { error: e2 } = await supabase.auth.mfa.verify({ factorId: factor, challengeId: ch.id, code: new FormData(e.target).get('code') })
    if (e2) return setErr('Código incorrecto. Inténtalo de nuevo.'); router.replace('/')
  }
  if (factor) return (<div className="login"><h1>Verificación en dos pasos</h1>
    <form onSubmit={codigo}><label>Código de tu app de autenticación<input name="code" inputMode="numeric" pattern="[0-9]{6}" required autoFocus /></label><button>Verificar</button></form>
    {err && <p className="msg err" role="alert">{err}</p>}</div>)
  return (<div className="login"><h1>Inventario de insumos clínicos</h1>
    <form onSubmit={enviar}>
      <label>Correo<input name="email" type="email" required autoComplete="email" /></label>
      <label>Contraseña (mín. 8 caracteres)<input name="password" type="password" minLength={8} required autoComplete="current-password" /></label>
      <button>{modo === 'in' ? 'Iniciar sesión' : 'Crear cuenta'}</button>
    </form>
    {err && <p className="msg err" role="alert">{err}</p>}
    <button className="ghost" style={{ color: '#14232b', borderColor: '#14232b' }} onClick={() => setModo(modo === 'in' ? 'up' : 'in')}>
      {modo === 'in' ? 'Crear una cuenta nueva' : 'Ya tengo cuenta'}</button>
    <p className="muted">Las cuentas nuevas parten con rol Bodega; un administrador puede cambiarlo.</p></div>)
}
