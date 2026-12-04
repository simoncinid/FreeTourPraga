export const compressedJsonType = "application/gzip";

export function platformJsonHeaders() {
  return typeof DecompressionStream === "function"
    ? { Accept: `${compressedJsonType}, application/json` }
    : undefined;
}

export async function readPlatformJson(response: Response) {
  if (response.body && response.headers.get("content-type") === compressedJsonType) {
    return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json();
  }
  return response.json();
}
