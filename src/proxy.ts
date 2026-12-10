import { NextResponse, type NextRequest } from "next/server"

import { personalEdition } from "@/lib/edition"

import { updateSession } from "@/lib/supabase/proxy"

export async function proxy(request: NextRequest) {
  if (personalEdition) {
    const path = request.nextUrl.pathname
    if (path === "/" || path === "/try" || path.startsWith("/try/") || path.startsWith("/source/") || path === "/device" || path === "/api/device") {
      return NextResponse.next()
    }
    if (path === "/login" || path.startsWith("/invite/") || path === "/auth/password" || path === "/auth/callback") {
      const target = request.nextUrl.clone()
      target.pathname = "/device"
      target.search = ""
      return NextResponse.redirect(target, request.method === "GET" ? 307 : 303)
    }
  }
  return updateSession(request)
}

export const config = {
  matcher: [
    // Error reports (api/errors) need no session, and a page that fails
    // should not cost a sign-in check per report. Nor does the playground's
    // example (api/playground), which is the same for everyone.
    "/((?!_next/static|_next/image|favicon.ico|api/errors|api/playground|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
