export type Screen = { send(input: string): string; free(): void }

export function bounded<T>(request: Promise<T>) {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Desktop timed out')), 10000)
  })
  return Promise.race([request, timeout]).finally(() => clearTimeout(timer))
}

export async function openRuntime(): Promise<Screen> {
  const url = new URL(import.meta.env.BASE_URL + 'meshine-runtime/meshine_runtime.js', document.baseURI).href
  const wasm = await bounded(import(/* @vite-ignore */ url))
  // Abort the download itself so wasm-bindgen clears its shared initialization promise.
  const request = new Request(new URL('meshine_runtime_bg.wasm', url), {
    signal: AbortSignal.timeout(10000),
  })
  await wasm.default({ module_or_path: request })
  return new wasm.Session()
}
