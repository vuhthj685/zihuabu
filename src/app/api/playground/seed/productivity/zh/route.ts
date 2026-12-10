import { courseSeed } from "@/lib/playground/example-course"

export const dynamic = "force-static"

export async function GET() {
  return Response.json(await courseSeed(true))
}
