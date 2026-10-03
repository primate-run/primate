const runtime_id = (partition: string) =>
  `P${[...new TextEncoder().encode(partition)]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("")}`;

export default runtime_id;
