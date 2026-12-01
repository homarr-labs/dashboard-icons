import { randomUUID } from "node:crypto"
import { setTimeout } from "node:timers/promises"

const RELEASE_ID = /^[a-f0-9]{40}-[0-9]+-[0-9]+$/
const ATTEMPTS = 12
const RETRY_INTERVAL_MS = 5_000
const REQUEST_TIMEOUT_MS = 8_000
const ASSET_CONCURRENCY = 6
const PUBLIC_ORIGINS = ["https://dashboardicons.com", "https://www.dashboardicons.com"]
const CONTENT_TYPES = {
	page: "text/html",
	marker: "text/plain",
	js: /^(?:application|text)\/javascript$/,
	css: "text/css",
}
const expected = process.env.EXPECTED_WEB_RELEASE ?? ""
if (!RELEASE_ID.test(expected)) throw new Error("EXPECTED_WEB_RELEASE must contain the build revision, run ID, and attempt")

const origins = process.argv.slice(2)
if (!origins.length) origins.push(...PUBLIC_ORIGINS)

async function probe(url, kind, failures) {
	const expectedType = CONTENT_TYPES[kind]
	const headers = { Accept: typeof expectedType === "string" ? expectedType : "*/*" }
	// Probe the ordinary page URL so a stale visitor-facing cache can fail the check.
	if (kind === "marker") headers["Cache-Control"] = "no-cache"
	const options = { headers, redirect: "manual", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
	let label = `${url.host} ${url.pathname}`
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
		if (response.status !== 200) {
			await response.body?.cancel()
			failures.push(`${label}: HTTP ${response.status}`)
			return
		}
		const contentType = response.headers.get("content-type") ?? ""
		const mimeType = contentType.split(";")[0].trim().toLowerCase()
		const typeMatches = typeof expectedType === "string" ? mimeType === expectedType : expectedType.test(mimeType)
		if (!typeMatches) {
			await response.body?.cancel()
			failures.push(`${label}: unexpected content type`)
			return
		}
		if (kind === "js" || kind === "css") {
			if ((await response.arrayBuffer()).byteLength === 0) failures.push(`${label}: empty asset`)
			return
		}
		const body = await response.text()
		let observed = body.trim()
		if (kind === "page") observed = body.match(/^\s*(?:<!doctype html>\s*)?<html\b[^>]*\sdata-web-release="([^"]+)"/i)?.[1] ?? ""
		if (observed === expected) return body
		if (RELEASE_ID.test(observed)) failures.push(`${label}: served release ${observed}`)
		else failures.push(`${label}: release marker missing or invalid`)
	} catch (error) {
		failures.push(`${label}: ${error.message}`)
	}
}

async function verifyOrigin(origin, nonce) {
	const failures = []
	const [html] = await Promise.all([
		probe(new URL("/icons", origin), "page", failures),
		probe(new URL(`/.well-known/dashboard-icons-build/${expected}.txt?probe=${nonce}`, origin), "marker", failures),
	])
	if (!html || failures.length) return failures

	const assets = new Map()
	for (const tag of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
		const asset = tag[0].match(/\s(?:src|href)=["'](\/_next\/static\/[a-z0-9_./-]+\.(js|css))["']/i)
		if (asset) assets.set(asset[1], asset[2].toLowerCase())
	}
	if (![...assets.values()].includes("js")) return [`${new URL(origin).host} /icons: no linked JavaScript assets`]
	const links = [...assets]
	for (let offset = 0; offset < links.length; offset += ASSET_CONCURRENCY) {
		await Promise.all(
			links.slice(offset, offset + ASSET_CONCURRENCY).map(([path, kind]) => probe(new URL(path, origin), kind, failures)),
		)
	}
	return failures
}

console.log(`Verifying public frontend release ${expected}`)
let failures = []
for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
	const nonce = randomUUID()
	failures = (await Promise.all(origins.map((origin) => verifyOrigin(origin, nonce)))).flat()
	if (!failures.length) {
		console.log(`Verified the public Icons page, release marker and linked assets on ${origins.map((origin) => new URL(origin).host).join(", ")}`)
		break
	}
	console.warn(`Attempt ${attempt}/${ATTEMPTS}: ${failures.join(" | ")}`)
	if (attempt < ATTEMPTS) await setTimeout(RETRY_INTERVAL_MS)
}

if (failures.length) {
	console.error("The expected frontend release is not publicly verified")
	process.exitCode = 1
}
