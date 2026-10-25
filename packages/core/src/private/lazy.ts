type Getter<T> = () => T;

export default function lazy<T>(initialize: Getter<T>): Getter<T> {
  let initialized = false;
  let value: T;

  return () => {
    if (!initialized) {
      value = initialize();
      initialized = true;
    }
    return value;
  };
}
