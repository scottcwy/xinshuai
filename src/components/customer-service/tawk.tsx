/**
 * Tawk.to live chat widget.
 * @see https://developer.tawk.to/jsapi/
 */

// Both ids are interpolated into an inline script URL — only accept the
// shapes tawk.to issues (Mongo ObjectId + alphanumeric widget name), so a
// malformed config value can't inject script content.
const PROPERTY_ID_PATTERN = /^[0-9a-f]{24}$/i;
const WIDGET_ID_PATTERN = /^[a-z0-9]+$/i;

export function Tawk({
  propertyId,
  widgetId,
}: {
  propertyId: string;
  widgetId: string;
}) {
  if (!propertyId || !widgetId) return null;
  if (
    !PROPERTY_ID_PATTERN.test(propertyId) ||
    !WIDGET_ID_PATTERN.test(widgetId)
  ) {
    console.warn(
      `Tawk: ignoring invalid propertyId/widgetId ${JSON.stringify(propertyId)}/${JSON.stringify(widgetId)}`
    );
    return null;
  }
  return (
    <script
      id="tawk-widget"
      async
      dangerouslySetInnerHTML={{
        __html: `var Tawk_API=Tawk_API||{},Tawk_LoadStart=new Date();(function(){var s1=document.createElement("script"),s0=document.getElementsByTagName("script")[0];s1.async=true;s1.src="https://embed.tawk.to/${propertyId}/${widgetId}";s1.charset="UTF-8";s1.setAttribute("crossorigin","*");s0.parentNode.insertBefore(s1,s0);})();`,
      }}
    />
  );
}
