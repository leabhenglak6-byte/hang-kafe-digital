import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const base = (process.env.NEXT_PUBLIC_MENU_BASE_DOMAIN ?? "").toLowerCase().replace(/^\.+|\.+$/g, "");
  const host = request.nextUrl.hostname.toLowerCase();
  if (!base || !host.endsWith("." + base)) return NextResponse.next();
  const slug = host.slice(0, -(base.length + 1));
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ||
      ["www", "app", "pos", "api", "admin"].includes(slug)) return NextResponse.next();
  const path = request.nextUrl.pathname;
  const table = /^\/t\/([0-9a-f-]{36})\/?$/i.exec(path);
  if (path !== "/" && path !== "/menu" && !table) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/menu/" + slug;
  if (table) url.searchParams.set("table", table[1]);
  return NextResponse.rewrite(url);
}

export const config = { matcher: ["/", "/menu", "/t/:path*"] };
