/** Route identity only; never use this for source-file resolution or values. */
export default function canonical(path: string) {
  return path.toLowerCase();
}
