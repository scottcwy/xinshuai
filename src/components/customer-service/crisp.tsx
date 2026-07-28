/**
 * Crisp live chat widget.
 * @see https://docs.crisp.chat/
 */

// Interpolated into an inline script — only accept the UUID shape Crisp
// issues, so a malformed config value can't inject script content.
const WEBSITE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function Crisp({ websiteId }: { websiteId: string }) {
  if (!websiteId) return null;
  if (!WEBSITE_ID_PATTERN.test(websiteId)) {
    console.warn(
      `Crisp: ignoring invalid websiteId ${JSON.stringify(websiteId)}`
    );
    return null;
  }
  return (
    <script
      id="crisp-widget"
      async
      dangerouslySetInnerHTML={{
        __html: `window.$crisp=[];window.CRISP_WEBSITE_ID="${websiteId}";(function(){var d=document;var s=d.createElement("script");s.src="https://client.crisp.chat/l.js";s.async=1;d.getElementsByTagName("head")[0].appendChild(s);})();`,
      }}
    />
  );
}
