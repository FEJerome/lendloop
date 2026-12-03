import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";

export default async function middleware(request: NextRequest, event: NextFetchEvent) {
  const response = await clerkMiddleware()(request, event);
  if (!response) return NextResponse.next();
  const rewrite = response.headers.get("x-middleware-rewrite");

  if (response.status === 200 && rewrite) {
    const rewriteUrl = new URL(rewrite);
    if (rewriteUrl.href === request.nextUrl.href) {
      const overrideKeys = (response.headers.get("x-middleware-override-headers") ?? "")
        .split(",")
        .map((key) => key.trim())
        .filter(Boolean);
      const requestHeaders = new Headers(request.headers);

      for (const key of overrideKeys) {
        const value = response.headers.get(`x-middleware-request-${key}`);
        if (value === null) requestHeaders.delete(key);
        else requestHeaders.set(key, value);
      }

      const continuation = NextResponse.next({ request: { headers: requestHeaders } });
      response.headers.forEach((value, key) => {
        if (!key.startsWith("x-middleware-")) {
          continuation.headers.append(key, value);
        }
      });
      return continuation;
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
