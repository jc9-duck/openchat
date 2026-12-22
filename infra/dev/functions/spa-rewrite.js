// CloudFront Function (viewer request). A path whose last segment has no dot is
// a client-side route and gets index.html. File requests pass through, so a
// missing asset stays an error instead of returning HTML with status 200.
function handler(event) {
  var request = event.request;
  var lastSegment = request.uri.substring(request.uri.lastIndexOf('/') + 1);

  if (lastSegment.indexOf('.') === -1) {
    request.uri = '/index.html';
  }

  return request;
}
