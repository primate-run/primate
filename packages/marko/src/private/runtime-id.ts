const runtime_id = (group: string) => `P${[...new TextEncoder().encode(group)]
  .map(byte => byte.toString(16).padStart(2, "0"))
  .join("")}`;

export default runtime_id;
