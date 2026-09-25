export default function entrypoint_name(src: string) {
  const file = src.replaceAll("\\", "/").split("/").at(-1) ?? src;
  return file.replace(/-[A-Z0-9]+(?=\.(?:js|css)$)/i, "")
    .replace(/\.(?:js|css)$/i, "");
}
