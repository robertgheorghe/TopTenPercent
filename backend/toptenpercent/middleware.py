"""Keep browser requests on the loopback app's own origin."""

from django.http import JsonResponse


def local_requests(get_response):
    def middleware(request):
        host = request.get_host()  # Applies ALLOWED_HOSTS to every route.
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("Origin")
            site = request.headers.get("Sec-Fetch-Site")
            if ((origin is not None and origin != f"{request.scheme}://{host}")
                    or site in ("cross-site", "same-site")):
                return JsonResponse({"detail": "Open the app on its local address."}, status=403)
        response = get_response(request)
        if request.path.startswith("/api/"):
            response["Cache-Control"] = "no-store"
        return response

    return middleware
