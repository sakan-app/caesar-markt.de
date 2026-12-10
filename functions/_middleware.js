export async function onRequest(context) {
  const response = await context.next();
  const token = context.env.GOOGLE_SITE_VERIFICATION;

  if (
    !token ||
    !/^[A-Za-z0-9_-]+$/.test(token) ||
    !response.headers.get("content-type")?.toLowerCase().includes("text/html")
  ) {
    return response;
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
    .transform(response);
}
