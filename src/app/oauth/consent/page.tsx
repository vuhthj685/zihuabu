import { getTranslations } from "@/lib/i18n/server"
import { redirect } from "next/navigation"

import { AuthShell } from "@/components/auth-shell"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { requireUser } from "@/lib/auth"

import { ConsentForm, SignOutInstead } from "./consent-form"

export async function generateMetadata() {
  const translate = await getTranslations()
  return { title: translate("Connect an app") }
}

// Where Supabase Auth, as the OAuth server, sends a person to approve an
// MCP client (docs/MCP.md). Supabase keeps the request; this page shows it
// and records the answer. The path is set in the project's OAuth server
// settings and in supabase/config.toml.
export default async function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  const translate = await getTranslations()

  const { authorization_id: authorizationId } = await searchParams
  if (typeof authorizationId !== "string") return <Invalid />

  const { supabase, user } = await requireUser(
    `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`
  )
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)
  if (error || !data) return <Invalid />
  // Already approved for this client: Supabase skips the question.
  if ("redirect_url" in data) redirect(data.redirect_url)

  // Anyone can register a client under any name, so the name alone proves
  // nothing. Where the code will be sent is what identifies the app.
  const destination = new URL(data.redirect_uri)
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(destination.hostname)

  return (
    <AuthShell>
      <Card className="w-full">
        <CardHeader>
          <CardTitle>{translate("Let") + " "}{data.client.name}{translate("use Subcanvas as you?")}</CardTitle>
          <CardDescription>
            {translate("You are signed in as") + " "}{user.email}{translate(". Not you?") + " "}<SignOutInstead authorizationId={authorizationId} />{translate("and connect again from the app.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          <p>
            {translate("It will be able to read and change everything you can, in every workspace you belong to: projects, whiteboards, and pages. It cannot manage members or billing, and it never sees your password.")}
          </p>
          <p className="text-muted-foreground">
            {local
              ? translate("It is an app running on this computer.")
              : translate("It will be connected through {0}.", destination.host)}{" "}
            {translate("Only continue if you started this from an app you trust.")}
          </p>
          <ConsentForm authorizationId={authorizationId} clientName={data.client.name} />
        </CardContent>
      </Card>
    </AuthShell>
  )
}

async function Invalid() {
  const translate = await getTranslations()

  return (
    <AuthShell>
      <Card className="w-full">
        <CardHeader>
          <CardTitle>{translate("This request is no longer valid")}</CardTitle>
          <CardDescription>
            {translate("It may have expired or already been answered. Start again from the app you are connecting.")}
          </CardDescription>
        </CardHeader>
      </Card>
    </AuthShell>
  )
}
