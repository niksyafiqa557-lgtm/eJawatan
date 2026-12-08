type JsonRecord = Record<string, unknown>

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function requiredSecret(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing function secret: ${name}`)
  return value
}

function escapeHtml(value: string) {
  const escapedCharacters: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }
  return value.replace(/[&<>"']/g, (character) => escapedCharacters[character])
}

function eventHash(applicationId: string, details: string) {
  return crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${applicationId}\nDIPANGGIL TEMU DUGA\n${details}`),
  ).then((digest) =>
    [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  )
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=minimal',
  }
}

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function updateEmailLog(
  supabaseUrl: string,
  serviceKey: string,
  eventKey: string,
  changes: Record<string, unknown>,
) {
  const query = new URLSearchParams({ event_key: `eq.${eventKey}` })
  const response = await fetch(`${supabaseUrl}/rest/v1/interview_email_log?${query}`, {
    method: 'PATCH',
    headers: serviceHeaders(serviceKey),
    body: JSON.stringify(changes),
  })
  if (!response.ok) throw new Error(`Could not update email log (${response.status})`)
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)

  const webhookSecret = Deno.env.get('WEBHOOK_SECRET')
  if (!webhookSecret) return jsonResponse({ error: 'Webhook secret is not configured' }, 500)
  if (request.headers.get('x-webhook-secret') !== webhookSecret) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }

  let payload: JsonRecord
  try {
    const body: unknown = await request.json()
    if (!isJsonRecord(body)) return jsonResponse({ error: 'Invalid webhook JSON' }, 400)
    payload = body
  } catch {
    return jsonResponse({ error: 'Invalid webhook JSON' }, 400)
  }

  if (payload.type !== 'UPDATE' || payload.table !== 'permohonan' || payload.schema !== 'public') {
    return jsonResponse({ ignored: true })
  }

  const application = payload.record
  const previous = isJsonRecord(payload.old_record) ? payload.old_record : {}
  if (!isJsonRecord(application)) return jsonResponse({ error: 'Webhook record is missing' }, 400)

  const applicationId = application.id
  if (typeof applicationId !== 'string' || application.keputusan !== null) {
    return jsonResponse({ ignored: true })
  }

  const details = typeof application.catatan === 'string' ? application.catatan.trim() : ''
  const recipient = application.emel
  const hasInterviewUpdate =
    application.status === 'DIPANGGIL TEMU DUGA' &&
    (previous.status !== application.status || previous.catatan !== application.catatan)

  if (!hasInterviewUpdate) return jsonResponse({ ignored: true })
  if (
    !details ||
    details === 'Permohonan anda telah direkodkan dalam Sistem e-Perjawatan MDPP. Sila semak status permohonan secara berkala.'
  ) {
    return jsonResponse({ error: 'Add interview details to catatan before inviting the applicant' }, 422)
  }
  if (typeof recipient !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return jsonResponse({ error: 'Applicant email address is missing or invalid' }, 422)
  }

  let supabaseUrl: string
  let serviceKey: string
  let resendKey: string
  let emailFrom: string
  try {
    supabaseUrl = requiredSecret('SUPABASE_URL').replace(/\/+$/, '')
    serviceKey = requiredSecret('SUPABASE_SERVICE_ROLE_KEY')
    resendKey = requiredSecret('RESEND_API_KEY')
    emailFrom = requiredSecret('EMAIL_FROM')
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Function configuration is missing')
    return jsonResponse({ error: 'Email service is not configured' }, 500)
  }

  const eventKey = await eventHash(applicationId, details)
  let claimed = false

  try {
    const claimResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/claim_interview_email`, {
      method: 'POST',
      headers: serviceHeaders(serviceKey),
      body: JSON.stringify({
        p_event_key: eventKey,
        p_application_id: applicationId,
      }),
    })
    if (!claimResponse.ok) throw new Error(`Could not claim email event (${claimResponse.status})`)
    claimed = await claimResponse.json() === true
    if (!claimed) return jsonResponse({ ignored: true, reason: 'Already sent or in progress' })

    const name = typeof application.nama === 'string' && application.nama ? application.nama : 'Pemohon'
    const reference = typeof application.ref_no === 'string' ? application.ref_no : ''
    const jobCode = typeof application.jawatan_1 === 'string' ? application.jawatan_1 : ''
    const safeDetails = escapeHtml(details).replace(/\r?\n/g, '<br>')
    const safeName = escapeHtml(name)
    const safeReference = escapeHtml(reference)
    const safeJobCode = escapeHtml(jobCode)

    const emailResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': eventKey,
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [recipient],
        subject: 'Panggilan Temu Duga - Permohonan Jawatan MDPP',
        text: [
          `Assalamualaikum ${name},`,
          '',
          'Anda dipanggil menghadiri temu duga bagi permohonan jawatan anda.',
          `Jawatan: ${jobCode}`,
          `No. rujukan: ${reference}`,
          '',
          'Maklumat temu duga:',
          details,
          '',
          'Sila semak status permohonan anda di portal e-Perjawatan MDPP.',
        ].join('\n'),
        html: `
          <p>Assalamualaikum ${safeName},</p>
          <p>Anda dipanggil menghadiri temu duga bagi permohonan jawatan anda.</p>
          <p><strong>Jawatan:</strong> ${safeJobCode}<br><strong>No. rujukan:</strong> ${safeReference}</p>
          <p><strong>Maklumat temu duga:</strong></p>
          <p style="white-space:pre-wrap">${safeDetails}</p>
          <p>Sila semak status permohonan anda di portal e-Perjawatan MDPP.</p>
        `,
      }),
    })

    if (!emailResponse.ok) throw new Error(`Email provider returned HTTP ${emailResponse.status}`)

    await updateEmailLog(supabaseUrl, serviceKey, eventKey, {
      status: 'sent',
      sent_at: new Date().toISOString(),
      last_error: null,
    })
    return jsonResponse({ sent: true })
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'Unknown email error'
    console.error(`Interview email failed: ${message}`)

    if (claimed) {
      try {
        await updateEmailLog(supabaseUrl, serviceKey, eventKey, {
          status: 'failed',
          last_error: message,
        })
      } catch (logError) {
        console.error(logError instanceof Error ? logError.message : 'Could not save email failure')
      }
    }

    return jsonResponse({ error: 'Interview email could not be sent' }, 502)
  }
})
