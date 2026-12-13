import { NextResponse } from "next/server";
import { getCurrentUser } from "@/modules/auth";
import { getQueueVersion, reconcileStorePayments } from "@/modules/orders";
import { getMembershipStoreId } from "@/modules/stores";
import { isDomainError } from "@/shared/errors";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthenticated" }, { status: 401, headers: NO_STORE });
  const storeId = await getMembershipStoreId(user.id);
  if (!storeId) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: NO_STORE });
  try {
    // Pagamentos online: pedido pago aparece mesmo sem webhook; vencidos saem da espera.
    await reconcileStorePayments(storeId);
  } catch (error) {
    if (!isDomainError(error)) throw error;
  }
  return NextResponse.json(await getQueueVersion(storeId), { headers: NO_STORE });
}
