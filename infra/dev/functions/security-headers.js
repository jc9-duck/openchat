// CloudFront viewer-response function: the Free flat-rate plan does not allow a
// custom response headers policy, so the site's security headers are set here.
// CloudFront does not run it for origin responses with status 400 or higher;
// those get the managed SecurityHeadersPolicy attached to the distribution.
function handler(event) {
  var response = event.response;
  var headers = response.headers;

  headers['strict-transport-security'] = { value: 'max-age=31536000' };
  headers['x-content-type-options'] = { value: 'nosniff' };
  headers['x-frame-options'] = { value: 'DENY' };
  headers['referrer-policy'] = { value: 'strict-origin-when-cross-origin' };
  // Deliberately narrow: no script, style, or connect restrictions until a full
  // CSP has been tested against the running app.
  headers['content-security-policy'] = {
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  };

  return response;
}
