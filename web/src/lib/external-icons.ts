import { cache } from "react"
import { EXTERNAL_SOURCE_IDS, type ExternalSourceId, getExternalSource } from "@/constants"
import { isLobehubVariantAlias } from "@/lib/lobehub-variants"
import { createServerPB } from "@/lib/pb"
import type { ExternalIcon, ExternalIconRecord, IconRecord, NativeIconRecord } from "@/types/icons"
import { getIconsArray } from "./api"

const EXTERNAL_REVALIDATE_SECONDS = 900
const EXTERNAL_TTL_MS = EXTERNAL_REVALIDATE_SECONDS * 1000
const EXTERNAL_FETCH_TIMEOUT_MS = 10_000

let _memCache: { data: ExternalIconRecord[]; ts: number } | null = null
let _hasLoggedFetchFailure = false

type ListExternalIconsOptions = {
	q?: string
	category?: string
	page?: number
	perPage?: number
}

function logExternalIconsFailure(error: unknown): void {
	if (_hasLoggedFetchFailure) return
	_hasLoggedFetchFailure = true
	const message = error instanceof Error ? error.message : String(error)
	console.warn(`External icons unavailable (${message}); continuing with native icons only.`)
}

function toExternalIconRecord(icon: ExternalIcon, { lite = false } = {}): ExternalIconRecord {
	const sourceConfig = getExternalSource(icon.source)
	const updatedAt = icon.updated_at_source || icon.updated || icon.created || undefined
	const formats = icon.formats ?? []
	const aliases = icon.aliases ?? []
	const categories = icon.categories ?? []
	let license = icon.license || ""
	if (!license && icon.source !== "simpleicons") license = sourceConfig.license
	let licenseUrl = icon.license_url || undefined
	if (license && !licenseUrl) {
		if (license === sourceConfig.license) licenseUrl = sourceConfig.licenseUrl
		else if (license !== "custom") licenseUrl = `https://spdx.org/licenses/${encodeURIComponent(license)}.html`
	}
	const lightKey = sourceConfig.toneKeys.light
	const darkKey = sourceConfig.toneKeys.dark
	const colors =
		icon.variants?.light || icon.variants?.dark
			? {
					light: icon.variants?.[lightKey] ? `${icon.slug}-${lightKey}` : undefined,
					dark: icon.variants?.[darkKey] ? `${icon.slug}-${darkKey}` : undefined,
				}
			: undefined

	const externalData: ExternalIcon = lite
		? {
				id: icon.id,
				source: icon.source,
				slug: icon.slug,
				name: icon.name,
				aliases,
				categories,
				formats,
				variants: icon.variants ?? {},
				url_templates: icon.source === "simpleicons" ? {} : (icon.url_templates ?? {}),
				license: "",
				attribution: "",
				source_url: "",
				brand_color: icon.brand_color,
			}
		: {
				...icon,
				formats,
				aliases,
				categories,
				license,
				license_url: licenseUrl,
				attribution: icon.attribution || `Icon by ${sourceConfig.label}`,
			}

	return {
		source: icon.source,
		slug: icon.slug,
		name: icon.name,
		external: externalData,
		updatedAt,
		data: {
			base: formats.includes("svg") ? "svg" : formats.includes("png") ? "png" : "webp",
			aliases,
			categories,
			update: {
				timestamp: updatedAt ?? new Date(0).toISOString(),
				author: {
					id: sourceConfig.id,
					name: sourceConfig.authorName,
					login: sourceConfig.authorLogin,
				},
			},
			colors,
		},
	}
}

async function fetchExternalIconsForSource(sourceId: ExternalSourceId, signal: AbortSignal): Promise<ExternalIconRecord[]> {
	const pb = createServerPB()
	const sourceConfig = getExternalSource(sourceId)
	const records = await pb.collection("external_icons").getFullList<ExternalIcon>({
		filter: pb.filter("source = {:source}", { source: sourceConfig.pbFilter }),
		fields: "id,source,slug,name,aliases,categories,formats,variants,url_templates,brand_color,updated_at_source,created,updated",
		batch: 500,
		sort: "name",
		requestKey: null,
		signal,
	})

	return records.map((r) => toExternalIconRecord(r, { lite: true }))
}

async function fetchAllExternalIcons(): Promise<ExternalIconRecord[]> {
	const controller = new AbortController()
	const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS)])
	try {
		const results = await Promise.all(EXTERNAL_SOURCE_IDS.map((sourceId) => fetchExternalIconsForSource(sourceId, signal)))
		return results.flat()
	} catch (error) {
		controller.abort()
		throw error
	}
}

