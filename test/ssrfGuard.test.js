import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { isPrivateHost, isPublicHttpUrl } from '@carelane/core'
import { freshDb } from './helpers/db.js'

// The outbound-URL SSRF guard must recognise every spelling of a private address
// that the WHATWG URL parser (and so `fetch`) will actually connect to. URL
// normalises an IPv4-mapped IPv6 literal to hex (`[::ffff:127.0.0.1]` becomes
// `[::ffff:7f00:1]`), which the dotted-quad check alone does not catch.

describe('isPrivateHost / isPublicHttpUrl', () => {
  it('rejects IPv4-mapped IPv6 literals in the hex form URL normalises them to', () => {
    expect(isPrivateHost('::ffff:7f00:1')).toBe(true) // 127.0.0.1
    expect(isPrivateHost('[::ffff:a9fe:a9fe]')).toBe(true) // 169.254.169.254
    expect(isPrivateHost('0:0:0:0:0:ffff:a00:1')).toBe(true) // 10.0.0.1
    expect(isPublicHttpUrl('http://[::ffff:169.254.169.254]/')).toBe(false)
    expect(isPublicHttpUrl('http://[::ffff:127.0.0.1]:8080/')).toBe(false)
    expect(isPublicHttpUrl('http://[0:0:0:0:0:ffff:7f00:1]/')).toBe(false)
  })

  it('rejects IPv4-compatible and NAT64-embedded private addresses', () => {
    expect(isPrivateHost('::7f00:1')).toBe(true)
    expect(isPrivateHost('64:ff9b::a9fe:a9fe')).toBe(true)
  })

  it('still treats ordinary public hosts as public', () => {
    expect(isPublicHttpUrl('https://ntfy.sh')).toBe(true)
    expect(isPrivateHost('2606:4700:4700::1111')).toBe(false)
    expect(isPrivateHost('::ffff:808:808')).toBe(false) // 8.8.8.8
    expect(isPrivateHost('93.184.216.34')).toBe(false)
  })
})

describe('ntfyService outbound request', () => {
  let ntfy, settingsService, fetchMock

  beforeAll(async () => {
    await freshDb()
    settingsService = await import('../server/services/settingsService.js')
    ntfy = await import('../server/services/ntfyService.js')
  })

  beforeEach(() => {
    fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({}) }))
    global.fetch = fetchMock
  })

  it('refuses a stored IPv4-mapped IPv6 metadata URL without sending', async () => {
    // A value persisted directly (bypassing the settings validator) must still be
    // refused at send time.
    settingsService.updateSettings({ ntfy_enabled: 1, ntfy_topic: 't', ntfy_server_url: 'http://[::ffff:a9fe:a9fe]' })
    const res = await ntfy.publish({ message: 'x' })
    expect(res.ok).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not follow redirects (a public server could bounce the request inward)', async () => {
    settingsService.updateSettings({ ntfy_enabled: 1, ntfy_topic: 't', ntfy_server_url: 'https://93.184.216.34' })
    const res = await ntfy.publish({ message: 'x' })
    expect(res.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1].redirect).toBe('error')
  })
})
