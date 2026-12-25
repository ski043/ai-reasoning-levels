import { handle, readBody, store } from "@/lib/booking/server";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(() => store().list());
}

export function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    return store().create(body);
  }, 201);
}
