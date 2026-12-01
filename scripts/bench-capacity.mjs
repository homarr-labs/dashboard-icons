import { createHash } from "node:crypto"
import { execFileSync, spawn } from "node:child_process"
import { closeSync, cpSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { Agent, get } from "node:http"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { gunzipSync } from "node:zlib"

const { values } = parseArgs({
	options: {
		app: { type: "string" },
		assets: { type: "string" },
		caddy: { type: "string" },
		pocketbase: { type: "string" },
		catalogue: { type: "string" },
		cpu: { type: "string" },
		rates: { type: "string", default: "4,10,20" },
		seconds: { type: "string", default: "12" },
		order: { type: "string", default: "1,3,3,1" },
	},
})
for (const key of ["app", "assets", "caddy", "pocketbase", "catalogue", "cpu"]) {
	if (!values[key]) throw new Error(`Missing --${key}`)
}
const rates = values.rates.split(",").map(Number)
const order = values.order.split(",").map(Number)
const seconds = Number(values.seconds)
if (
	rates.some((rate) => !Number.isInteger(rate) || rate <= 0) ||
	order.some((replicas) => ![1, 3].includes(replicas)) ||
	!Number.isInteger(seconds) ||
	seconds <= 0
) {
	throw new Error("Rates and seconds must be positive, and replicas must be one or three")
}
const root = mkdtempSync(join(tmpdir(), "dashboard-icons-capacity-"))
const scripts = dirname(fileURLToPath(import.meta.url))
const web = join(dirname(scripts), "web")
const caddy = resolve(values.caddy)
const pocketbase = resolve(values.pocketbase)
const sourceApp = resolve(values.app)
const assetRoot = resolve(values.assets)
const nativeIcons = JSON.parse(readFileSync(join(assetRoot, "metadata.json")))
const fixtures = join(scripts, "capacity-fixtures.cjs")
const migrations = join(web, "backend/pb_migrations")
const hooks = join(web, "backend/pb_hooks")
const snapshots = JSON.parse(readFileSync(values.catalogue))
const external = snapshots.filter((record) => record.external)
const databaseDir = join(root, "pb_data")
const tickRate = Number(execFileSync("getconf", ["CLK_TCK"]))
const agent = new Agent({ keepAlive: true })
const warmPaths = {
	native: ["/icons/sonarr", "/icons/openai", "/icons/nodejs", "/icons/grafana"],
	external: ["/icons/external/selfhst/immich"],
	browse: ["/icons", "/icons/directory/2"],
	home: ["/"],
	search: ["/api/icons/search"],
	share: ["/og/openai", "/og/sonarr.png", "/og/nodejs", "/og/grafana.png"],
}
const expectedType = { search: "application/json", share: "image/png" }
const probePath = "/api/collections/external_icons/records?perPage=1&filter=source%3D%27selfhst%27"
const pbArgs = ["--dir", databaseDir, "--migrationsDir", migrations, "--hooksDir", hooks]
const children = new Set()
const print = (row) => console.log(JSON.stringify(row))
const round = (n) => Math.round(n * 100) / 100
const warmedShareSlugs = new Set(warmPaths.share.map((path) => path.slice("/og/".length).replace(/\.png$/, "")))
const coldSharePaths = readdirSync(join(assetRoot, "png"))
	.filter((file) => file.endsWith(".png"))
	.map((file) => file.slice(0, -4))
	.filter((slug) => Object.hasOwn(nativeIcons, slug) && !warmedShareSlugs.has(slug))
	.sort()
	.map((slug, index) => `/og/${slug}${index % 2 ? ".png" : ""}`)
const samplesByMix = new Map()
let shareOffset = 0
for (const sharePercent of [2, 10]) {
	const sequence = workload(sharePercent)
	const samples = rates.map((rate) => {
		const count = rate * seconds
		const perCycle = Math.floor(count / sequence.length) * sharePercent
		const remainder = sequence.slice(0, count % sequence.length).filter((route) => route === "share").length
		const shareCount = perCycle + remainder
		const sharePaths = coldSharePaths.slice(shareOffset, shareOffset + shareCount)
		shareOffset += shareCount
		return { rate, sharePaths, shareCount }
	})
	samplesByMix.set(sharePercent, samples)
}

function seedDatabase() {
	execFileSync(pocketbase, ["migrate", "up", ...pbArgs], { stdio: ["ignore", "ignore", "inherit"] })
	const db = new DatabaseSync(join(databaseDir, "data.db"))
	const save = db.prepare(
		"INSERT INTO external_icons (id, source, slug, name, aliases, categories, formats, variants, url_templates, brand_color, updated_at_source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
	)
	db.exec("BEGIN")
	for (const row of external) {
		const { source, slug, formats, url_templates, brand_color } = row.external
		const id = createHash("sha256").update(`${source}/${slug}`).digest("hex").slice(0, 15)
		const variants = {}
		for (const key of ["light", "dark"]) if (row.data.colors?.[key]) variants[key] = true
		save.run(
			id,
			source,
			slug,
			row.name,
			JSON.stringify(row.data.aliases),
			JSON.stringify(row.data.categories),
			JSON.stringify(formats),
			JSON.stringify(variants),
			JSON.stringify(url_templates),
			brand_color || "",
			row.data.update.timestamp || "",
		)
	}
	db.exec("COMMIT")
	db.close()
}

function reservePort() {
	return new Promise((accept, reject) => {
		const server = createServer()
		server.on("error", reject)
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address()
			server.close((error) => {
				if (error) reject(error)
				else accept(port)
			})
		})
	})
}

