import { api } from '../lib/api'
import { SchemaForm, type FieldSpec } from './SchemaForm'

const FIELDS: FieldSpec[] = [
  { name: 'name', label: 'Name', maxLength: 120, autoComplete: 'name' },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
  { name: 'message', label: 'Message', type: 'textarea', minLength: 10, maxLength: 4000, wide: true },
]

export const ContactForm = () => (
  <SchemaForm fields={FIELDS} submit="Send message" done="Message sent." resetOnDone onSubmit={(v) => api('/contact', 'POST', v)} />
)
