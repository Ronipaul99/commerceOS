// The approved ZIP reader exposes CommonJS APIs without bundled declarations.
declare module "yauzl" {
  interface Entry { fileName: string; uncompressedSize: number; generalPurposeBitFlag: number }
  interface Zip {
    entryCount: number;
    eachEntry(): AsyncIterable<Entry>;
    openReadStreamPromise(entry: Entry): Promise<import("node:stream").Readable>;
    close(): void;
  }
  export function fromBufferPromise(buffer: Buffer,
    options: { lazyEntries: true; autoClose: false; strictFileNames: true; validateEntrySizes: true }): Promise<Zip>;
}
