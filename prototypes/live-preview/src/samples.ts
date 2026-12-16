// Stand-in for the core's file access: Markdown files and images in src/samples/.
const texts = import.meta.glob<string>("./samples/*.md", { query: "?raw", import: "default", eager: true });
const images = import.meta.glob<string>("./samples/*.{png,jpg,jpeg,gif,webp,svg}", {
  query: "?url",
  import: "default",
  eager: true,
});

// A relative path as written in a link, e.g. "./other%20file.md#part" → "other file.md".
function sampleName(path: string) {
  let name = path.split(/[?#]/)[0].replace(/^\.\//, "");
  try {
    name = decodeURI(name);
  } catch {
    // Keep the raw name if it is not valid percent-encoding.
  }
  return `./samples/${name}`;
}

export function sampleText(path: string): string | undefined {
  return texts[sampleName(path)];
}

export function sampleImage(path: string): string | undefined {
  return images[sampleName(path)];
}
