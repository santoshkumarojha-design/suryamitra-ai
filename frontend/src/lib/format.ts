export const num = (v: number, digits = 0) =>
  v.toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: 0 })

export const rupees = (v: number) =>
  v.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })

/** The API stores naive UTC timestamps. */
export const dateTime = (iso: string) =>
  new Date(/[Z+]/.test(iso.slice(10)) ? iso : `${iso}Z`).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

export const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

export const clock = (hours: number) => {
  const m = Math.round(hours * 60) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Today in the visitor's own time zone, as YYYY-MM-DD. */
export const today = (offsetDays = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
export const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8]
