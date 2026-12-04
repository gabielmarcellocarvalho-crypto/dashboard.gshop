'use client'
import { useState, type FormEvent } from 'react'

export default function FormLogin() {
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setIndo(true); setErro('')
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha }) })
      if (r.ok) { window.location.assign('/meta'); return }
      setErro((await r.json()).erro ?? 'Não foi possível entrar.')
    } catch { setErro('Sem conexão com o servidor.') }
    setIndo(false)
  }
  return (
    <form onSubmit={entrar}>
      <label htmlFor="senha">Senha do dashboard</label>
      <input id="senha" type="password" autoComplete="current-password" required autoFocus value={senha} onChange={e => setSenha(e.target.value)} />
      {erro && <p role="alert" className="login-erro">{erro}</p>}
      <button className="btn-upd" disabled={indo}>{indo ? 'Entrando…' : 'Entrar'}</button>
    </form>
  )
}
