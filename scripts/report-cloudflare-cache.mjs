const zone = process.env.CLOUDFLARE_ZONE_ID
const token = process.env.CLOUDFLARE_API_TOKEN
const dayMs = 86_400_000
const day = process.argv[2] ?? new Date(Date.now() - dayMs).toISOString().slice(0, 10)
const start = new Date(`${day}T00:00:00Z`)

if (process.argv.length > 3 || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== day) {
	throw new Error("Pass one UTC date as YYYY-MM-DD.")
}
const end = new Date(start.getTime() + dayMs)
if (end.getTime() > Date.now()) throw new Error("Choose a completed UTC day.")
if (!zone || !token) throw new Error("Set CLOUDFLARE_ZONE_ID and a zone-scoped CLOUDFLARE_API_TOKEN with Analytics Read.")

// Each filter is sent to Cloudflare. Only aggregate status codes, counts and bytes are returned.
const filters = {
	all: "",
	home: 'clientRequestPath: "/"',
	browse: 'clientRequestPath: "/icons"',
	iconPages: 'clientRequestPath_like: "/icons/%"',
	search: 'clientRequestPath: "/api/icons/search"',
	compactSearch: 'clientRequestPath: "/api/icons/search/compact-v1"',
	shareCards: 'clientRequestPath_like: "/og/%"',
	staticAssets: 'clientRequestPath_like: "/_next/static/%"',
	singleSegmentIcons: 'clientRequestPath_like: "/icons/%", clientRequestPath_notlike: "/icons/%/%", clientRequestPath_notin: ["/icons/", "/icons/directory", "/icons/external"]',
	directoryPages: 'clientRequestPath_like: "/icons/directory/%", clientRequestPath_notlike: "/icons/directory/%/%", clientRequestPath_notin: ["/icons/directory/"]',
}
const limit = 1000
const groups = Object.entries(filters).map(([label, filter]) => `
	${label}: httpRequestsAdaptiveGroups(
		limit: ${limit}
		filter: {
			datetime_geq: $start, datetime_lt: $end, requestSource: "eyeball",
			clientRequestHTTPHost_in: ["dashboardicons.com", "www.dashboardicons.com"]
			${filter}
		}
	) {
		count
		dimensions { cacheStatus edgeResponseStatus originResponseStatus }
		sum { edgeResponseBytes }
	}
`)
const query = `query CacheReport($zone: string!, $start: Time!, $end: Time!) {
	viewer { zones(filter: {zoneTag: $zone}) { ${groups.join("\n")} } }
}`

const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
	method: "POST",
	headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
	body: JSON.stringify({ query, variables: { zone, start: start.toISOString(), end: end.toISOString() } }),
	redirect: "error",
	signal: AbortSignal.timeout(30_000),
})
if (!response.ok) throw new Error(`Cloudflare returned HTTP ${response.status}.`)
const payload = await response.json()
if (payload.errors?.length) throw new Error(payload.errors.map((error) => error.message).join("\n"))
const [result] = payload.data?.viewer?.zones ?? []
if (!result) throw new Error("No analytics returned for this zone.")

function summarize(rows) {
	if (rows.length >= limit) throw new Error("Result may be truncated at the group limit.")
	const summary = { requests: 0, edgeBytes: 0, hitBytes: 0, originResponses: 0, origin2xx: 0, hitsOn4xxOr5xx: 0, cacheStatuses: {} }
	for (const { count, dimensions, sum } of rows) {
		const { cacheStatus, edgeResponseStatus, originResponseStatus } = dimensions
		summary.requests += count
		summary.edgeBytes += sum.edgeResponseBytes
		summary.cacheStatuses[cacheStatus] = (summary.cacheStatuses[cacheStatus] ?? 0) + count
		if (originResponseStatus > 0) summary.originResponses += count
		if (originResponseStatus >= 200 && originResponseStatus < 300) summary.origin2xx += count
		if (cacheStatus === "hit") {
			summary.hitBytes += sum.edgeResponseBytes
			if (edgeResponseStatus >= 400) summary.hitsOn4xxOr5xx += count
		}
	}
	return summary
}

const routes = Object.fromEntries(Object.keys(filters).map((name) => [name, summarize(result[name])]))
console.log(JSON.stringify({ day, routes }, null, 2))
