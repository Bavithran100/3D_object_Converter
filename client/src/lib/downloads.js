import { api } from './api'

export async function fetchAuthorizedBlobUrl(endpoint) {
  const response = await api.get(endpoint, { responseType: 'blob' })
  return URL.createObjectURL(response.data)
}

export async function triggerAuthorizedDownload(jobId, format, filenameBase = 'model') {
  const response = await api.get(`/generations/${jobId}/download/${format}`, {
    responseType: 'blob',
  })
  const url = URL.createObjectURL(response.data)
  const cleanName = (filenameBase || 'model')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)

  const link = document.createElement('a')
  link.href = url
  link.download = `${cleanName || 'model'}.${format}`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
