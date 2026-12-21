declare module 'fold-to-ascii' {
  interface AsciiFolder {
    foldMaintaining(str: string): string;
  }

  const asciiFolder: AsciiFolder;
  export default asciiFolder;
}
