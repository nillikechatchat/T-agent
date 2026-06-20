export async function api<T>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(txt || `请求失败 (${res.status})`)
  }
  return res.json() as Promise<T>
}
