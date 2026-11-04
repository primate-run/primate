import TransactionItem from "../../stores/TransactionItem";
import TransactionObservation from "../../stores/TransactionObservation";
import route from "primate/route";

export default route({
  async get() {
    const observation = await TransactionObservation.get("error");
    return {
      count: await TransactionItem.count(),
      errorPathCount: observation.count,
    };
  },
});
