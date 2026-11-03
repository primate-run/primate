import store from "#request/store";
import { useSyncExternalStore } from "react";

function useRequest() {
  return useSyncExternalStore(store.subscribe, store.get);
}

useRequest.set = store.set;

export default useRequest;
