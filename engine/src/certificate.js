// TLS leaf certificate details (docs/certificate.md).
//
// A direct Node TLS handshake to the site host/port; no HTTP request and no
// cookies are sent. `authorized` is Node's system-trust result, not Chrome's
// certificate/CT state (the engine's Chrome may show an interstitial).
import net from 'node:net'
import tls from 'node:tls'

export const CERTIFICATE_TIMEOUT_MS = 5000

function isoDate(value) {
  if (!value) return ''
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString()
}

/** Connect to host:port and read the leaf certificate (5s timeout). */
export function readLeafCertificate({ host, port = 443, servername = host, timeoutMs = CERTIFICATE_TIMEOUT_MS } = {}) {
  const targetHost = String(host || '').trim()
  if (!targetHost) return Promise.reject(new Error('missing TLS host'))
  const targetPort = Number(port) || 443
  return new Promise((resolvePromise, reject) => {
    let settled = false
    const socket = tls.connect({
      host: targetHost,
      port: targetPort,
      // SNI must be a hostname; IP addresses omit it.
      servername: net.isIP(targetHost) ? undefined : String(servername || targetHost),
      rejectUnauthorized: false,
      timeout: timeoutMs,
    })
    const timer = setTimeout(() => finish(new Error('TLS certificate lookup timed out')), timeoutMs + 250)
    function cleanup() {
      clearTimeout(timer)
      socket.removeAllListeners()
      socket.destroy()
    }
    function finish(error, value) {
      if (settled) return
      settled = true
      cleanup()
      if (error) reject(error)
      else resolvePromise(value)
    }
    socket.once('secureConnect', () => {
      try {
        const cert = socket.getPeerCertificate(true)
        if (!cert || !cert.subject || Object.keys(cert.subject).length === 0) {
          finish(new Error('no TLS certificate received'))
          return
        }
        finish(null, {
          authorized: socket.authorized === true,
          subject: cert.subject,
          issuer: cert.issuer,
          validFrom: cert.validFrom || isoDate(cert.valid_from),
          validTo: cert.validTo || isoDate(cert.valid_to),
          serialNumber: String(cert.serialNumber || ''),
          fingerprint256: String(cert.fingerprint256 || ''),
          subjectAltName: String(cert.subjectaltname || ''),
        })
      } catch (error) {
        finish(error)
      }
    })
    socket.once('timeout', () => finish(new Error('TLS certificate lookup timed out')))
    socket.once('error', (error) => finish(error))
  })
}
