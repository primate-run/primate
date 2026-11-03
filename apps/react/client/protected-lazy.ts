import asset from "./protected-only.txt";

const lazy_marker = "PROTECTED_LAZY_JS_MARKER";
const protected_asset = asset;
const client = { lazy_marker, protected_asset };

export default client;
