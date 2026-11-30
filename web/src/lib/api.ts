import "server-only"

import { unstable_cache } from "next/cache"
import { unstable_rethrow } from "next/navigation"
import { cache } from "react"
import type { RelatedIcon } from "@/components/icon-details"
import { ApiError } from "@/lib/errors"
import * as iconService from "@/lib/icons/service"
import { assertIconName, ValidationError } from "@/lib/icons/validate"
import type { AuthorData, ExternalIconRecord, IconFile, IconWithName, NativeIconRecord } from "@/types/icons"

const CACHE_TTL_SECONDS = 900
const MAX_RELATED_ICONS = 16
const GITHUB_NUMERIC_ID = /^\d+$/

const UNKNOWN_AUTHOR: AuthorData = {
	id: 0,
	login: "unknown",
	avatar_url: "https://avatars.githubusercontent.com/u/0",
	html_url: "https://github.com",
	name: "Unknown User",
}

const authorDataCache = new Map<string, AuthorData>()
let hasLoggedAuthorFetchFailure = false

function logAuthorFetchFailure(error: unknown): void {
	if (hasLoggedAuthorFetchFailure) return
	hasLoggedAuthorFetchFailure = true
	const message = error instanceof Error ? error.message : String(error)
	console.warn(`Author data unavailable (${message}); using fallback author metadata.`)
}

const getCachedGitHubAuthorData = unstable_cache(
	async (authorId: number): Promise<AuthorData> => fetchGitHubAuthorData(authorId),
	["github-author-data"],
	{ revalidate: CACHE_TTL_SECONDS, tags: ["github-authors"] },
)

// The metadata service caches the catalogue; its full derived array is also
// too large for Next's data cache.
async function loadIconsArray(): Promise<NativeIconRecord[]> {
	const iconsData = await iconService.getAllIcons()
	return Object.entries(iconsData)
		.map(([name, data]) => ({ name, slug: name, source: "native" as const, data }))
		.sort((a, b) => a.name.localeCompare(b.name))
}

const getCachedIconNames = unstable_cache(
	async (): Promise<string[]> => {
		const iconsData = await iconService.getAllIcons()
		return Object.keys(iconsData)
	},
	["icon-names"],
	{ revalidate: CACHE_TTL_SECONDS, tags: ["native-icons"] },
)

const getCachedRecentlyAdded = unstable_cache(
	async (limit: number): Promise<IconWithName[]> => {
		const icons = await loadIconsArray()
		return icons
			.toSorted((a, b) => new Date(b.data.update.timestamp).getTime() - new Date(a.data.update.timestamp).getTime())
			.slice(0, limit)
			.map(({ name, data }) => ({ name, data }))
	},
	["recently-added-icons"],
	{ revalidate: CACHE_TTL_SECONDS, tags: ["native-icons"] },
)

export async function getAllIcons(): Promise<IconFile> {
	try {
		return await iconService.getAllIcons()
	} catch (error) {
		unstable_rethrow(error)
		if (error instanceof ApiError) throw error
		console.error("Error fetching icons:", error)
		throw new ApiError("Failed to fetch icons data. Please try again later.")
	}
}

export async function getIconNames(): Promise<string[]> {
	return getCachedIconNames()
}

export async function getIconsArray(): Promise<NativeIconRecord[]> {
	return loadIconsArray()
}

export async function getIconData(iconName: string): Promise<IconWithName | null> {
	try {
		const name = assertIconName(iconName)
		const data = (await getAllIcons())[name]
		if (!data) return null
		return { name, data }
	} catch (error) {
		if (error instanceof ValidationError) return null
		throw error
	}
}

async function fetchGitHubAuthorData(authorId: number): Promise<AuthorData> {
	try {
		const headers: Record<string, string> = {}
		if (process.env.GITHUB_TOKEN) {
			headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
		}
		const response = await fetch(`https://api.github.com/user/${authorId}`, {
			headers,
			signal: AbortSignal.timeout(3_000),
		})

		if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 429) {
			console.warn(`GitHub author data unavailable: ${response.status} ${response.statusText}`)
			return UNKNOWN_AUTHOR
		}

		if (!response.ok) {
			throw new ApiError(`Failed to fetch author data: ${response.statusText}`, response.status)
		}

		return response.json()
	} catch (error) {
		if (error instanceof ApiError) throw error
		logAuthorFetchFailure(error)
		return UNKNOWN_AUTHOR
	}
}

function buildInternalAuthorData(author: { id: string | number; name?: string; login?: string }): AuthorData {
	return {
		id: author.id,
		name: author.name || "Community Contributor",
		login: author.login || author.name || "contributor",
		avatar_url: "",
		html_url: "",
	}
}

