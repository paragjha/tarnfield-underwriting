import { NextResponse, type NextRequest } from "next/server";

// Gives each visitor a private workspace id before the first render.
export function proxy(request: NextRequest) {
  if (request.cookies.has("tf_ws")) return NextResponse.next();
  const id = crypto.randomUUID();
  request.cookies.set("tf_ws", id);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set("tf_ws", id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 30, path: "/" });
  return response;
}
export const config = { matcher: "/((?!_next/|favicon.ico).*)" };
