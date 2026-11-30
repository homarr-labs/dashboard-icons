import type { ExternalIconUrlData, ExternalIconUrlTemplates, IconAuthor, IconSearchEntry, IconUpdate } from "@/types/icons"

export const COMPACT_SEARCH_CATALOG_URL = "/api/icons/search/compact-v1"

const SOURCES = ["native", "selfhst", "simpleicons", "lobehub"] as const

type PreviewFormats = NonNullable<IconSearchEntry["nativePreviewFormats"]>

export type SearchCatalogEntry = IconSearchEntry & {
	slug: string
	source: NonNullable<IconSearchEntry["source"]>
}

type PackedUpdate = [timestamp: string, author: number, extra?: Omit<IconUpdate, "timestamp" | "author">]
type PackedExternal = [
	formats: number,
	templates: number,
	extra: Omit<ExternalIconUrlData, "source" | "slug" | "formats" | "url_templates">,
]

type CatalogRow = [
	source: number,
	slug: string,
	name: string | null,
	base: string,
	aliases: number,
	categories: number,
	update: PackedUpdate | null,
	variants?: Pick<IconSearchEntry["data"], "colors" | "wordmark" | "variants"> | null,
	external?: PackedExternal | null,
	previewFormats?: number,
]

type CompactCatalog = {
	version: 1
	aliases: string[][]
	categories: string[][]
	authors: IconAuthor[]
	formats: string[][]
	templates: ExternalIconUrlTemplates[]
	previewFormats: PreviewFormats[]
	rows: CatalogRow[]
}

function dictionary<T>() {
	const values: T[] = []
	const indexes = new Map<string, number>()
	return {
		values,
		intern(value: T): number {
			const key = JSON.stringify(value)
			const existing = indexes.get(key)
			if (existing !== undefined) return existing
			const index = values.length
			values.push(value)
			indexes.set(key, index)
			return index
		},
	}
}

export function encodeSearchCatalog(entries: SearchCatalogEntry[]): CompactCatalog {
	const aliases = dictionary<string[]>()
	const categories = dictionary<string[]>()
	const authors = dictionary<IconAuthor>()
	const formats = dictionary<string[]>()
	const templates = dictionary<ExternalIconUrlTemplates>()
	const previews = dictionary<PreviewFormats>()
	const rows = entries.map(({ name, source, slug, data, external, nativePreviewFormats }) => {
		const { base, aliases: entryAliases, categories: entryCategories, update, ...variants } = data
		let packedUpdate: PackedUpdate | null = null
		if (update) {
			const { timestamp, author, ...extra } = update
			packedUpdate = [timestamp, authors.intern(author)]
			if (Object.keys(extra).length) packedUpdate.push(extra)
		}
		const row: CatalogRow = [
			SOURCES.indexOf(source),
			slug,
			null,
			base,
			aliases.intern(entryAliases),
			categories.intern(entryCategories),
			packedUpdate,
		]
		if (name !== slug) row[2] = name
		if (variants.colors !== undefined || variants.wordmark !== undefined || variants.variants !== undefined) row[7] = variants
		// The public catalog gives each external record the same source and slug as its entry.
		if (external) {
			const { formats: entryFormats, url_templates, brand_color } = external
			row[8] = [formats.intern(entryFormats), templates.intern(url_templates), { brand_color }]
		}
		if (nativePreviewFormats) row[9] = previews.intern(nativePreviewFormats)
		return row
	})
	return {
		version: 1,
		aliases: aliases.values,
		categories: categories.values,
		authors: authors.values,
		formats: formats.values,
		templates: templates.values,
		previewFormats: previews.values,
		rows,
	}
}

export function decodeSearchCatalog(value: unknown): SearchCatalogEntry[] {
	if (!value || typeof value !== "object" || !("version" in value) || value.version !== 1) {
		throw new Error("Unsupported icon catalog version")
	}
	const { aliases, categories, authors, formats, templates, previewFormats, rows } = value as CompactCatalog
	return rows.map(([sourceIndex, slug, name, base, aliasIndex, categoryIndex, update, variants, external, previewIndex]) => {
		const source = SOURCES[sourceIndex]
		const data: IconSearchEntry["data"] = { base, aliases: aliases[aliasIndex], categories: categories[categoryIndex], ...variants }
		if (update) {
			const [timestamp, authorIndex, extra] = update
			data.update = { timestamp, author: authors[authorIndex], ...extra }
		}
		const entry: SearchCatalogEntry = { source, slug, name: name ?? slug, data }
		if (external && source !== "native") {
			const [formatIndex, templateIndex, extra] = external
			entry.external = { source, slug, formats: formats[formatIndex], url_templates: templates[templateIndex], ...extra }
		}
		if (previewIndex !== undefined) entry.nativePreviewFormats = previewFormats[previewIndex]
		return entry
	})
}
