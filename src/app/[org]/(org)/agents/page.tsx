import { getTranslations } from "@/lib/i18n/server"
import { headers } from "next/headers"
import Link from "next/link"

import { PageHeader } from "@/components/page-header"
import { buttonVariants } from "@/components/ui/button"
import { personalEdition } from "@/lib/edition"
import { EXAMPLE_PROMPTS } from "@/lib/mcp/example-prompts"
import {
  claudeCodeCommand,
  claudeCodePluginCommand,
  codexCommand,
  cursorInstallLink,
  PLUGIN_SERVER_URL,
  vscodeInstallLink,
} from "@/lib/mcp/install-links"
import { MCP_PATH } from "@/lib/mcp/origin"
import { agentSignInAvailable } from "@/lib/mcp/sign-in"
import { originFromHeaders } from "@/lib/origin"
import type { ToolGroup } from "@/lib/mcp/tool"
import { tools } from "@/lib/mcp/tools"
import { getOrgContext } from "@/lib/orgs"
import { docsUrl } from "@/lib/source"

import { CopyField, PromptField } from "./copy-field"

export async function generateMetadata() {
  const translate = await getTranslations()
  return { title: translate("Connect an agent") }
}

const GROUPS: ToolGroup[] = ["Workspaces and projects", "Documents", "Pages", "Whiteboards", "GitHub and embeds"]

// `wide` is for a client whose instructions hold a command too long for half
// the page.
function Client({ name, wide, children }: { name: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`flex flex-col gap-3 rounded-xl border border-rule bg-sheet p-5 ${wide ? "sm:col-span-2" : ""}`}>
      <h3 className="font-medium">{name}</h3>
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-graphite">{children}</div>
    </section>
  )
}

export default async function AgentsPage({ params }: PageProps<"/[org]/agents">) {
  const translate = await getTranslations()

  const { org: slug } = await params
  const { org, role } = await getOrgContext(slug)
  const url = `${originFromHeaders(await headers())}${MCP_PATH}`

  // The sidebar leaves this page out on such a server; a saved link still
  // lands here, and is told why nothing below would work.
  if (!(await agentSignInAvailable()))
    return (
      <main id="main" className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-10">
        <PageHeader eyebrow={org.name} title={translate("Connect an agent")} />
        <p className="max-w-xl text-sm leading-relaxed text-graphite">
          {translate("Agents cannot sign in to this server: it does not have Supabase's OAuth server switched on. Whoever runs it can switch it on, as")}{" "}
          <a href={docsUrl("MCP.md", "turning-it-on")} className="font-medium text-ink underline underline-offset-4">
            {translate("the MCP guide")}
          </a>{" "}
          {translate("describes.")}
        </p>
      </main>
    )

  return (
    <main id="main" className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-10">
      <PageHeader
        eyebrow={org.name}
        title={translate("Connect an agent")}
        description={translate("Claude, ChatGPT, Cursor, or anything else that speaks the Model Context Protocol can read and edit Subcanvas as you. Add this address, sign in, approve. There is no key to copy.")}
      />
      <p className="-mt-4 text-sm text-graphite">
        {translate("The agents you have approved are listed in")}{" "}
        <Link href={`/${slug}/settings/profile#profile-agents`} className="font-medium text-ink underline underline-offset-4">
          {translate("Settings → Profile")}
        </Link>
        {translate(", where you can disconnect any of them.")}
      </p>

      <div className="flex flex-col gap-2">
        <h2 className="font-mono text-xs tracking-wide text-graphite uppercase">{translate("Server address")}</h2>
        <CopyField label={translate("the server address")} value={url} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Client name="Claude Code" wide>
          {!personalEdition && <>
          <p>
            {translate("Install the Subcanvas plugin. It brings the server and a skill for drawing whiteboards people can read. Then type") + " "}<code className="font-mono">/mcp</code>{translate("in Claude Code and sign in.")}
          </p>
          <CopyField label={translate("the Claude Code plugin command")} value={claudeCodePluginCommand()} />
          {url === PLUGIN_SERVER_URL ? (
            <p>{translate("Or add only the server:")}</p>
          ) : (
            <p>
              {translate("The plugin connects to subcanvas.app. To connect to this server, run this as well, and turn the plugin's own server off in") + " "}<code className="font-mono">/mcp</code>{translate(". Without the plugin, this alone connects Claude Code.")}
            </p>
          )}
          </>}
          <CopyField label={translate("the Claude Code command")} value={claudeCodeCommand(url)} />
        </Client>
        <Client name="Codex" wide>
          <p>
            {translate("Run this: the first part adds the server, the second signs in. The Codex CLI, its IDE extension and the ChatGPT desktop app share the result.")}
          </p>
          <CopyField label={translate("the Codex command")} value={codexCommand(url)} />
        </Client>
        <Client name="Cursor">
          <p>{translate("Opens Cursor with the server filled in. Choose Install, then sign in when Cursor asks.")}</p>
          <a href={cursorInstallLink(url)} className={buttonVariants({ className: "self-start" })}>
            {translate("Add to Cursor")}
          </a>
        </Client>
        <Client name="VS Code">
          <p>{translate("Opens VS Code with the server filled in. Choose Install, then allow the sign-in.")}</p>
          <a href={vscodeInstallLink(url)} className={buttonVariants({ className: "self-start" })}>
            {translate("Add to VS Code")}
          </a>
        </Client>
        <Client name="Claude (claude.ai and desktop)">
          <p>
            {translate("Open Customize, then Connectors. Click +, choose “Add custom connector”, paste the server address, and click Add. On a Team or Enterprise plan an owner adds it first, under Organization settings, Connectors.")}
          </p>
        </Client>
        <Client name="ChatGPT">
          <p>
            {translate("Turn on Developer mode in Settings, under Security and login. Then add a new app with +, give it a name, choose “Public endpoint”, and paste the server address.")}
          </p>
        </Client>
        <Client name="Anything else">
          <p>
            {translate("Add a remote (streamable HTTP) server with the address above. The client finds the sign-in by itself. No API key or header is needed.")}
          </p>
        </Client>
      </div>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">{translate("What to ask your agent")}</h2>
          <p className="max-w-xl text-sm leading-relaxed text-graphite">
            {translate("Once it is connected, ask in plain words. A few things it does well:")}
          </p>
        </div>
        <ol className="flex flex-col gap-3">
          <PromptField title={translate("Draw a flowchart in an existing whiteboard")} prompt={translate("In this whiteboard [paste your whiteboard link], draw an order flow from inquiry to quote, payment and shipment. Add a nested whiteboard to the quote node with the detailed steps. Keep my existing nodes.")} />
          {EXAMPLE_PROMPTS.map(({ title, prompt }) => (
            <PromptField key={title} title={translate(title)} prompt={translate(prompt)} />
          ))}
        </ol>
      </section>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">{translate("What an agent can do here")}</h2>
          <p className="max-w-xl text-sm leading-relaxed text-graphite">
            {translate("Exactly what you can, and no more: it acts with your role in each workspace")}
            {role === "viewer" ? translate(", so in this one it can read but not change anything") : ""}{translate(". Its edits merge with what people are typing and show up live. Members and billing stay with you.")}
          </p>
        </div>
        {GROUPS.map((group) => (
          <section key={group} className="flex flex-col gap-2">
            <h3 className="font-mono text-xs tracking-wide text-graphite uppercase">{translate(group)}</h3>
            <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {tools
                .filter((tool) => tool.group === group)
                .map((tool) => (
                  <li key={tool.name} className="flex items-baseline justify-between gap-3">
                    <span>{translate(tool.title)}</span>

                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  )
}
