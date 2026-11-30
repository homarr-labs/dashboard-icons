import { NextResponse } from "next/server"
import { getMetadataSnapshot } from "@/lib/icons/service"

export async function GET() {
	try {
		const { data, retryAfter } = await getMetadataSnapshot()
		let cacheControl = "no-store"
		if (retryAfter === undefined) cacheControl = "public, max-age=300"
		return NextResponse.json({ names: Object.keys(data) }, { headers: { "Cache-Control": cacheControl } })
	} catch {
		return NextResponse.json(
			{ error: "The Icon catalog is temporarily unavailable." },
			{
				status: 503,
				headers: { "Cache-Control": "no-store" },
			},
		)
	}
}
