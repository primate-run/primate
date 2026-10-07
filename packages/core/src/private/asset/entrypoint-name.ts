export default function entrypoint_name(src: string, hashed = true) {
  const file = src.replaceAll("\\", "/").split("/").at(-1) ?? src;
  const name = hashed
    ? file.replace(/-[A-Z0-9]+(?=\.(?:js|css)$)/i, "")
    : file;
  return name
    .replace(/\.(?:js|css)$/i, "");
}
