// Plausible script — rendered as native <script> elements (not next/script)
// so the tags land in the SSR HTML directly. next/script in App Router is a
// Client Component; inside an async Server Component it only emits an RSC
// reference and the real <script> is injected post-hydration — invisible in
// View Source and to crawlers. Plain <script async defer> loads in parallel
// with the HTML and is visible to everyone.

// domain/src only land in JSX attributes (React escapes them), but keep the
// same format whitelist as the other third-party embeds so a malformed
// config value never reaches the tag at all.
const DOMAIN_PATTERN =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

function isHttpUrl(value: string): boolean {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function Plausible({
  domain,
  src = 'https://plausible.io/js/script.js',
}: {
  domain: string;
  src?: string;
}) {
  if (!domain) return null;
  if (!DOMAIN_PATTERN.test(domain) || !isHttpUrl(src)) {
    console.warn(
      `Plausible: ignoring invalid domain/src ${JSON.stringify(domain)}/${JSON.stringify(src)}`
    );
    return null;
  }
  return (
    <>
      {/* async={true} flags this to React 19 as a hoistable resource —
          see google-analytics.tsx for the full rationale. */}
      <script
        id="plausible-init"
        async
        dangerouslySetInnerHTML={{
          __html: `window.plausible=window.plausible||function(){(window.plausible.q=window.plausible.q||[]).push(arguments)};`,
        }}
      />
      <script
        id="plausible-loader"
        data-domain={domain}
        src={src}
        defer
        async
      />
    </>
  );
}