function child(command, args, name, options = {}) {
	const log = openSync(join(root, `${name}.log`), "a")
	const proc = spawn("taskset", ["-c", values.cpu, command, ...args], {
		stdio: ["ignore", log, log],
		...options,
	})
	closeSync(log)
	children.add(proc)
	proc.once("exit", () => children.delete(proc))
	return proc
}

async function stop(proc) {
	if (proc.exitCode !== null || proc.signalCode !== null) return
	const exited = new Promise((accept) => proc.once("exit", accept))
	proc.kill("SIGTERM")
	await Promise.race([exited, delay(1000)])
	if (proc.exitCode === null && proc.signalCode === null) {
		proc.kill("SIGKILL")
		await exited
	}
}

function request(port, path, capture = false) {
	return new Promise((accept, reject) => {
		const req = get({ host: "127.0.0.1", port, path, agent, headers: { "Accept-Encoding": "gzip" } }, (res) => {
			let bytes = 0
			const chunks = []
			res.on("data", (chunk) => {
				bytes += chunk.length
				if (capture) chunks.push(chunk)
			})
			res.on("error", reject)
			res.on("end", () => accept({ status: res.statusCode, headers: res.headers, bytes, body: Buffer.concat(chunks) }))
		})
		const timeout = setTimeout(() => req.destroy(new Error("request deadline exceeded")), 10000)
		req.on("close", () => clearTimeout(timeout))
		req.on("error", reject)
	})
}

async function ready(port, path, proc) {
	for (let i = 0; i < 100; i++) {
		if (proc.exitCode !== null || proc.signalCode !== null) throw new Error(`Server exited; logs in ${root}`)
		try {
			if ((await request(port, path)).status === 200) return
		} catch {}
		await delay(60)
	}
	throw new Error(`Server did not start; logs in ${root}`)
}

function decode(response) {
	if (response.headers["content-encoding"] === "gzip") return gunzipSync(response.body)
	return response.body
}

async function warm(port, expectedIcons) {
	const summary = {}
	for (const [route, choices] of Object.entries(warmPaths)) {
		for (const path of choices) {
			const response = await request(port, path, true)
			if (response.status !== 200 || !response.headers["content-type"]?.startsWith(expectedType[route] ?? "text/html")) {
				throw new Error(`Fixture check failed for ${path}: ${response.status}; logs in ${root}`)
			}
			const body = decode(response)
			if (route === "share" && body.readUInt32BE(0) !== 0x89504e47) throw new Error(`Invalid PNG from ${path}`)
			if (route === "external" && !body.toString().includes("Immich")) throw new Error("PocketBase detail fixture missing")
			if (route === "search" && JSON.parse(body).length !== expectedIcons) throw new Error("Search index fixture count mismatch")
			summary[route] = {
				cache: response.headers["x-nextjs-cache"],
				encoding: response.headers["content-encoding"],
				wireBytes: response.bytes,
			}
		}
	}
	return summary
}

