import { permanentRedirect } from "next/navigation"
import { getExternalIconOgPath } from "@/lib/external-icon-urls"
import { getSlugOwner } from "@/lib/external-icons"
import { cardError } from "../../icon-card"

export async function GET(_req: Request, { params }: { params: Promise<{ source: string }> }) {
	const { source: legacySlug } = await params
	const icon = await getSlugOwner(legacySlug.replace(/\.png$/, ""))
	if (!icon) {
		return cardError(404)
	}
	permanentRedirect(getExternalIconOgPath(icon))
}
