/** Serialize reads/commits; a failed write is reported and never published as success. */
export function createSerialPersistence(onError: (error: unknown) => void) {
  let tail: Promise<unknown> = Promise.resolve();
  return function run<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation);
    // Attach a handler even for legacy fire-and-forget UI callers, while preserving
    // rejection for callers that await the returned promise.
    tail = result.catch(onError);
    return result;
  };
}

export async function persistThenPublish<T>(
  next: T,
  save: (value: T) => Promise<void>,
  publish: (value: T) => void,
): Promise<void> {
  await save(next);
  publish(next);
}