async function memory(pids) {
	const totals = { rssMiB: 0, pssMiB: 0, swapPssMiB: 0 }
	for (const pid of pids) {
		const text = await readFile(`/proc/${pid}/smaps_rollup`, "utf8")
		for (const [field, name] of [
			["Rss", "rssMiB"],
			["Pss", "pssMiB"],
			["SwapPss", "swapPssMiB"],
		]) {
			totals[name] += Number(text.match(new RegExp(`^${field}:\\s+(\\d+)`, "m"))?.[1] ?? 0) / 1024
		}
	}
	return totals
}

async function ticks(pid) {
	const stat = await readFile(`/proc/${pid}/stat`, "utf8")
	const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
	return Number(fields[11]) + Number(fields[12])
}

function percentile(values, fraction = 0.95) {
	if (!values.length) return null
	return round(values.sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1])
}

function workload(sharePercent) {
	const weighted = [
		["share", sharePercent],
		["native", 40 - sharePercent],
		["external", 18],
		["browse", 17],
		["home", 9],
		["search", 16],
	].flatMap(([route, count]) => Array(count).fill(route))
	return Array.from({ length: 100 }, (_, i) => weighted[(37 * i) % 100])
}

async function measure({ port, pbPort, pids, pbPid, rate, sharePercent, sharePaths }) {
	const memorySamples = [await memory(pids)]
	const before = await Promise.all(pids.map(ticks))
	const list = workload(sharePercent)
	const seen = {}
	const responses = []
	const pending = []
	const probePending = []
	const probeTimes = []
	let probeErrors = 0
	let memoryError
	let probing = Promise.resolve()
	const start = performance.now()
	const count = rate * seconds
	const sampleMemory = setInterval(() => {
		probing = probing
			.then(async () => memorySamples.push(await memory(pids)))
			.catch((error) => {
				memoryError = error
			})
		const began = performance.now()
		probePending.push(
			request(pbPort, probePath).then(
				(response) => {
					if (response.status === 200) probeTimes.push(performance.now() - began)
					else probeErrors++
				},
				() => probeErrors++,
			),
		)
	}, 1000)
	for (let i = 0; i < count; i++) {
		const scheduled = start + (i * 1000) / rate
		const wait = scheduled - performance.now()
		if (wait > 1) await delay(wait)
		const route = list[i % list.length]
		seen[route] = (seen[route] ?? -1) + 1
		const choices = route === "share" ? sharePaths : warmPaths[route]
		let path = choices[seen[route]]
		if (route !== "share") path = choices[seen[route] % choices.length]
		pending.push(
			request(port, path).then(
				(response) => {
					const valid =
						response.status === 200 &&
						response.bytes > 0 &&
						response.headers["content-type"]?.startsWith(expectedType[route] ?? "text/html")
					responses.push({ route, ms: performance.now() - scheduled, error: valid ? null : `HTTP ${response.status}` })
				},
				(error) => responses.push({ route, ms: performance.now() - scheduled, error: error.message }),
			),
		)
	}
	await Promise.all(pending)
	const elapsed = Math.max(seconds, (performance.now() - start) / 1000)
	clearInterval(sampleMemory)
	await probing
	await Promise.all(probePending)
	if (memoryError) throw memoryError
	const after = await Promise.all(pids.map(ticks))
	const cpuSeconds = after.map((value, i) => (value - before[i]) / tickRate)
	const ok = responses.filter((response) => !response.error)
	const errors = responses.filter((response) => response.error)
	return {
		rate,
		sharePercent,
		elapsedSeconds: round(elapsed),
		offered: count,
		successPerSecond: round(ok.length / elapsed),
		errors: errors.length,
		errorExamples: [...new Set(errors.map(({ route, error }) => `${route}: ${error}`))].slice(0, 4),
		browserP95Ms: percentile(ok.filter(({ route }) => route !== "share").map(({ ms }) => ms)),
		shareSamples: ok.filter(({ route }) => route === "share").length,
		byRoute: Object.fromEntries(
			Object.keys(warmPaths).map((route) => [route, percentile(ok.filter((res) => res.route === route).map(({ ms }) => ms))]),
		),
		cpuSeconds: round(cpuSeconds.reduce((a, b) => a + b, 0)),
		pbCpuSeconds: cpuSeconds[pids.indexOf(pbPid)],
		pbReadP95Ms: percentile(probeTimes),
		pbReadSamples: probeTimes.length,
		pbReadErrors: probeErrors,
		peak: Object.fromEntries(
			Object.keys(memorySamples[0]).map((key) => [key, round(Math.max(...memorySamples.map((sample) => sample[key])))]),
		),
	}
}

