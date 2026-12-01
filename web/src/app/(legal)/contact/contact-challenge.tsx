"use client"

import Script from "next/script"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"

interface Turnstile {
	render(
		container: HTMLElement,
		options: {
			sitekey: string
			action: string
			size: "normal" | "compact"
			retry: "never"
			"response-field": false
			"refresh-expired": "never"
			"refresh-timeout": "never"
			callback: (token: string) => void
			"error-callback": () => void
			"timeout-callback": () => void
			"unsupported-callback": () => void
		},
	): string
	remove(widgetId: string): void
}

type ContactState = { status: "waiting" | "verifying" | "error" } | { status: "verified"; email: string }

export function ContactChallenge({ siteKey, action }: { siteKey: string; action: string }) {
	const container = useRef<HTMLDivElement>(null)
	const [turnstile, setTurnstile] = useState<Turnstile>()
	const [state, setState] = useState<ContactState>({ status: "waiting" })
	const [attempt, setAttempt] = useState(0)

	useEffect(() => {
		if (!attempt || !turnstile || !container.current) return

		const request = new AbortController()
		const showError = () => {
			if (!request.signal.aborted) setState({ status: "error" })
		}

		let widgetId: string
		try {
			widgetId = turnstile.render(container.current, {
				sitekey: siteKey,
				action,
				size: container.current.clientWidth < 300 ? "compact" : "normal",
				retry: "never",
				"response-field": false,
				"refresh-expired": "never",
				"refresh-timeout": "never",
				"error-callback": showError,
				"timeout-callback": showError,
				"unsupported-callback": showError,
				async callback(token) {
					if (request.signal.aborted) return
					setState({ status: "verifying" })
					try {
						const response = await fetch("/api/contact", { method: "POST", body: token, signal: request.signal })
						if (!response.ok) {
							showError()
							return
						}
						const { email } = (await response.json()) as { email: string }
						if (!request.signal.aborted) setState({ status: "verified", email })
					} catch {
						showError()
					}
				},
			})
		} catch {
			showError()
			return
		}

		return () => {
			request.abort()
			turnstile.remove(widgetId)
		}
	}, [action, attempt, siteKey, turnstile])

	function retry() {
		if (!turnstile) {
			window.location.reload()
			return
		}
		setState({ status: "waiting" })
		setAttempt((previous) => previous + 1)
	}

	if (!attempt) {
		return (
			<>
				<p>Email the Dashboard Icons team.</p>
				<Button type="button" onClick={() => setAttempt(1)}>
					Reveal email address
				</Button>
				<noscript>
					<p>Enable JavaScript to complete the security check.</p>
				</noscript>
			</>
		)
	}

	return (
		<>
			<Script
				src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
				onReady={() => {
					const api = (window as Window & { turnstile?: Turnstile }).turnstile
					if (api) setTurnstile(api)
					else setState({ status: "error" })
				}}
				onError={() => setState({ status: "error" })}
			/>
			<p aria-live="polite" aria-atomic="true">
				{state.status === "waiting" && "Complete the security check to see our email address."}
				{state.status === "verifying" && "Verifying…"}
				{state.status === "verified" && (
					<>
						Email us at <a href={`mailto:${state.email}`}>{state.email}</a>.
					</>
				)}
				{state.status === "error" && "The security check could not be completed."}
			</p>
			<div ref={container} hidden={state.status === "verified" || state.status === "error"} />
			{state.status === "error" && (
				<Button type="button" onClick={retry}>
					Try again
				</Button>
			)}
		</>
	)
}