function applyAuthorMetaFallback(data: AuthorData, authorMeta?: { name?: string; login?: string }): AuthorData {
	if (!authorMeta?.login) return data
	if (data.login !== "unknown" && data.html_url) return data

	return {
		...data,
		login: authorMeta.login,
		name: authorMeta.name || authorMeta.login,
		html_url: `https://github.com/${authorMeta.login}`,
		avatar_url: `https://github.com/${authorMeta.login}.png`,
	}
}

async function resolveAuthorData(authorId: number | string, authorMeta?: { name?: string; login?: string }): Promise<AuthorData> {
	if (typeof authorId === "string" && !GITHUB_NUMERIC_ID.test(authorId)) {
		return buildInternalAuthorData({ id: authorId, ...authorMeta })
	}

	const ghId = typeof authorId === "number" ? authorId : Number(authorId)
	const data = await getCachedGitHubAuthorData(ghId)
	return applyAuthorMetaFallback(data, authorMeta)
}

export async function getAuthorData(authorId: number | string, authorMeta?: { name?: string; login?: string }): Promise<AuthorData> {
	const cacheKey = String(authorId)
	const cached = authorDataCache.get(cacheKey)
	if (cached) return cached

	const data = await resolveAuthorData(authorId, authorMeta)
	if (data.login !== "unknown") {
		authorDataCache.set(cacheKey, data)
	}
	return data
}

type RelatedIconIndex = {
	names: string[]
	byCategory: Map<string, number[]>
}

const relatedIconsBySnapshot = new WeakMap<IconFile, RelatedIconIndex>()

function getRelatedIconIndex(allIcons: IconFile): RelatedIconIndex {
	const cached = relatedIconsBySnapshot.get(allIcons)
	if (cached) return cached

	const names = Object.keys(allIcons)
	const byCategory = new Map<string, number[]>()
	for (let position = 0; position < names.length; position++) {
		const { categories } = allIcons[names[position]]
		if (!categories?.length) continue

		for (const category of categories) {
			const positions = byCategory.get(category)
			if (positions) positions.push(position)
			else byCategory.set(category, [position])
		}
	}

	const index = { names, byCategory }
	relatedIconsBySnapshot.set(allIcons, index)
	return index
}

export function computeRelatedIcons(currentIcon: string, currentCategories: string[], allIcons: IconFile): RelatedIcon[] {
	if (currentCategories.length === 0) return []

	const { names, byCategory } = getRelatedIconIndex(allIcons)
	const scores = new Map<number, number>()
	for (const category of new Set(currentCategories)) {
		for (const position of byCategory.get(category) ?? []) {
			if (names[position] === currentIcon) continue
			scores.set(position, (scores.get(position) ?? 0) + 1)
		}
	}

	// Preserve metadata order for icons with the same number of shared categories.
	return [...scores]
		.sort(([a, aScore], [b, bScore]) => bScore - aScore || a - b)
		.slice(0, MAX_RELATED_ICONS)
		.map(([position]) => {
			const name = names[position]
			const data = allIcons[name]
			return {
				name,
				data: {
					base: data.base,
					aliases: data.aliases ?? [],
					categories: data.categories,
					update: data.update,
					colors: data.colors,
				},
			}
		})
}

const nativeCountsBySnapshot = new WeakMap<IconFile, number>()
const sourceCountsBySnapshot = new WeakMap<ExternalIconRecord[], Record<string, number>>()

export const getTotalIcons = cache(async () => {
	const { getExternalIcons } = await import("@/lib/external-icons")
	const [iconsData, externalIcons] = await Promise.all([getAllIcons(), getExternalIcons()])

	let nativeCount = nativeCountsBySnapshot.get(iconsData)
	if (nativeCount === undefined) {
		nativeCount = Object.keys(iconsData).length
		nativeCountsBySnapshot.set(iconsData, nativeCount)
	}

	let sourceCounts = sourceCountsBySnapshot.get(externalIcons)
	if (!sourceCounts) {
		sourceCounts = {}
		for (const icon of externalIcons) {
			sourceCounts[icon.source] = (sourceCounts[icon.source] ?? 0) + 1
		}
		sourceCountsBySnapshot.set(externalIcons, sourceCounts)
	}

	const externalCount = externalIcons.length
	return {
		totalIcons: nativeCount + externalCount,
		nativeCount,
		externalCount,
		sourceCounts,
	}
})

export async function getRecentlyAddedIcons(limit = 8): Promise<IconWithName[]> {
	return getCachedRecentlyAdded(limit)
}

export function clearAuthorDataCacheForTests(): void {
	authorDataCache.clear()
	hasLoggedAuthorFetchFailure = false
}
