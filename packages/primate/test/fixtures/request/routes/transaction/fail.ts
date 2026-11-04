import db from "../../config/db";
import TransactionItem from "../../stores/TransactionItem";
import TransactionObservation from "../../stores/TransactionObservation";
import route from "primate/route";

export default route({
  async get() {
    await TransactionItem.create();
    await TransactionObservation.create();
    try {
      await Promise.resolve().then(async () => {
        await using _tx = await db.transaction();
        await TransactionItem.insert({
          id: "rolled-back",
          value: "temporary",
        });
        throw new Error("rollback route");
      });
    } catch (error) {
      const count = await TransactionItem.count();
      await TransactionObservation.insert({ id: "error", count });
      throw error;
    }
  },
});
