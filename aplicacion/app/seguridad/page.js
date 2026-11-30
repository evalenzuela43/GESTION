'use client'
import { useEffect, useState } from 'react'
import Shell from '@/components/Shell'
import { supabase } from '@/lib/supabase'
function Mfa() {
  const [factores, setFactores] = useState([]); const [enr, setEnr] = useState(null); const [msg, setMsg] = useState('')
  const cargar = async () => { const { data } = await supabase.auth.mfa.listFactors(); setFactores(data?.totp || []) }
  useEffect(() => { cargar() }, [])
  async function activar() {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' })
    if (error) return setMsg(error.message); setEnr(data)
  }
  async function verificar(e) {
    e.preventDefault(); const code = new FormData(e.target).get('code')
    const { data: ch, error } = await supabase.auth.mfa.challenge({ factorId: enr.id }); if (error) return setMsg(error.message)
    const { error: e2 } = await supabase.auth.mfa.verify({ factorId: enr.id, challengeId: ch.id, code })
    if (e2) return setMsg('Código incorrecto. Revisa la hora de tu teléfono e inténtalo de nuevo.')
    setEnr(null); setMsg('Verificación en dos pasos activada'); cargar()
  }
  const activos = factores.filter(f => f.status === 'verified')
  return <section><h2>Verificación en dos pasos</h2>
    {activos.length ? <p>Activada con tu app de autenticación.</p> : !enr && <button onClick={activar}>Activar verificación en dos pasos</button>}
    {enr && <><p>Escanea el código con Google Authenticator, Authy o similar y escribe el código de 6 dígitos.</p>
      <img src={enr.totp.qr_code} alt="Código QR para tu app de autenticación" width="180" height="180" />
      <p className="muted">Clave manual: {enr.totp.secret}</p>
      <form onSubmit={verificar}><label>Código de 6 dígitos<input name="code" inputMode="numeric" pattern="[0-9]{6}" required /></label><button>Confirmar código</button></form></>}
    {msg && <p className="msg" role="status">{msg}</p>}</section>
}
export default function Page() { return <Shell exentoMfa>{() => <Mfa />}</Shell> }
