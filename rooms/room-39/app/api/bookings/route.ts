import { invalidBody, readInput, respond } from "@/lib/server/bookings";

export function GET() {
  return respond((store) => store.list());
}

export async function POST(request: Request) {
  const input = await readInput(request);
  if (!input) return invalidBody();
  return respond((store) => store.create(input), 201);
}
