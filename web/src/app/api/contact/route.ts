import { CONTACT_TURNSTILE_ACTION, getContactConfig } from "@/lib/contact"
import { readBoundedBytes } from "@/lib/read-bounded-bytes"

const MAX_TOKEN_BYTES = 2048

function reply(body: { email: string } | { error: string }, status: number) {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request) {
	const config = getContactConfig()
	if (!config) return reply({ error: "Email contact is currently unavailable." }, 503)

	const body = await readBoundedBytes(request, MAX_TOKEN_BYTES)
	const token = body && new TextDecoder().decode(body).trim()
	if (!token) return reply({ error: "A verification token is required." }, 400)

	try {
		const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
			method: "POST",
			body: new URLSearchParams({ secret: config.secretKey, response: token }),
			cache: "no-store",
			signal: AbortSignal.timeout(5000),
		})
		if (!response.ok) return reply({ error: "Verification is currently unavailable." }, 503)

		const result = (await response.json()) as { success?: boolean; action?: string; hostname?: string }
		if (result.success !== true || result.action !== CONTACT_TURNSTILE_ACTION || result.hostname !== config.hostname) {
			return reply({ error: "Verification failed." }, 403)
		}
	} catch {
		return reply({ error: "Verification is currently unavailable." }, 503)
	}

	return reply({ email: config.email }, 200)
}
