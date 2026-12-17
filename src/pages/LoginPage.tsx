import { useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { ActionButton, CenteredMessage, ErrorBox, shake } from '../components/ui'

export function LoginPage() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const problem = await signIn(email, password)
    setError(problem)
    if (problem) shake(formRef.current)
    setBusy(false)
  }

  return (
    <CenteredMessage>
      <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="mx-auto h-20 w-20 rounded-2xl" />
      <h1 className="mt-4 text-center text-3xl font-bold">Crack</h1>
      <p className="mt-1 text-center text-muted">Melde dich an, um loszulegen.</p>
      <form ref={formRef} className="mt-8 space-y-4" onSubmit={submit}>
        <div>
          <label className="label" htmlFor="email">
            E-Mail
          </label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Passwort
          </label>
          <input
            id="password"
            className="input"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        {error && <ErrorBox message={error} />}
        <ActionButton className="btn-primary w-full" busy={busy}>
          Anmelden
        </ActionButton>
      </form>
    </CenteredMessage>
  )
}
