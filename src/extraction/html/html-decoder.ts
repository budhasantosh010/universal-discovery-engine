export interface DecodedHtml {
  text: string;
  charset: string;
  fallbackUsed: boolean;
  limitations: string[];
}

function charsetFromContentType(contentType: string | undefined): string | undefined {
  return /charset\s*=\s*["']?([^;"'\s]+)/iu.exec(contentType ?? "")?.[1]?.trim();
}

function charsetFromHtml(bytes: Uint8Array): string | undefined {
  const preview = new TextDecoder("latin1").decode(bytes.slice(0, 8_192));
  return (
    /<meta[^>]+charset\s*=\s*["']?([^\s"'/>]+)/iu.exec(preview)?.[1] ??
    /<meta[^>]+http-equiv\s*=\s*["']?content-type["']?[^>]+content\s*=\s*["'][^"']*charset=([^\s"';>]+)/iu.exec(
      preview,
    )?.[1]
  )?.trim();
}

export function decodeHtml(bytes: Uint8Array, contentType?: string): DecodedHtml {
  const requested = charsetFromContentType(contentType) ?? charsetFromHtml(bytes) ?? "utf-8";
  try {
    return {
      text: new TextDecoder(requested, { fatal: false }).decode(bytes),
      charset: requested.toLowerCase(),
      fallbackUsed: false,
      limitations: [],
    };
  } catch {
    return {
      text: new TextDecoder("utf-8", { fatal: false }).decode(bytes),
      charset: "utf-8",
      fallbackUsed: true,
      limitations: [`Unsupported or malformed charset ${requested}; UTF-8 fallback was used.`],
    };
  }
}
