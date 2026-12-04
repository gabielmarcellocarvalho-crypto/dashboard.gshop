import { modoAcesso } from '@/lib/sessao'
import FormLogin from './FormLogin'

export const dynamic = 'force-dynamic'

export default function Login() {
  return (
    <main className="login">
      <div className="login-cx">
        <img src="/logo-gshop.png" alt="G Shop" width={190} height={47} />
        {modoAcesso() === 'bloqueado'
          ? <p className="login-aviso">O acesso está bloqueado porque falta configurar <code>DASHBOARD_PASSWORD</code> e <code>AUTH_SECRET</code> nas variáveis de ambiente.</p>
          : <FormLogin />}
      </div>
    </main>
  )
}
