export type FieldError = { field: string; message: string }

export class ApiError extends Error {
  status: number
  errors: FieldError[]
  constructor(status: number, message: string, errors: FieldError[] = []) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

function toError(status: number, body: unknown): ApiError {
  const b = (body ?? {}) as { detail?: unknown; errors?: FieldError[] }
  const fallback = status >= 500 ? 'The server is not responding. Try again shortly.' : 'That did not work. Try again.'
  return new ApiError(status, typeof b.detail === 'string' ? b.detail : fallback, b.errors)
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'suryamitra', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'No connection to the server. Check your network and try again.')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) throw toError(res.status, data)
  return data as T
}

/** fetch() cannot report upload progress, so uploads use XMLHttpRequest. */
export function upload<T>(path: string, file: File, fields: Record<string, string>, onProgress: (pct: number) => void) {
  return new Promise<T>((resolve, reject) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.append(k, v)
    form.append('file', file)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api${path}`)
    xhr.setRequestHeader('X-Requested-With', 'suryamitra')
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((100 * e.loaded) / e.total))
    xhr.onload = () => (xhr.status < 300 ? resolve(xhr.response as T) : reject(toError(xhr.status, xhr.response)))
    xhr.onerror = () => reject(new ApiError(0, 'The upload was interrupted. Try again.'))
    xhr.send(form)
  })
}
