// routes/accounts/[id]/withdrawals.ts
import p from "pema";
import route from "primate/route";
import response from "primate/response";
import db from "@/config/db";
import Account from "@/stores/Account";
import LedgerEntry from "@/stores/LedgerEntry";

export default route({
  post: route.with({
    contentType: "application/json",
    body: p({ amount_cents: p.u32.min(1) }),
  }, async request => {
    const account_id = request.path.get("id");
    const { amount_cents } = await request.body.json();
    await using tx = await db.transaction();
    const account = await Account.lock(account_id);

    if (account.balance_cents < amount_cents) {
      return response.json({ error: "Insufficient funds" }, { status: 409 });
    }

    const balance_cents = account.balance_cents - amount_cents;
    await LedgerEntry.insert({ account_id, amount_cents, type: "withdrawal" });
    await Account.update(account_id, { set: { balance_cents } });
    await tx.commit();

    return response.json({ balance_cents }, { status: 201 });
  }),
});
