import type { Metadata } from "next"
import { connection } from "next/server"
import { CONTACT_TURNSTILE_ACTION, getContactConfig } from "@/lib/contact"
import { ContactChallenge } from "./contact-challenge"

export const metadata: Metadata = {
	title: "Contact",
	description: "Contact the Dashboard Icons team by email.",
	alternates: { canonical: "/contact" },
}

export default async function ContactPage() {
	await connection()
	const config = getContactConfig()

	return (
		<>
			<h1>Contact</h1>
			{config && <ContactChallenge siteKey={config.siteKey} action={CONTACT_TURNSTILE_ACTION} />}
			{!config && <p>Email contact is currently unavailable.</p>}
		</>
	)
}
