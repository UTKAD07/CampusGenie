import { NextResponse } from "next/server";
import { getAuthSessionFromRequest } from "@/lib/auth";

export async function GET(request: Request) {
  const session = getAuthSessionFromRequest(request);

  if (!session) {
    return NextResponse.json(
      { authenticated: false },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      email: session.email,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
