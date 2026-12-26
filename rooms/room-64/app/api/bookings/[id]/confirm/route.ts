import { booking } from "@/lib/reservations";

export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return booking((await params).id, "confirm");
}