async function runSample(replicas, attempt, sampleIndex, pbPort, pb, { rate, sharePercent, sharePaths }) {
	const sampleName = `${attempt}-${sampleIndex}`
	const apps = []
	const directories = []
	const ports = []
	for (let i = 0; i < replicas; i++) {
		const app = join(root, `app-${sampleName}-${i}`)
		cpSync(sourceApp, app, { recursive: true })
		directories.push(app)
		const port = await reservePort()
		ports.push(port)
		apps.push(
			child(process.execPath, ["--require", fixtures, "server.js"], `web-${sampleName}-${i}`, {
				cwd: app,
				env: {
					PATH: process.env.PATH,
					HOSTNAME: "127.0.0.1",
					PORT: String(port),
					NEXT_TELEMETRY_DISABLED: "1",
					PB_URL: `http://127.0.0.1:${pbPort}`,
					NEXT_PUBLIC_DISABLE_POSTHOG: "true",
					CAPACITY_ASSETS: assetRoot,
				},
			}),
		)
	}
	const port = await reservePort()
	const config = join(root, "Caddyfile")
	writeFileSync(
		config,
		`{
	admin off
	auto_https off
	persist_config off
}
http://127.0.0.1:${port} {
	encode zstd gzip
	reverse_proxy ${ports.map((p) => `127.0.0.1:${p}`).join(" ")} {
		lb_policy round_robin
	}
}
`,
	)
	const proxy = child(caddy, ["run", "--config", config, "--adapter", "caddyfile"], `caddy-${sampleName}`)
	try {
		const nativeCount = Object.keys(nativeIcons).length
		const expectedIcons = nativeCount + external.length
		await Promise.all(apps.map((app, i) => ready(ports[i], "/api/health", app)))
		for (const appPort of ports) {
			await warm(appPort, expectedIcons)
		}
		await ready(port, "/api/health", proxy)
		print({ attempt, replicas, rate, sharePercent, warm: await warm(port, expectedIcons) })
		const pids = [pb.pid, proxy.pid, ...apps.map((app) => app.pid)]
		print({ attempt, replicas, ...(await measure({ port, pbPort, pids, pbPid: pb.pid, rate, sharePercent, sharePaths })) })
	} finally {
		await Promise.all([proxy, ...apps].map(stop))
		for (const directory of directories) rmSync(directory, { recursive: true })
	}
	for (let i = 0; i < replicas; i++) {
		if (/CAPACITY_BLOCKED_/.test(readFileSync(join(root, `web-${sampleName}-${i}.log`), "utf8"))) {
			throw new Error(`An external request was blocked; consult ${root}`)
		}
	}
}

async function cleanup() {
	agent.destroy()
	await Promise.all([...children].map(stop))
}

for (const signal of ["SIGINT", "SIGTERM"])
	process.once(signal, async () => {
		await cleanup()
		process.exit(1)
	})
try {
	const samples = [...samplesByMix.values()].flat()
	if (samples.some(({ sharePaths, shareCount }) => sharePaths.length !== shareCount)) {
		throw new Error("Not enough distinct native share-card fixtures for the selected rates and duration")
	}
	print({
		build: readFileSync(join(sourceApp, ".next/BUILD_ID"), "utf8").trim(),
		node: process.version,
		cpu: values.cpu,
		seconds,
		order,
		rates,
		externalRows: external.length,
		logs: root,
	})
	seedDatabase()
	const pbPort = await reservePort()
	const pb = child(pocketbase, ["serve", "--http", `127.0.0.1:${pbPort}`, ...pbArgs], "pocketbase")
	await ready(pbPort, "/api/health", pb)
	for (const [attempt, replicas] of order.entries()) {
		const mixes = attempt % 2 ? [10, 2] : [2, 10]
		const samples = mixes.flatMap((sharePercent) => samplesByMix.get(sharePercent).map((sample) => ({ ...sample, sharePercent })))
		for (const [sampleIndex, sample] of samples.entries()) await runSample(replicas, attempt, sampleIndex, pbPort, pb, sample)
	}
} finally {
	await cleanup()
}
