import { CONTACT_TURNSTILE_ACTION, getContactConfig } from "@/lib/contact"
import { readBoundedBytes } from "@/lib/read-bounded-bytes"

const MAX_TOKEN_BYTES = 2048

function reply(body: { email: string } | { error: string }, status: number) {
	return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "CDN-Cache-Control": "no-store" } })
}

export async function POST(request: Request) {
	const config = getContactConfig()
	if (!config) return reply({ error: "Email contact is currently unavailable." }, 503)

	const hostname = request.headers.get("host")?.replace(/:\d+$/, "").toLowerCase() ?? new URL(request.url).hostname
	if (!config.hostnames.includes(hostname)) return reply({ error: "Verification failed." }, 403)

	let token: string
	try {
		const body = await readBoundedBytes(request, MAX_TOKEN_BYTES)
		if (!body) return reply({ error: "The verification token is too large." }, 413)
		token = new TextDecoder("utf-8", { fatal: true }).decode(body).trim()
	} catch {
		return reply({ error: "The verification token could not be read." }, 400)
	}
	if (!token) return reply({ error: "A verification token is required." }, 400)

	try {
		const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
			method: "POST",
			body: new URLSearchParams({ secret: config.secretKey, response: token }),
			cache: "no-store",
			signal: AbortSignal.timeout(5000),
		})
		if (!response.ok) return reply({ error: "Verification is currently unavailable." }, 503)

		const result: unknown = await response.json()
		if (
			!result ||
			typeof result !== "object" ||
			!("success" in result && result.success === true) ||
			!("action" in result && result.action === CONTACT_TURNSTILE_ACTION) ||
			!("hostname" in result && result.hostname === hostname)
		) {
			return reply({ error: "Verification failed." }, 403)
		}
	} catch {
		return reply({ error: "Verification is currently unavailable." }, 503)
	}

	return reply({ email: config.email }, 200)
}