type ExternalIconsSnapshot = { data: ExternalIconRecord[]; fresh: boolean }

let pendingExternalIcons: Promise<ExternalIconsSnapshot> | null = null

export async function getExternalIconsSnapshot(): Promise<ExternalIconsSnapshot> {
	if (_memCache && Date.now() - _memCache.ts < EXTERNAL_TTL_MS) {
		return { data: _memCache.data, fresh: true }
	}
	// External catalogues also exceed Next's per-entry data-cache limit.
	if (!pendingExternalIcons) {
		pendingExternalIcons = fetchAllExternalIcons()
			.then((data) => {
				_memCache = { data, ts: Date.now() }
				return { data, fresh: true }
			})
			.catch((error) => {
				logExternalIconsFailure(error)
				return { data: _memCache?.data ?? [], fresh: false }
			})
			.finally(() => {
				pendingExternalIcons = null
			})
	}
	return pendingExternalIcons
}

export const getExternalIcons = cache(async (): Promise<ExternalIconRecord[]> => {
	return (await getExternalIconsSnapshot()).data
})

export async function getExternalIconBySourceAndSlug(
	source: ExternalSourceId,
	slug: string,
	{ throwOnError = false }: { throwOnError?: boolean } = {},
): Promise<ExternalIconRecord | null> {
	try {
		const pb = createServerPB()
		const { items } = await pb.collection("external_icons").getList<ExternalIcon>(1, 1, {
			filter: pb.filter("source = {:source} && slug = {:slug}", { source, slug }),
			skipTotal: true,
			requestKey: null,
			signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
		})
		const [record] = items
		if (!record) return null
		return toExternalIconRecord(record)
	} catch (error) {
		if (throwOnError) throw error
		return null
	}
}

export async function getSlugOwner(slug: string): Promise<ExternalIconRecord | null> {
	const icons = await getExternalIcons()
	const owner = icons.find((icon) => icon.slug === slug)
	if (owner) return owner
	return icons.find((icon) => isLobehubVariantAlias(icon.external, slug)) ?? null
}

export async function listExternalIcons({ q = "", category, page = 1, perPage = 60 }: ListExternalIconsOptions = {}) {
	const icons = await getExternalIcons()
	const query = q.trim().toLowerCase()
	const normalizedCategory = category?.trim().toLowerCase()

	const filtered = icons.filter((icon) => {
		const matchesQuery =
			!query ||
			icon.external.name.toLowerCase().includes(query) ||
			icon.slug.toLowerCase().includes(query) ||
			icon.data.aliases.some((alias) => alias.toLowerCase().includes(query)) ||
			icon.data.categories.some((cat) => cat.toLowerCase().includes(query))
		const matchesCategory = !normalizedCategory || icon.data.categories.some((cat) => cat.toLowerCase() === normalizedCategory)
		return matchesQuery && matchesCategory
	})

	const start = Math.max(page - 1, 0) * perPage
	return {
		items: filtered.slice(start, start + perPage),
		page,
		perPage,
		totalItems: filtered.length,
		totalPages: Math.max(Math.ceil(filtered.length / perPage), 1),
	}
}

export async function searchAllSources(q = ""): Promise<IconRecord[]> {
	const [nativeIcons, externalIcons] = await Promise.all([getIconsArray(), getExternalIcons()])
	const merged = new Map<string, IconRecord>()

	for (const icon of nativeIcons) {
		const nativeIcon: NativeIconRecord = {
			...icon,
			source: "native",
			slug: icon.slug || icon.name,
		}
		merged.set(nativeIcon.name.toLowerCase(), nativeIcon)
	}

	for (const icon of externalIcons) {
		const key = icon.external.name.toLowerCase()
		if (!merged.has(key)) {
			merged.set(key, icon)
		}
	}

	const query = q.trim().toLowerCase()
	if (!query) return Array.from(merged.values())

	return Array.from(merged.values()).filter(
		(icon) =>
			icon.name.toLowerCase().includes(query) ||
			icon.slug.toLowerCase().includes(query) ||
			icon.data.aliases.some((alias) => alias.toLowerCase().includes(query)) ||
			icon.data.categories.some((category) => category.toLowerCase().includes(query)),
	)
}

export function clearExternalIconsCacheForTests(): void {
	_memCache = null
	_hasLoggedFetchFailure = false
}
