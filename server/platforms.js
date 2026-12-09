/**
 * What each platform accepts. The text agent uses the tone and length, the design agent the canvas size,
 * the orchestrator the hard limits, and the publishing agent the media rules.
 */
export const PLATFORMS = {
  linkedin: {
    label: "LinkedIn",
    tone: "a fuller story told in first person plural (we), professional but human, short paragraphs with line breaks, a takeaway at the end",
    target: [600, 1300], // characters the writer should aim for
    max: 3000,
    hashtags: [0, 4],
    size: { w: 1200, h: 1200 }, // square single image
    slide: { w: 1080, h: 1350 }, // carousel is published as a PDF document
    carousel: true,
  },
  x: {
    label: "X",
    tone: "short and to the point, one idea, conversational, no filler",
    target: [120, 260],
    max: 280,
    hashtags: [0, 2],
    size: { w: 1600, h: 900 },
    slide: { w: 1600, h: 900 },
    carousel: false, // up to 4 images: the first slides are attached
    maxImages: 4,
  },
  instagram: {
    label: "Instagram",
    tone: "casual and warm, a hook in the first line, short sentences, a little personality",
    target: [250, 700],
    max: 2200,
    hashtags: [3, 8],
    size: { w: 1080, h: 1350 },
    slide: { w: 1080, h: 1350 },
    carousel: true,
    maxImages: 10,
  },
  facebook: {
    label: "Facebook",
    tone: "friendly and conversational, like telling the story to a neighbour, ends with a question for comments",
    target: [250, 800],
    max: 5000,
    hashtags: [0, 3],
    size: { w: 1200, h: 630 },
    slide: { w: 1080, h: 1080 },
    carousel: true,
    maxImages: 10,
  },
  threads: {
    label: "Threads",
    tone: "casual, quick and opinionated, like a thought shared with peers",
    target: [120, 400],
    max: 500,
    hashtags: [0, 1],
    size: { w: 1080, h: 1440 },
    slide: { w: 1080, h: 1440 },
    carousel: true,
    maxImages: 20,
  },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS);

/** X counts every link as 23 characters, whatever its real length. */
export function xLength(text) {
  return text.replace(/https?:\/\/\S+/g, "x".repeat(23)).length;
}

export const captionLength = (platform, text) => (platform === "x" ? xLength(text) : [...text].length);
