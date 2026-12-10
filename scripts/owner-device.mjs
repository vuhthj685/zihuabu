// Run locally with a production project's settings to provision or recover its only owner.
import { createHash, randomBytes } from "node:crypto"
import { createClient } from "@supabase/supabase-js"

const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, SUBCANVAS_ORIGIN: origin, SUBCANVAS_OWNER_ID: id } = process.env
if (!url || !key || !origin) throw new Error("Set the database URL, server key and site origin.")
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
let userId = id
if (!userId) {
  const email = process.argv[2]
  if (!email) throw new Error("Pass the owner's email for the first run.")
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { name: "所有者" } })
  if (error) throw error
  userId = data.user.id
  console.log(`SUBCANVAS_OWNER_ID=${userId}`)
}

const activated = await admin.rpc("enable_personal_deployment")
if (activated.error) throw activated.error
const token = randomBytes(32).toString("base64url")
const issued = await admin.rpc("issue_device_link", {
  p_user_id: userId,
  p_token_hash: createHash("sha256").update(token).digest("hex"),
})
if (issued.error) throw issued.error
console.log(`${new URL("/device", origin).href}#${token}`)
