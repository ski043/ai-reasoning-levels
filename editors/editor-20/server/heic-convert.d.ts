declare module 'heic-convert' { const convert: (options: { buffer: ArrayBufferLike; format: 'PNG' | 'JPEG'; quality?: number }) => Promise<ArrayBuffer>; export default convert; }
