import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { SchemaForm, type FieldSpec } from '../components/SchemaForm'
import { Notice } from '../components/ui'
import { api } from '../lib/api'
import { useSignIn, useUser } from '../lib/session'
import type { User } from '../lib/types'

const email: FieldSpec = { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' }
const newPassword: FieldSpec = { name: 'password', label: 'Password', type: 'password', minLength: 10, maxLength: 128, autoComplete: 'new-password', help: 'At least 10 characters. A few unrelated words work well.' }
const FORMS: Record<string, { title: string; fields: FieldSpec[]; submit: string }> = {
  login: { title: 'Sign in', submit: 'Sign in', fields: [email, { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' }] },
  register: { title: 'Create your account', submit: 'Create account', fields: [{ name: 'full_name', label: 'Full name', maxLength: 120, autoComplete: 'name' }, email, newPassword] },
  'forgot-password': { title: 'Reset your password', submit: 'Send reset link', fields: [email] },
  'reset-password': { title: 'Choose a new password', submit: 'Save password', fields: [newPassword] },
}

export default function Auth({ mode }: { mode: string }) {
  const { title, fields, submit } = FORMS[mode]
  const { data: user } = useUser()
  const signIn = useSignIn()
  const go = useNavigate()
  const { state, hash } = useLocation()
  const [message, setMessage] = useState('')
  const from = (state as { from?: string } | null)?.from ?? '/app'
  if (user && (mode === 'login' || mode === 'register')) return <Navigate to={from} replace />

  const send = async (v: Record<string, string>) => {
    if (mode === 'login' || mode === 'register') {
      signIn(await api<User>(`/auth/${mode}`, 'POST', v))
      go(from, { replace: true })
    } else if (mode === 'forgot-password') {
      setMessage((await api<{ message: string }>('/auth/forgot-password', 'POST', v)).message)
    } else {
      await api('/auth/reset-password', 'POST', { ...v, token: new URLSearchParams(hash.slice(1)).get('token') ?? '' })
      setMessage('Password saved. You can sign in now.')
    }
  }
  const link = 'font-semibold text-leaf underline underline-offset-4'
  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <h1 className="text-3xl">{title}</h1>
      <div className="mt-8">{message ? <Notice kind="ok">{message}</Notice> : <SchemaForm key={mode} columns={1} fields={fields} submit={submit} onSubmit={send} />}</div>
      <p className="mt-7 text-muted">
        {mode === 'login' ? (
          <>New here? <Link className={link} to="/register" state={state}>Create an account</Link><br /><Link className={link} to="/forgot-password">Forgot your password?</Link></>
        ) : (
          <>Already have an account? <Link className={link} to="/login" state={state}>Sign in</Link></>
        )}
      </p>
    </div>
  )
}
