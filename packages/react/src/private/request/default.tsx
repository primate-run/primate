import store from "#request/store";

function useRequest() {
  return store.get();
}

useRequest.set = store.set;

export default useRequest;
