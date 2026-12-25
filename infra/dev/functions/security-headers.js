// CloudFront viewer-response function: the Free flat-rate plan does not allow a
// custom response headers policy, so the site's security headers are set here.
// CloudFront does not run it for origin responses with status 400 or higher;
// those get the managed SecurityHeadersPolicy attached to the distribution.
// OpenTofu fills in login_origin and api_origin (see frontend.tf), so this file is a template.
function handler(event) {
  var response = event.response;
  var headers = response.headers;

  headers['strict-transport-security'] = { value: 'max-age=31536000' };
  headers['x-content-type-options'] = { value: 'nosniff' };
  headers['x-frame-options'] = { value: 'DENY' };
  headers['referrer-policy'] = { value: 'strict-origin-when-cross-origin' };
  // F-15: tokens live in the browser, so only this site's own scripts and
  // styles may run, and the page may connect only to itself and the Cognito
  // login domain, plus the
  // API (F-17). This limits injected script; it does not make XSS harmless.
  headers['content-security-policy'] = {
    value: [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "connect-src 'self' ${login_origin} ${api_origin}",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join('; '),
  };

  return response;
}
