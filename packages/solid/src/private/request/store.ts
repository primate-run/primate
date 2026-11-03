import type { RequestPublic } from "@primate/core";
import { createSignal } from "solid-js";

const [request, setRequest] = createSignal<RequestPublic>(undefined!);

const store = { request, setRequest };

export default store;
