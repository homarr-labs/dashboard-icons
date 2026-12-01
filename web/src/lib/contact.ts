import "server-only"

import { WEB_URL } from "@/constants"

export const CONTACT_TURNSTILE_ACTION = "contact"

export function getContactConfig() {
	const siteKey = process.env.TURNSTILE_SITE_KEY?.trim()
	const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim()
	const email = process.env.CONTACT_EMAIL?.trim()
	if (!siteKey || !secretKey || !email) return null

	const canonicalHost = new URL(WEB_URL).hostname
	const customHost = process.env.TURNSTILE_HOSTNAME?.trim().toLowerCase()
	const hostnames = [canonicalHost, `www.${canonicalHost}`]
	if (customHost) return { siteKey, secretKey, email, hostnames: [customHost] }
	return { siteKey, secretKey, email, hostnames }
}
