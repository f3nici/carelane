import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { freshDb } from './helpers/db.js'

// On-the-fly PDF exports (incident report, participant full-record export.zip)
// render the decrypted health record into a plaintext PDF under uploads/pdfs.
// They are one-shot downloads with nothing in the DB pointing at them, so the
// rendered file must be removed once it has been sent — otherwise every export
// leaves another unencrypted copy of the record on disk (and in every backup).

let app, agent, csrf, clientId, pdfDir

const listPdfs = () => (fs.existsSync(pdfDir) ? fs.readdirSync(pdfDir) : [])

/** Buffer a binary response body so supertest waits for the whole stream. */
const binary = (res, cb) => {
  const chunks = []
  res.on('data', c => chunks.push(c))
  res.on('end', () => cb(null, Buffer.concat(chunks)))
}

beforeAll(async () => {
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'carelane-pdf-cleanup-'))
  process.env.UPLOAD_PATH = uploads
  pdfDir = path.join(uploads, 'pdfs')
  await freshDb()
  const { seed } = await import('../server/db/seed.js')
  seed()
  const { createApp } = await import('../server/app.js')
  app = createApp()
  agent = request.agent(app)
  const login = await agent.post('/api/v1/auth/login').send({ username: 'admin', password: 'changeme' })
  csrf = login.body.data.csrf_token
  clientId = (await agent.post('/api/v1/clients').set('x-csrf-token', csrf)
    .send({ first_name: 'Pdf', last_name: 'Subject', ndis_number: '430000099' })).body.data.id
}, 30000)

describe('one-shot PDF exports leave no plaintext copy on disk', () => {
  it('removes the rendered incident PDF after download', async () => {
    const id = (await agent.post('/api/v1/incidents').set('x-csrf-token', csrf).send({
      client_id: clientId, incident_date: '2026-06-01', description: 'Fell in the bathroom.'
    })).body.data.id
    const before = listPdfs()
    const res = await agent.get(`/api/v1/incidents/${id}/export.pdf`).buffer(true).parse(binary)
    expect(res.status).toBe(200)
    expect(res.body.subarray(0, 4).toString()).toBe('%PDF')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(listPdfs()).toEqual(before)
  })

  it('removes the rendered summary PDF after the export.zip download', async () => {
    const before = listPdfs()
    const res = await agent.get(`/api/v1/clients/${clientId}/export.zip`).buffer(true).parse(binary)
    expect(res.status).toBe(200)
    expect(res.body.subarray(0, 2).toString()).toBe('PK')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(listPdfs()).toEqual(before)
  })
})
