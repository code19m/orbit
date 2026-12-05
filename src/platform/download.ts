/**
 * How long a download's object URL stays valid. Some browsers read the file after the click
 * returns, so the URL is released later rather than at once (FileSaver.js waits 40 s).
 */
const RELEASE_AFTER_MS = 60_000;

/** Saves `blob` as a file called `name`, through the browser's own download. */
export function downloadFile(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  // A link with `download` saves the file; the router leaves such links alone.
  link.download = name;
  // Some browsers follow only a link that is in the document.
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), RELEASE_AFTER_MS);
}
