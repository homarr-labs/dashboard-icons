const { readFileSync } = require("node:fs")
const { Socket } = require("node:net")
const { join } = require("node:path")

const root = process.env.CAPACITY_ASSETS
const metadata = readFileSync(join(root, "metadata.json"))
const assets = new Map()
const fetch = globalThis.fetch
const connect = Socket.prototype.connect

Socket.prototype.connect = function (...args) {
	const [options, host] = Array.isArray(args[0]) ? args[0] : args
	const target = typeof options === "object" ? options.host : host
	if (target && !["127.0.0.1", "::1", "localhost"].includes(target)) {
		console.error(`CAPACITY_BLOCKED_CONNECT ${target}`)
		throw new Error("Benchmark only permits loopback connections")
	}
	return connect.apply(this, args)
}

globalThis.fetch = async (input, init) => {
	const url = new URL(input.url ?? input.toString())
	if (url.origin === process.env.PB_URL || url.protocol === "data:") return fetch(input, init)
	if (url.hostname === "raw.githubusercontent.com" && url.pathname.endsWith("/metadata.json")) {
		return new Response(metadata, { headers: { "Content-Type": "application/json", ETag: '"capacity-fixture"' } })
	}
	if (url.hostname === "api.github.com" && /^\/user\/\d+$/.test(url.pathname)) {
		const id = Number(url.pathname.split("/").at(-1))
		return Response.json({
			id,
			login: "fixture-author",
			name: "Fixture author",
			html_url: "https://example.invalid",
			avatar_url: "https://example.invalid/avatar.png",
		})
	}
	const match = url.pathname.match(/\/(png|svg)\/([a-z0-9_-]+)\.\1$/)
	if (url.hostname === "cdn.jsdelivr.net" && match) {
		const [, format, slug] = match
		const filename = join(root, format, `${slug}.${format}`)
		if (!assets.has(filename)) assets.set(filename, readFileSync(filename))
		const contentType = format === "png" ? "image/png" : "image/svg+xml"
		return new Response(assets.get(filename), { headers: { "Content-Type": contentType } })
	}
	console.error(`CAPACITY_BLOCKED_FETCH ${url.origin}${url.pathname}`)
	throw new Error("No local fixture for this upstream request")
}
