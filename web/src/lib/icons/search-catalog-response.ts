import "server-only"

import { createHash } from "node:crypto"
import { getExternalIconsSnapshot } from "@/lib/external-icons"
import { getNativeIconPreviewFormats } from "@/lib/icons/files"
import { encodeSearchCatalog, type SearchCatalogEntry } from "@/lib/icons/search-catalog-codec"
import { getMetadataSnapshot } from "@/lib/icons/service"
import type { ExternalIconRecord, IconFile, IconRecord } from "@/types/icons"

const REVALIDATE_SECONDS = 900
const CACHE_CONTROL = `public, s-maxage=${REVALIDATE_SECONDS}, stale-while-revalidate=${REVALIDATE_SECONDS * 2}`

type CatalogFormat = "public" | "compact-v1"
type PreparedResponse = { body: Blob; etag: string }

let cachedSnapshot:
	| {
			native: WeakRef<IconFile>
			external: WeakRef<ExternalIconRecord[]>
			responses: Partial<Record<CatalogFormat, PreparedResponse>>
	  }
	| undefined

function toSearchEntry(icon: IconRecord): SearchCatalogEntry {
	const entry: SearchCatalogEntry = {
		name: icon.name,
		source: icon.source,
		slug: icon.slug,
		data: {
			base: icon.data.base,
			aliases: icon.data.aliases,
			categories: icon.data.categories,
			update: icon.data.update,
			colors: icon.data.colors,
			wordmark: icon.data.wordmark,
			variants: icon.data.variants,
		},
	}
	if (icon.source === "native") {
		entry.nativePreviewFormats = getNativeIconPreviewFormats(icon.name, icon.data)
	} else {
		const { source, slug, formats, url_templates, brand_color } = icon.external
		entry.external = { source, slug, formats, url_templates, brand_color }
	}
	return entry
}

function serializeCatalog(native: IconFile, external: ExternalIconRecord[], format: CatalogFormat) {
	const nativeEntries = Object.keys(native)
		.sort((a, b) => a.localeCompare(b))
		.map((name) => toSearchEntry({ name, source: "native", slug: name, data: native[name] }))
	const entries = nativeEntries.concat(external.map(toSearchEntry))
	if (format === "compact-v1") return encodeSearchCatalog(entries)
	return entries
}

export async function searchCatalogResponse(request: Request, format: CatalogFormat): Promise<Response> {
	const [metadata, externalSnapshot] = await Promise.all([getMetadataSnapshot(), getExternalIconsSnapshot()])
	const native = metadata.data
	const external = externalSnapshot.data
	const fresh = metadata.retryAfter === undefined && externalSnapshot.fresh
	if (!fresh) return Response.json(serializeCatalog(native, external, format), { headers: { "Cache-Control": "no-store" } })

	if (cachedSnapshot?.native.deref() !== native || cachedSnapshot.external.deref() !== external) {
		cachedSnapshot = { native: new WeakRef(native), external: new WeakRef(external), responses: {} }
	}

	let response = cachedSnapshot.responses[format]
	if (!response) {
		const json = JSON.stringify(serializeCatalog(native, external, format))
		const hash = createHash("sha256").update(json).digest("base64url")
		response = { body: new Blob([json], { type: "application/json" }), etag: `W/"${hash}"` }
		cachedSnapshot.responses[format] = response
	}

	const { body, etag } = response
	const headers = { "Cache-Control": CACHE_CONTROL, ETag: etag, Vary: "Accept-Encoding" }
	const ifNoneMatch = request.headers.get("if-none-match")
	if (ifNoneMatch?.trim() === "*" || ifNoneMatch?.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag.slice(2))) {
		return new Response(null, { status: 304, headers })
	}

	return new Response(body, { headers })
}
