/** Host-boundary SVG rasterization via the existing resvg renderer. */

export interface RasterizeSvgResult {
	png: Buffer;
	mimeType: "image/png";
}

async function renderSvg(svg: string, options: { width?: number }) {
	const { Resvg } = await import("@resvg/resvg-js");
	const resvg = new Resvg(svg, {
		fitTo:
			options.width === undefined
				? undefined
				: {
						mode: "width",
						value: options.width,
					},
	});
	return resvg.render();
}

/**
 * Rasterizes SVG through the in-process renderer, optionally fitting to a width, and returns
 * PNG bytes with their MIME type.
 */
export async function rasterizeSvgToPng(
	svg: string,
	options: { width?: number } = {},
): Promise<RasterizeSvgResult> {
	const rendered = await renderSvg(svg, options);
	return { png: Buffer.from(rendered.asPng()), mimeType: "image/png" };
}

/** Internal JPEG input: resvg pixels are premultiplied RGBA, not straight RGBA. */
export async function rasterizeSvgToPixels(svg: string, options: { width?: number } = {}) {
	const rendered = await renderSvg(svg, options);
	return { pixels: rendered.pixels, width: rendered.width, height: rendered.height };
}
