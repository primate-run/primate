const attach = Symbol("attach");
const config = Symbol("config");

const facade_symbols: {
  readonly attach: typeof attach;
  readonly config: typeof config;
} = { attach, config };

export default facade_symbols;
