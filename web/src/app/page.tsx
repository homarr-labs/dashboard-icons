// Read the mounted database at request time, not the empty image-build database.
export const dynamic = "force-dynamic"

export const revalidate = 900

import { HeroSection } from "@/components/hero"
import { RecentlyAddedIcons } from "@/components/recently-added-icons"
import { REPO_NAME, WEB_URL } from "@/constants"
import { getRecentlyAddedIcons, getTotalIcons } from "@/lib/api"

export default async function Home() {
	const [iconStats, recentIcons] = await Promise.all([getTotalIcons(), getRecentlyAddedIcons(20)])

	const websiteJsonLd = {
		"@context": "https://schema.org",
		"@type": "WebSite",
		name: "Dashboard Icons",
		url: WEB_URL,
		description: `A collection of ${iconStats.totalIcons} curated icons and logos for services, applications and tools, designed specifically for dashboards and app directories.`,
		inLanguage: "en",
		publisher: { "@id": `${WEB_URL}/#organization` },
	}

	const organizationJsonLd = {
		"@context": "https://schema.org",
		"@id": `${WEB_URL}/#organization`,
		"@type": "Organization",
		name: "Homarr Labs",
		description: "Homarr Labs maintains Dashboard Icons, an open-source catalog of icons and logos for dashboards and app directories.",
		url: WEB_URL,
		contactPoint: {
			"@type": "ContactPoint",
			contactType: "support",
			url: `${WEB_URL}/contact`,
		},
		logo: {
			"@type": "ImageObject",
			url: `${WEB_URL}/og-image.png`,
			width: 1200,
			height: 630,
		},
		sameAs: [`https://github.com/${REPO_NAME}`],
	}

	return (
		<>
			<script
				type="application/ld+json"
				// biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD structured data
				dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd).replace(/</g, "\\u003c") }}
			/>
			<script
				type="application/ld+json"
				// biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD structured data
				dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd).replace(/</g, "\\u003c") }}
			/>
			<div className="flex flex-col min-h-screen">
				<HeroSection totalIcons={iconStats.totalIcons} nativeCount={iconStats.nativeCount} sourceCounts={iconStats.sourceCounts} />
				<RecentlyAddedIcons icons={recentIcons} />
			</div>
		</>
	)
}
