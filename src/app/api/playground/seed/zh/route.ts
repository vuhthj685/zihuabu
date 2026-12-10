import { shopSeed } from "@/lib/playground/shop-seed"

export const dynamic = "force-static"

export async function GET() {
  return Response.json(await shopSeed(true))
}
