"use client"

import { ArrowDownAZ, ArrowRight, ArrowUpZA, Calendar, Filter, Search, SortAsc, X } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { IconCard } from "@/components/icon-card"
import { GRID_CLASSES, ICONS_GRID_LIMIT } from "@/components/icon-grid"
import { MagicCardPointerProvider } from "@/components/magicui/magic-card-pointer"
import { StatusBadge } from "@/components/status-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import type { CommunityGalleryEntry, CommunityUpdate } from "@/lib/community"
import { filterAndSortIcons, type SortOption } from "@/lib/utils"

interface CommunityIconSearchProps {
	submissions: CommunityGalleryEntry[]
}

function formatSubmissionCount(count: number): string {
	if (count === 1) return "1 submission"
	return `${count} submissions`
}

export function CommunityIconSearch({ submissions }: CommunityIconSearchProps) {
	const searchParams = useSearchParams()
	const initialQuery = searchParams.get("q")
	const initialCategories = searchParams.getAll("category")
	const initialSort = (searchParams.get("sort") as SortOption) || "relevance"
	const router = useRouter()
	const pathname = usePathname()
	const [searchQuery, setSearchQuery] = useState(initialQuery ?? "")
	const [debouncedQuery, setDebouncedQuery] = useState(initialQuery ?? "")
	const [selectedCategories, setSelectedCategories] = useState<string[]>(initialCategories ?? [])
	const [sortOption, setSortOption] = useState<SortOption>(initialSort)
	const timeoutRef = useRef<NodeJS.Timeout | null>(null)

	useEffect(() => {
		const timer = setTimeout(() => {
			setDebouncedQuery(searchQuery)
		}, 200)

		return () => clearTimeout(timer)
	}, [searchQuery])

	const searchEntries = useMemo(
		() =>
			submissions.map((entry) => {
				if (entry.kind === "icon") return { name: entry.iconSlug, data: entry.data, entry }
				return { name: entry.iconSlug, data: { ...entry.data, base: "" }, entry }
			}),
		[submissions],
	)

	const allCategories = useMemo(() => {
		const categories = new Set<string>()
		for (const { data } of searchEntries) {
			for (const category of data.categories) {
				categories.add(category.toLowerCase())
			}
		}
		return Array.from(categories).sort()
	}, [searchEntries])

	const matchedAliases = useMemo(() => {
		if (!searchQuery.trim()) return {}

		const q = searchQuery.toLowerCase()
		const matches: Record<string, string> = {}

		for (const { kind, iconSlug, submissionId, data } of submissions) {
			if (kind === "icon" && !iconSlug.toLowerCase().includes(q)) {
				const matchingAlias = data.aliases.find((alias) => alias.toLowerCase().includes(q))
				if (matchingAlias) {
					matches[submissionId] = matchingAlias
				}
			}
		}

		return matches
	}, [submissions, searchQuery])

	const filteredEntries = useMemo(() => {
		const search = { icons: searchEntries, query: debouncedQuery, categories: selectedCategories, sort: sortOption }
		const idQuery = debouncedQuery.trim().toLowerCase()
		if (idQuery) {
			const idMatches = searchEntries.filter(
				({ entry }) =>
					entry.submissionId.toLowerCase() === idQuery || (entry.kind === "update" && entry.targetSubmissionId?.toLowerCase() === idQuery),
			)
			if (idMatches.length > 0) {
				search.icons = idMatches
				search.query = ""
			}
		}
		return filterAndSortIcons(search).map(({ entry }) => entry)
	}, [searchEntries, debouncedQuery, selectedCategories, sortOption])

	const groupedEntries = useMemo(() => {
		const statusPriority = { pending: 0, approved: 2, rejected: 3, added_to_collection: 1 }
		const groups: Partial<Record<CommunityGalleryEntry["status"], CommunityGalleryEntry[]>> = {}

		for (const entry of filteredEntries) {
			const status = entry.status || "pending"
			groups[status] ??= []
			groups[status].push(entry)
		}

		return Object.entries(groups).sort(([a], [b]) => {
			return (statusPriority[a as keyof typeof statusPriority] ?? 999) - (statusPriority[b as keyof typeof statusPriority] ?? 999)
		})
	}, [filteredEntries])

	const cancelSearchNavigation = useCallback(() => {
		if (timeoutRef.current) {
			clearTimeout(timeoutRef.current)
			timeoutRef.current = null
		}
	}, [])

	const updateResults = useCallback(
		(query: string, categories: string[], sort: SortOption) => {
			cancelSearchNavigation()
			const params = new URLSearchParams()
			if (query) params.set("q", query)

			for (const category of categories) {
				params.append("category", category)
			}

			if (sort !== "relevance" || initialSort !== "relevance") {
				params.set("sort", sort)
			}

			const newUrl = params.toString() ? `${pathname}?${params.toString()}` : pathname
			router.push(newUrl, { scroll: false })
		},
		[pathname, router, initialSort, cancelSearchNavigation],
	)

	const handleSearch = useCallback(
		(query: string) => {
			setSearchQuery(query)
			cancelSearchNavigation()
			timeoutRef.current = setTimeout(() => {
				updateResults(query, selectedCategories, sortOption)
			}, 200)
		},
		[updateResults, selectedCategories, sortOption, cancelSearchNavigation],
	)

	const handleCategoryChange = useCallback(
		(category: string) => {
			const normalizedCategory = category.toLowerCase()
			let newCategories: string[]

			if (selectedCategories.some((c) => c.toLowerCase() === normalizedCategory)) {
				newCategories = selectedCategories.filter((c) => c.toLowerCase() !== normalizedCategory)
			} else {
				newCategories = [...selectedCategories, normalizedCategory]
			}

			setSelectedCategories(newCategories)
			updateResults(searchQuery, newCategories, sortOption)
		},
		[updateResults, searchQuery, selectedCategories, sortOption],
	)

	const handleSortChange = useCallback(
		(sort: SortOption) => {
			setSortOption(sort)
			updateResults(searchQuery, selectedCategories, sort)
		},
		[updateResults, searchQuery, selectedCategories],
	)

	const clearFilters = useCallback(() => {
		setSearchQuery("")
		setSelectedCategories([])
		setSortOption("relevance")
		updateResults("", [], "relevance")
	}, [updateResults])

	useEffect(() => cancelSearchNavigation, [cancelSearchNavigation])

	if (!searchParams) return null

	const getSortLabel = (sort: SortOption) => {
		switch (sort) {
			case "relevance":
				return "Best match"
			case "alphabetical-asc":
				return "A to Z"
			case "alphabetical-desc":
				return "Z to A"
			case "newest":
				return "Newest first"
			default:
				return "Sort"
		}
	}

	const getSortIcon = (sort: SortOption) => {
		switch (sort) {
			case "relevance":
				return <Search className="h-4 w-4" />
			case "alphabetical-asc":
				return <ArrowDownAZ className="h-4 w-4" />
			case "alphabetical-desc":
				return <ArrowUpZA className="h-4 w-4" />
			case "newest":
				return <Calendar className="h-4 w-4" />
			default:
				return <SortAsc className="h-4 w-4" />
		}
	}

	return (
		<>
			<div className="space-y-4 w-full">
				<div className="relative w-full">
					<div className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground transition-all duration-300">
						<Search className="h-4 w-4" />
					</div>
					<Input
						type="search"
						aria-label="Search community submissions"
						placeholder="Search by icon name, alias, category, or submission ID"
						className="w-full h-10 pl-9 cursor-text transition-all duration-300 text-sm md:text-base border-border shadow-sm"
						value={searchQuery}
						onChange={(e) => handleSearch(e.target.value)}
					/>
				</div>

				<div className="flex flex-wrap gap-2 justify-start">
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="outline" size="sm" className="flex-1 sm:flex-none cursor-pointer bg-background border-border shadow-sm">
								<Filter className="h-4 w-4 mr-2" />
								<span>Filter</span>
								{selectedCategories.length > 0 && (
									<Badge variant="secondary" className="ml-2 px-1.5">
										{selectedCategories.length}
									</Badge>
								)}
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="start" className="w-64 sm:w-56">
							<DropdownMenuLabel className="font-semibold">Select Categories</DropdownMenuLabel>
							<DropdownMenuSeparator />

							<div className="max-h-[40vh] overflow-y-auto p-1">
								{allCategories.map((category) => (
									<DropdownMenuCheckboxItem
										key={category}
										checked={selectedCategories.some((c) => c.toLowerCase() === category.toLowerCase())}
										onCheckedChange={() => handleCategoryChange(category)}
										className="cursor-pointer capitalize"
									>
										{category.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
									</DropdownMenuCheckboxItem>
								))}
							</div>

							{selectedCategories.length > 0 && (
								<>
									<DropdownMenuSeparator />
									<DropdownMenuItem
										onClick={() => {
											setSelectedCategories([])
											updateResults(searchQuery, [], sortOption)
										}}
										className="cursor-pointer focus:bg-rose-50 dark:focus:bg-rose-950/20"
									>
										Clear categories
									</DropdownMenuItem>
								</>
							)}
						</DropdownMenuContent>
					</DropdownMenu>

					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="outline" size="sm" className="flex-1 sm:flex-none cursor-pointer bg-background border-border shadow-sm">
								{getSortIcon(sortOption)}
								<span className="ml-2">{getSortLabel(sortOption)}</span>
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="start" className="w-56">
							<DropdownMenuLabel className="font-semibold">Sort By</DropdownMenuLabel>
							<DropdownMenuSeparator />
							<DropdownMenuRadioGroup value={sortOption} onValueChange={(value) => handleSortChange(value as SortOption)}>
								<DropdownMenuRadioItem value="relevance" className="cursor-pointer">
									<Search className="h-4 w-4 mr-2" />
									Relevance
								</DropdownMenuRadioItem>
								<DropdownMenuRadioItem value="alphabetical-asc" className="cursor-pointer">
									<ArrowDownAZ className="h-4 w-4 mr-2" />
									Name (A-Z)
								</DropdownMenuRadioItem>
								<DropdownMenuRadioItem value="alphabetical-desc" className="cursor-pointer">
									<ArrowUpZA className="h-4 w-4 mr-2" />
									Name (Z-A)
								</DropdownMenuRadioItem>
								<DropdownMenuRadioItem value="newest" className="cursor-pointer">
									<Calendar className="h-4 w-4 mr-2" />
									Newest first
								</DropdownMenuRadioItem>
							</DropdownMenuRadioGroup>
						</DropdownMenuContent>
					</DropdownMenu>

					{(searchQuery || selectedCategories.length > 0 || sortOption !== "relevance") && (
						<Button variant="outline" size="sm" onClick={clearFilters} className="flex-1 sm:flex-none cursor-pointer bg-background">
							<X className="h-4 w-4 mr-2" />
							<span>Reset all</span>
						</Button>
					)}
				</div>

				{selectedCategories.length > 0 && (
					<div className="flex flex-wrap items-center gap-2 mt-2">
						<span className="text-sm text-muted-foreground">Selected:</span>
						<div className="flex flex-wrap gap-2">
							{selectedCategories.map((category) => (
								<Badge key={category} variant="secondary" className="flex items-center gap-1 pl-2 pr-1">
									{category.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
									<Button
										variant="ghost"
										size="sm"
										className="h-4 w-4 p-0 hover:bg-transparent cursor-pointer"
										onClick={() => handleCategoryChange(category)}
									>
										<X className="h-3 w-3" />
									</Button>
								</Badge>
							))}
						</div>

						<Button
							variant="ghost"
							size="sm"
							onClick={() => {
								setSelectedCategories([])
								updateResults(searchQuery, [], sortOption)
							}}
							className="text-xs h-7 px-2 cursor-pointer"
						>
							Clear
						</Button>
					</div>
				)}

				<Separator className="my-2" />
			</div>

			{filteredEntries.length === 0 ? (
				<div className="flex flex-col gap-8 py-12 px-2 w-full max-w-full sm:max-w-2xl mx-auto items-center overflow-x-hidden">
					<div className="text-center w-full">
						<h2 className="text-3xl sm:text-5xl font-semibold">No submissions found</h2>
						<p className="text-lg text-muted-foreground mt-2">Try adjusting your search or filters</p>
					</div>
				</div>
			) : (
				<div className="space-y-8">
					<div className="flex justify-between items-center">
						<p className="text-sm text-muted-foreground">Found {formatSubmissionCount(filteredEntries.length)}.</p>
						<div className="flex items-center gap-1 text-xs text-muted-foreground">
							{getSortIcon(sortOption)}
							<span>{getSortLabel(sortOption)}</span>
						</div>
					</div>

					{groupedEntries.map(([status, entries]) => {
						let iconsShown = 0
						return (
							<section key={status} className="space-y-4">
								<div className="flex items-center gap-3">
									<h2>
										<StatusBadge status={status} showCollectionStatus />
									</h2>
									<span className="text-sm text-muted-foreground">{formatSubmissionCount(entries.length)}</span>
								</div>
								<MagicCardPointerProvider>
									<ul className={GRID_CLASSES}>
										{entries.map((entry) => {
											if (entry.kind === "update") {
												return <CommunityUpdateRow key={entry.submissionId} entry={entry} onNavigate={cancelSearchNavigation} />
											}
											if (iconsShown >= ICONS_GRID_LIMIT) return null
											iconsShown++
											return (
												<li key={entry.submissionId}>
													<IconCard
														icon={{ name: entry.iconSlug, data: entry.data, slug: entry.submissionId }}
														matchedAlias={matchedAliases[entry.submissionId]}
														onNavigate={cancelSearchNavigation}
													/>
												</li>
											)
										})}
									</ul>
								</MagicCardPointerProvider>
							</section>
						)
					})}
				</div>
			)}
		</>
	)
}

function CommunityUpdateRow({ entry, onNavigate }: { entry: CommunityUpdate; onNavigate: () => void }) {
	const titleId = `community-target-${entry.submissionId}`
	const actionId = `community-action-${entry.submissionId}`
	const summaryId = `community-summary-${entry.submissionId}`
	const authorId = `community-author-${entry.submissionId}`
	let action = "View submission"
	if (entry.hasComparison) action = "View comparison"

	return (
		<li className="col-span-full">
			<Link
				href={`/community/submissions/${entry.submissionId}`}
				aria-labelledby={`${actionId} ${titleId} ${authorId}`}
				aria-describedby={summaryId}
				onNavigate={onNavigate}
				prefetch={false}
				className="group block rounded-lg border bg-background/75 shadow-sm hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
			>
				<article className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 p-4">
					<header className="min-w-0 space-y-1.5">
						<div className="flex flex-wrap items-center gap-2">
							<h3 id={titleId} className="break-all font-medium">
								{entry.iconSlug}
							</h3>
							<Badge variant="outline">Update proposal</Badge>
							<StatusBadge status={entry.status} showCollectionStatus />
						</div>
						<p id={summaryId} className="break-words text-sm text-muted-foreground">
							{entry.summary}
						</p>
						<p id={authorId} className="break-all text-xs text-muted-foreground">
							Submitted by {entry.data.update.author.name}
						</p>
					</header>
					<span id={actionId} className="flex items-center gap-1.5 text-sm font-medium group-hover:text-primary">
						{action} <ArrowRight className="size-4" aria-hidden />
					</span>
				</article>
			</Link>
		</li>
	)
}
