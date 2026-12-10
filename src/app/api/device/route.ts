import { createHash, randomBytes } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"

import { personalEdition } from "@/lib/edition"
import { requestOrigin } from "@/lib/origin"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } })

export async function POST(request: NextRequest) {
  const ownerId = process.env.SUBCANVAS_OWNER_ID
  if (!personalEdition || !ownerId) return reply({}, 404)
  const origin = process.env.SUBCANVAS_ORIGIN || requestOrigin(request)
  if (request.headers.get("origin") !== origin) return reply({}, 403)

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return reply({}, 400)
  }
  const token = input && typeof input === "object" && "token" in input ? input.token : undefined
  const supabase = await createClient()

  if (token === undefined) {
    const { data } = await supabase.auth.getUser()
    if (data.user?.id !== ownerId) return reply({}, 403)
    const value = randomBytes(32).toString("base64url")
    const { error } = await createAdminClient().rpc("issue_device_link", {
      p_user_id: ownerId,
      p_token_hash: createHash("sha256").update(value).digest("hex"),
    })
    if (error) return reply({}, 503)
    return reply({ url: `${origin}/device#${value}` })
  }

  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return reply({}, 400)
  const admin = createAdminClient()
  const { data: accepted, error } = await admin.rpc("consume_device_link", {
    p_user_id: ownerId,
    p_token_hash: createHash("sha256").update(token).digest("hex"),
  })
  if (error) return reply({}, 503)
  if (!accepted) return reply({}, 410)

  const { data } = await admin.auth.admin.getUserById(ownerId)
  if (!data.user?.email) return reply({}, 503)
  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: data.user.email })
  if (link.error) return reply({}, 503)

  // The browser only receives its ordinary session. The provider's magic link and the admin key stay here.
  const session = await supabase.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: "email" })
  if (session.error || session.data.user?.id !== ownerId) return reply({}, 503)
  return reply({ ok: true })
}
