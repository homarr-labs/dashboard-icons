import { randomUUID } from "node:crypto"
import { setTimeout } from "node:timers/promises"

const RELEASE_ID = /^[a-f0-9]{40}-[0-9]+-[0-9]+$/
const ATTEMPTS = 12
const RETRY_INTERVAL_MS = 5_000
const REQUEST_TIMEOUT_MS = 8_000
const PUBLIC_ORIGINS = ["https://dashboardicons.com", "https://www.dashboardicons.com"]
const expected = process.env.EXPECTED_WEB_RELEASE ?? ""
if (!RELEASE_ID.test(expected)) throw new Error("EXPECTED_WEB_RELEASE must contain the build revision, run ID, and attempt")

const origins = process.argv.slice(2)
if (!origins.length) origins.push(...PUBLIC_ORIGINS)

async function probe(url, kind) {
	const accept = kind === "page" ? "text/html" : "text/plain"
	const headers = { Accept: accept }
	// Probe the ordinary page URL so a stale visitor-facing cache can fail the check.
	if (kind === "asset") headers["Cache-Control"] = "no-cache"
	const options = { headers, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
	let label = `${url.host} ${kind}`
	try {
		let response = await fetch(url, options)
		if (response.status >= 300 && response.status < 400) {
			const location = response.headers.get("location")
			const canonical = new URL(url.pathname + url.search, origins[0])
			if (location && url.href !== canonical.href && new URL(location, url).href === canonical.href) {
				await response.body?.cancel()
				response = await fetch(canonical, options)
			}
		}
		const cache = response.headers.get("cf-cache-status")
		if (cache && /^[A-Z-]+$/.test(cache)) label += ` (Cloudflare ${cache})`
		if (!response.ok) {
			await response.body?.cancel()
			return `${label}: HTTP ${response.status}`
		}
		const contentType = response.headers.get("content-type") ?? ""
		if (response.status !== 200 || !contentType.toLowerCase().startsWith(accept)) {
			await response.body?.cancel()
			return `${label}: expected a ${accept} HTTP 200 response`
		}
		const body = await response.text()
		let observed = body.trim()
		if (kind === "page") observed = body.match(/^\s*(?:<!doctype html>\s*)?<html\b[^>]*\sdata-web-release="([^"]+)"/i)?.[1] ?? ""
		if (observed === expected) return null
		if (RELEASE_ID.test(observed)) return `${label}: served release ${observed}`
		return `${label}: release marker missing or invalid`
	} catch (error) {
		return `${label}: ${error.message}`
	}
}

console.log(`Verifying public frontend release ${expected}`)
let failures = []
for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
	const nonce = randomUUID()
	failures = (
		await Promise.all(
			origins.flatMap((origin) => [
				probe(new URL("/icons", origin), "page"),
				probe(new URL(`/.well-known/dashboard-icons-build/${expected}.txt?probe=${nonce}`, origin), "asset"),
			]),
		)
	).filter(Boolean)
	if (!failures.length) {
		console.log(`Verified the public Icons page and release asset on ${origins.map((origin) => new URL(origin).host).join(", ")}`)
		break
	}
	console.warn(`Attempt ${attempt}/${ATTEMPTS}: ${failures.join(" | ")}`)
	if (attempt < ATTEMPTS) await setTimeout(RETRY_INTERVAL_MS)
}

if (failures.length) {
	console.error("The expected frontend release is not publicly verified")
	process.exitCode = 1
}
