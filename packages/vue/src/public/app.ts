import store from "#request/store";

function useRequest() { return store; }

const setRequest = (value: any) => { store.value = value; };
const app = { setRequest, useRequest };

export { setRequest, useRequest };
export default app;
