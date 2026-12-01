import "server-only"

import { unstable_rethrow } from "next/navigation"
import { getExternalIconsSnapshot } from "@/lib/external-icons"
import type { getMetadataSnapshot } from "@/lib/icons/service"
import { readBoundedBytes } from "@/lib/read-bounded-bytes"

const MAX_CARDS = 128
const MAX_CACHED_BYTES = 16 * 1024 * 1024
const MAX_ACTIVE_RENDERS = 2
const MAX_PENDING_CARDS = 8
const RETRY_AFTER_SECONDS = 2
const CARD_TTL_MS = 15 * 60 * 1000
const MAX_ARTWORK_BYTES = 8 * 1024 * 1024
const MAX_ARTWORK_PIXELS = 4096 * 4096
const ARTWORK_ORIGINS = new Set(["https://cdn.jsdelivr.net", "https://raw.githubusercontent.com"])
const CDN_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800"
const PUBLIC_CACHE_CONTROL = "public, s-maxage=86400, stale-while-revalidate=604800"

type Card = { body: Blob; headers: Headers; status: number }
type CachedCard = Card & { expiresAt: number }
type RenderCard = (withoutArtwork: boolean) => Promise<Response>

const cards = new Map<string, CachedCard>()
const pending = new Map<string, Promise<Card>>()
const waitingForRender: (() => void)[] = []
let activeRenders = 0
let cachedBytes = 0

export function cardHeaders(complete: boolean) {
	if (!complete) {
		return { "Cache-Control": "no-store", "CDN-Cache-Control": "no-store", "X-Robots-Tag": "noindex" }
	}
	return {
		"Cache-Control": PUBLIC_CACHE_CONTROL,
		"CDN-Cache-Control": CDN_CACHE_CONTROL,
		"X-Robots-Tag": "noindex",
	}
}

export function cardError(status: number) {
	return new Response(null, { status, headers: cardHeaders(false) })
}

function evictCard(key: string, card: CachedCard) {
	cards.delete(key)
	cachedBytes -= card.body.size
}

async function renderCard(key: string, render: RenderCard): Promise<Card> {
	let response = await render(false)
	let body: Blob
	try {
		body = await response.blob()
	} catch (error) {
		unstable_rethrow(error)
		response = await render(true)
		body = await response.blob()
	}
	const card = { body, headers: response.headers, status: response.status }
	if (
		!response.ok ||
		body.type !== "image/png" ||
		response.headers.get("Cache-Control") !== PUBLIC_CACHE_CONTROL ||
		body.size === 0 ||
		body.size > MAX_CACHED_BYTES
	) {
		return card
	}

	cards.set(key, { ...card, expiresAt: Date.now() + CARD_TTL_MS })
	cachedBytes += body.size
	for (const [oldestKey, oldestCard] of cards) {
		if (cards.size <= MAX_CARDS && cachedBytes <= MAX_CACHED_BYTES) break
		evictCard(oldestKey, oldestCard)
	}
	return card
}

async function scheduleRender(key: string, render: RenderCard) {
	if (activeRenders >= MAX_ACTIVE_RENDERS) {
		await new Promise<void>((resolve) => waitingForRender.push(resolve))
	} else {
		activeRenders++
	}

	try {
		return await renderCard(key, render)
	} finally {
		pending.delete(key)
		const next = waitingForRender.shift()
		// Pass the occupied slot to the oldest waiting render before starting new work.
		if (next) next()
		else activeRenders--
	}
}

function cardResponse({ body, headers, status }: Card) {
	return new Response(body.size ? body : null, { headers, status })
}

export async function getIconCard(key: string, render: RenderCard, pngAlias: boolean) {
	try {
		const response = await reuseIconCard(key, render)
		// Keep the browser cache policy previously applied to successful .png URLs.
		if (pngAlias && response.headers.get("Cache-Control") === PUBLIC_CACHE_CONTROL) {
			response.headers.set("Cache-Control", CDN_CACHE_CONTROL)
		}
		return response
	} catch (error) {
		unstable_rethrow(error)
		if (error instanceof Error) console.error("Failed to render an icon share image", error.message.slice(0, 200))
		return cardError(503)
	}
}

async function reuseIconCard(key: string, render: RenderCard) {
	const cached = cards.get(key)
	if (cached) {
		evictCard(key, cached)
		if (Date.now() < cached.expiresAt) {
			cards.set(key, cached)
			cachedBytes += cached.body.size
			return cardResponse(cached)
		}
	}

	const existing = pending.get(key)
	if (existing) return cardResponse(await existing)
	if (pending.size >= MAX_PENDING_CARDS) {
		const response = cardError(503)
		response.headers.set("Retry-After", String(RETRY_AFTER_SECONDS))
		return response
	}

	const rendering = scheduleRender(key, render)
	pending.set(key, rendering)
	return cardResponse(await rendering)
}

export async function getIconCardCatalog(metadata: Awaited<ReturnType<typeof getMetadataSnapshot>>) {
	const external = await getExternalIconsSnapshot()
	return {
		totalIcons: Object.keys(metadata.data).length + external.data.length,
		fresh: metadata.retryAfter === undefined && external.fresh,
	}
}

export async function loadCardArtwork(url: string) {
	if (!url) return undefined
	try {
		const artworkUrl = new URL(url)
		if (artworkUrl.protocol !== "https:" || !ARTWORK_ORIGINS.has(artworkUrl.origin) || artworkUrl.username || artworkUrl.password) {
			return undefined
		}
		const response = await fetch(artworkUrl.href, {
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
		})
		if (!response.ok) return undefined
		const bytes = await readBoundedBytes(response, MAX_ARTWORK_BYTES)
		if (!bytes?.length) return undefined
		const { default: sharp } = await import("sharp")
		const input = Buffer.from(bytes.buffer)
		const { format, width, height } = await sharp(input, { limitInputPixels: MAX_ARTWORK_PIXELS }).metadata()
		if (!width || !height || width * height > MAX_ARTWORK_PIXELS) return undefined
		if (format === "svg") {
			return `data:image/svg+xml;base64,${input.toString("base64")}`
		}
		return bytes.buffer
	} catch (error) {
		unstable_rethrow(error)
		return undefined
	}
}
