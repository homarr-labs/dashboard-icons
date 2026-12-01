import "server-only"

import { readBoundedBytes } from "./read-bounded-bytes"

const MAX_SVG_BYTES = 8 * 1024 * 1024
const MAX_SVG_PIXELS = 4096 * 4096

export async function rasterizeRemoteSvg(url: string, size: number, fillColor?: string, signal?: AbortSignal): Promise<ArrayBuffer> {
	const { default: sharp } = await import("sharp")
	const response = await fetch(url, { signal: signal ?? AbortSignal.timeout(10_000) })
	if (!response.ok) throw new Error(`Failed to fetch SVG (${response.status})`)

	const bytes = await readBoundedBytes(response, MAX_SVG_BYTES)
	if (!bytes?.length) throw new Error("SVG is empty or exceeds the size limit")
	let svgInput = Buffer.from(bytes.buffer)
	if (fillColor) {
		if (!/^#[0-9A-Fa-f]{6}$/.test(fillColor)) throw new Error("Invalid SVG fill color")
		const svg = svgInput.toString("utf8").replace(/<svg\b/, `<svg fill="${fillColor}"`)
		svgInput = Buffer.from(svg)
	}

	const png = await sharp(svgInput, { limitInputPixels: MAX_SVG_PIXELS }).resize(size, size, { fit: "contain" }).png().toBuffer()

	return Uint8Array.from(png).buffer
}
