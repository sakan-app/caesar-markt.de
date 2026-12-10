export async function onRequest(context) {
  const response = await context.next();
  const headers = new Headers(response.headers);

  // Pages _headers rules do not apply to responses returned by Pages Functions.
  // Apply the same baseline transport/browser protections to function responses.
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  const securedResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
  const token = context.env.GOOGLE_SITE_VERIFICATION;

  if (
    !token ||
    !/^[A-Za-z0-9_-]+$/.test(token) ||
    !securedResponse.headers.get("content-type")?.toLowerCase().includes("text/html")
  ) {
    return securedResponse;
  }

  return new HTMLRewriter()
    .on("head", {
      element(element) {
        element.append(
          '<meta name="google-site-verification" content="' + token + '">',
          { html: true }
        );
      }
    })
    .transform(securedResponse);
}
